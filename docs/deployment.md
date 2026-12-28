# Deploying STAR to production

This guide takes the working prototype to `running in production`. The
recommended topology is deliberately boring:

- **Web app** — static Vite build on **Cloudflare Pages** at `https://<DOMAIN>`
- **API** — Django + gunicorn in a **container** on a host of your choice at
  `https://api.<DOMAIN>`
- **Database** — **Neon** Postgres (pooled URL for the app, direct URL for
  migrations), reached directly over TLS — no Hyperdrive (it only serves
  Workers)
- **Private files** — **Cloudflare R2** bucket via the S3-compatible backend
  (clinical attachments must survive container redeploys)

> **Read this first:** STAR ships with a **sandbox (mock) payment provider**
> and a **mock transcription provider**. Both are integrations to be swapped
> for real services before any real money or real voice dictation flows
> through the system — see [Mock integrations](#mock-integrations-you-must-swap).
> STAR also stores clinical data: a legal/contractual review (GDPR or local
> equivalent, data-processing agreements, retention policy) is mandatory
> before real patient data enters the system.

> **Vercel stays as the demo/testing environment.** `vercel.json` keeps
> working unchanged; nothing in this guide touches it. Do not point the
> Capacitor production build or the Pages deployment at the Vercel API.

## Contents

- [1. Architecture and DNS](#1-architecture-and-dns)
- [2. Backend container](#2-backend-container)
- [3. Backend environment variables](#3-backend-environment-variables)
- [4. Neon database](#4-neon-database)
- [5. Private media on Cloudflare R2](#5-private-media-on-cloudflare-r2)
- [6. Web on Cloudflare Pages](#6-web-on-cloudflare-pages)
- [7. CORS and CSRF](#7-cors-and-csrf)
- [8. Scheduled maintenance](#8-scheduled-maintenance)
- [9. First deploy checklist](#9-first-deploy-checklist)
- [10. Backups, rollback and recovery](#10-backups-rollback-and-recovery)
- [11. Go-live checklist](#11-go-live-checklist)
- [12. Alternative: single-VM deployment](#12-alternative-single-vm-deployment)
- [Mock integrations you must swap](#mock-integrations-you-must-swap)

Companion docs: [mobile-builds.md](mobile-builds.md) (signed Android/iOS
builds), [device-test-checklist.md](device-test-checklist.md) (on-device
verification), [owner-walkthrough.md](owner-walkthrough.md) (demo +
sign-off).

---

## 1. Architecture and DNS

```text
Browser / mobile app
      │  https://<DOMAIN>          (Cloudflare Pages — static SPA)
      │  https://api.<DOMAIN>      (your container host — Django API)
      ▼
Cloudflare Pages ──build──▶ web/dist  (VITE_API_BASE=https://api.<DOMAIN>/api/v1)
Container host ──▶ gunicorn :8002 ──▶ Neon Postgres (TLS, pooled)
                 └──▶ R2 bucket     (private media, S3 API)
```

DNS records on `<DOMAIN>` (Cloudflare zone):

| Type | Name | Target | Proxy |
|---|---|---|---|
| `CNAME` | `@` | `<project>.pages.dev` | proxied (orange) |
| `CNAME` | `api` | your container host's IP or hostname | **DNS only** (grey) — the host terminates TLS itself |

Notes:

- If the container host sits behind Cloudflare Tunnel or a Spectrum/LB
  hostname, point `api` at that instead and let Cloudflare proxy it —
  either works because `SECURE_PROXY_SSL_HEADER` trusts
  `X-Forwarded-Proto`.
- Ports 80/443 must reach the container host (or its tunnel).

## 2. Backend container

`backend/Dockerfile` builds a self-contained image: Python 3.14 + `uv`
locked dependencies, gunicorn, WhiteNoise for admin/docs static files,
non-root user (`star`, uid 10001), and system libraries for WeasyPrint PDF
generation. `collectstatic` runs at **build** time.

Build and run (example — adjust registry/host to taste):

```bash
cd backend
docker build -t star-api:$(git rev-parse --short HEAD) .
docker run -d --name star-api --restart unless-stopped \
  --env-file /etc/star/api.env \
  -p 127.0.0.1:8002:8002 \
  star-api:$(git rev-parse --short HEAD)
```

The entrypoint (`backend/docker/entrypoint.sh`) on every start:

1. `manage.py migrate` — against `MIGRATION_DATABASE_URL` when set (Neon
   direct endpoint), else `DATABASE_URL`.
2. `manage.py seed_legal` — idempotent; creates the six bilingual policy
   drafts, never publishes. Disable with `SEED_LEGAL_ON_BOOT=false`.
3. `exec gunicorn config.wsgi:application` on `0.0.0.0:8002`.

It **never** runs `seed_demo` or `seed_showcase` — those are development
only.

**More than one instance?** Set `RUN_MIGRATIONS_ON_BOOT=false` on every
replica and run migrations once as a separate job before rolling out:

```bash
docker run --rm --env-file /etc/star/api.env --entrypoint python \
  star-api:<tag> manage.py migrate --noinput
```

Concurrent first-boot migrations race; `seed_legal` uses `get_or_create`
and is *probably* safe under a race, but for a clean multi-replica rollout
set `SEED_LEGAL_ON_BOOT=false` on the extra replicas too (the first boot
already created the drafts).

Terminate TLS in front of the container (Caddy, Nginx, or your host's
load balancer). Minimal Caddyfile:

```caddy
api.<DOMAIN> {
    reverse_proxy 127.0.0.1:8002
}
```

Health probe: `GET https://api.<DOMAIN>/api/v1/health/` → `200` with
`"database": "ok"`. The endpoint is exempt from the HTTPS redirect
(`SECURE_REDIRECT_EXEMPT`) so plain-HTTP container probes also work.

## 3. Backend environment variables

Set these on the **container host** (env file, systemd `EnvironmentFile`,
Docker secrets — never baked into the image). Full commented reference:
`.env.example`.

| Variable | Production value |
|---|---|
| `DJANGO_SETTINGS_MODULE` | `config.settings.production` (image default) |
| `DJANGO_SECRET_KEY` | `python -c "import secrets;print(secrets.token_urlsafe(64))"` — empty or `dev-only*` refuses to boot |
| `DJANGO_ALLOWED_HOSTS` | `api.<DOMAIN>` |
| `DJANGO_CSRF_TRUSTED_ORIGINS` | `https://<DOMAIN>` |
| `CORS_ALLOWED_ORIGINS` | `https://<DOMAIN>,capacitor://localhost,https://localhost` |
| `DATABASE_URL` | Neon **pooled** URL + `?sslmode=require` — see §4 |
| `MIGRATION_DATABASE_URL` | Neon **direct** URL + `?sslmode=require` — migrations only |
| `DB_CONN_MAX_AGE` | `60` (default) — keep; Neon pooled endpoint absorbs reconnects |
| `DB_DISABLE_SERVER_SIDE_CURSORS` | unset (auto) | Turned on automatically when `DATABASE_URL` is Neon's pooled (`-pooler`) host, because PgBouncer transaction mode breaks server-side cursors. Set `true`/`false` to override. |
| `FRONTEND_URL` | `https://<DOMAIN>` — used in verification/reset emails |
| `DEFAULT_FROM_EMAIL` / `EMAIL_*` | real SMTP relay — see env table in §11 checklist |
| `REQUIRE_EMAIL_VERIFICATION` | `true` |
| `REQUIRE_MFA_FOR_PLATFORM_ADMINS` | `true` (recommended) |
| `PRIVATE_STORAGE_BACKEND` | `s3` |
| `PRIVATE_STORAGE_S3_BUCKET` | R2 bucket name — see §5 |
| `PRIVATE_STORAGE_S3_REGION` | `auto` |
| `PRIVATE_STORAGE_S3_ENDPOINT_URL` | `https://<account-id>.r2.cloudflarestorage.com` |
| `PRIVATE_STORAGE_S3_ACCESS_KEY` / `_SECRET_KEY` | R2 API token key/secret (bucket-scoped) |
| `PRIVATE_STORAGE_S3_ADDRESSING_STYLE` | `path` if R2 rejects virtual-hosted requests |
| `PAYMENT_WEBHOOK_SECRET` | `secrets.token_urlsafe(48)` |
| `PAYMENTS_ACCEPT_MOCK` | leave unset/`false` — production forces it off |
| `TRANSCRIPTION_PROVIDER` / `TRANSCRIPTION_API_*` | `openai` + real endpoint/key/model, or accept 503s |
| `SECURE_HSTS_SECONDS` | `31536000` |
| `GUNICORN_WORKERS` / `GUNICORN_TIMEOUT` | `3` / `60` defaults; size to the host |
| `SEED_LEGAL_ON_BOOT` | `true` (idempotent; set `false` after first deploy if preferred) |
| `RUN_MIGRATIONS_ON_BOOT` | `true` — set `false` on every replica when running >1 instance; run `migrate` once as a separate job first |

`POSTGRES_*` variables are **not needed** when `DATABASE_URL` is set —
`DATABASE_URL` takes precedence (see `config/settings/base.py`).

## 4. Neon database

1. Create a Neon project; pick a region close to the container host.
2. Copy two connection strings from the dashboard:
   - **Pooled** (`…-pooler.…neon.tech`) → `DATABASE_URL`
   - **Direct** (`…neon.tech`, no `-pooler`) → `MIGRATION_DATABASE_URL`
3. Append `?sslmode=require` to both. `channel_binding=require` can be
   added for stronger MITM resistance if the driver supports it.
4. The app connects over TLS automatically — `sslmode` is passed through
   `DATABASE_URL`'s query string into psycopg `OPTIONS`.
5. Neon **scale-to-zero**: the first request after idle pays a cold start
   (~1 s). If that hurts, set the compute's "suspend timeout" to never, or
   keep an external uptime ping on `/api/v1/health/`.

Backups are covered in §10 (Neon PITR + branching).

## 5. Private media on Cloudflare R2

Clinical attachments, report artifacts and dispute evidence **must not**
live on container disk — redeploys wipe it. The `s3` backend is already
implemented (`apps/logbook/uploads.py`) and every private `FileField`
(logbook attachments, `DisputeEvidence`, report artifacts) routes through
it. Files are never publicly readable: the bucket stays private and bytes
are only served through permission-checked views.

Setup:

1. Cloudflare dashboard → **R2 → Create bucket** (e.g. `star-private`).
   Do **not** enable public access or r2.dev public URLs.
2. **R2 → Manage API tokens → Create token**: Object Read & Write,
   scoped to the bucket. Save the Access Key ID and Secret.
3. Endpoint: `https://<account-id>.r2.cloudflarestorage.com`,
   `PRIVATE_STORAGE_S3_REGION=auto`.
4. Set the `PRIVATE_STORAGE_S3_*` env vars from §3 and restart the
   container. Verify: upload an attachment in the app, then confirm
   `curl https://<account-id>.r2.cloudflarestorage.com/<bucket>/private/…`
   is denied without credentials.

`PRIVATE_STORAGE_BACKEND=local` remains the default for development and
tests — nothing changes locally.

## 6. Web on Cloudflare Pages

The Vite app builds to `web/dist` and only needs `VITE_API_BASE` baked in
at build time (`web/src/lib/api.ts`).

**Pages project settings** (dashboard or `wrangler pages project create`):

| Setting | Value |
|---|---|
| Project name | e.g. `star-web` |
| Production branch | `main` |
| Framework preset | None / Vite |
| Root directory | `web` |
| Build command | `npm ci && npm run build` |
| Build output directory | `dist` |
| Environment variable `VITE_API_BASE` | `https://api.<DOMAIN>/api/v1` |

`web/public/_redirects` ships the SPA fallback (`/* /index.html 200`) and
`web/public/_headers` ships HSTS, `X-Content-Type-Options`,
`Referrer-Policy` and a CSP (`connect-src 'self' https:` — tighten to the
exact API origin once the domain is final).

**CI deploy (optional):** `.github/workflows/deploy-pages.yml` is
manual-only (`workflow_dispatch`). Configure repository secrets
`CLOUDFLARE_API_TOKEN` (Pages:Edit) and `CLOUDFLARE_ACCOUNT_ID`, and
variables `STAR_API_BASE` and optionally `CLOUDFLARE_PAGES_PROJECT`, then
run it from the Actions tab. It never runs on push.

**Vercel:** unchanged. `vercel.json` still deploys the demo on pushes to
`main`; the demo keeps its same-origin `/api/v1` proxy.

## 7. CORS and CSRF

Auth is JWT (`Authorization: Bearer`), `CORS_ALLOW_CREDENTIALS=False`, so
CORS is the only browser gate that matters.

- `CORS_ALLOWED_ORIGINS` (backend): `https://<DOMAIN>` for the Pages app,
  plus `capacitor://localhost,https://localhost` for the native shells.
- `DJANGO_CSRF_TRUSTED_ORIGINS` (backend): `https://<DOMAIN>` — only needed
  for cookie-session surfaces (admin); JWT API calls don't use CSRF.
- The Capacitor production build uses the same absolute
  `https://api.<DOMAIN>/api/v1` origin, so the `https://localhost` CORS
  entry covers it.

## 8. Scheduled maintenance

`manage.py run_maintenance` must run **hourly** (order expiry, subscription
expiry, expired report artifacts). On a container host, pick one:

**Host cron (simplest):**

```cron
7 * * * * docker exec star-api python manage.py run_maintenance >> /var/log/star-maintenance.log 2>&1
```

(`docker exec` reuses the running container's env — no secrets on the
cron line.)

**Scheduled one-shot container (cleaner isolation):**

```cron
7 * * * * docker run --rm --env-file /etc/star/api.env star-api:latest python manage.py run_maintenance
```

The image's `ENTRYPOINT` is `/entrypoint.sh`, which would run migrations
first — override it for this job:

```cron
7 * * * * docker run --rm --env-file /etc/star/api.env --entrypoint python star-api:latest manage.py run_maintenance
```

**systemd:** the committed units in `deploy/systemd/` still apply to VM
installs (see §12). The timer calls `uv run python manage.py
run_maintenance` on the host checkout.

A failed run exits non-zero — pipe to your alerting of choice
(healthchecks.io, cron mail, etc.).

## 9. First deploy checklist

- [ ] Neon project created; pooled + direct URLs copied with `sslmode=require`
- [ ] R2 bucket created (private); API token scoped to the bucket
- [ ] `/etc/star/api.env` written (mode 600) with every variable from §3
- [ ] `docker build` succeeds; `docker run` starts; logs show migrations +
      `Legal center seeded`
- [ ] `curl https://api.<DOMAIN>/api/v1/health/` → `200`, `database: ok`
- [ ] DNS: `api.<DOMAIN>` resolves to the host; TLS cert issued
- [ ] Pages project created with `VITE_API_BASE=https://api.<DOMAIN>/api/v1`;
      first deploy live at `https://<DOMAIN>`
- [ ] Browser login round-trip works (no CORS errors in devtools)
- [ ] `createsuperuser` account created inside the container:
      `docker exec -it star-api python manage.py createsuperuser`
- [ ] Hourly maintenance schedule installed (§8)

## 10. Backups, rollback and recovery

**Database (Neon):**

- Neon keeps continuous history — **PITR** restores to any point in the
  retention window (configurable, up to 30 days on paid plans). Restore
  drill: create a branch from `main`, or use Console → Branches →
  "Restore to point in time"; then point a scratch container's
  `DATABASE_URL` at the restored branch and run `manage.py check`.
- **Branching**: create a branch from `main` for a scratch restore test or
  a preview environment; it copies schema + data instantly.
- Take an occasional logical dump anyway for portability:
  `pg_dump "$DATABASE_URL" | gzip > star-$(date +%F).sql.gz`

**Drill result (2026-12-28, project `star-prod` / `hidden-hall-85872304`,
aws-eu-central-1, PG 17):** created branch `restore-drill` with
`parent_timestamp` ~1 minute in the past via the Neon API — branch reached
`ready` state with `parent-data` init, confirming point-in-time restore
works; branch deleted afterwards. Note: this project's
`history_retention_seconds` is 21600 (6 h) on the current plan — the PITR
window is short, so take a `pg_dump` before risky operations (migrations,
bulk edits) regardless of plan.

**Private media (R2):** bucket versioning off by default; enable
**Object versioning** or scheduled `rclone sync` copies if you want
point-in-time file recovery. Test restore before go-live.

**Rollback:**

- *Web:* Cloudflare Pages keeps every deployment — roll back in the
  dashboard (Deployments → ⋯ → Rollback) or redeploy an older `dist`.
- *API:* redeploy the previous image tag; run `migrate` is forward-only —
  keep DB backups so a bad migration can be restored rather than reversed.
- *Database:* Neon PITR to just before the deploy.

**Recovery drill:** restore Neon to a branch, point a scratch container at
it, run `migrate`, boot gunicorn, log in. Quarterly.

## 11. Go-live checklist

- [ ] `.env`/env file contains production values only; `chmod 600`; no
      secrets in code, logs or CI
- [ ] `manage.py check --deploy` reports no errors
- [ ] `GET https://api.<DOMAIN>/api/v1/health/` → `200`, `database: ok`
- [ ] HTTPS enforced (HTTP → redirect; HSTS present on both hosts)
- [ ] Login + MFA enrol + password reset round-trips over the real domain
- [ ] Upload a PDF attachment → confirm object lands in R2 and
      `GET` on the bucket URL without credentials is denied; download via
      the app works (`Cache-Control: private, no-store`)
- [ ] Sandbox payment webhook returns **400** in production
      (`PAYMENTS_ACCEPT_MOCK=False`)
- [ ] Hourly `run_maintenance` scheduled and verified once manually
- [ ] Legal drafts reviewed, operator placeholders replaced, EN/FR
      published via `/admin/legal` (see README §Policies)
- [ ] Backup/PITR restore tested on a Neon branch
- [ ] Platform admin account(s) exist with MFA enrolled
- [ ] Vercel demo unchanged and still working (it is the fallback env)
- [ ] Capacitor builds point at `https://api.<DOMAIN>/api/v1`
      (`web/.env.capacitor`)

## 12. Alternative: single-VM deployment

If you would rather run everything on one VM (Postgres in Docker Compose,
Django via systemd + uv, static files behind Nginx/Caddy), the original
guide below still applies — it is self-contained and unchanged apart from
this pointer.

### 12.1 Host prerequisites

- Linux host with Python 3.14+, `uv`, Docker + Compose (for Postgres), Nginx
  or Caddy, and `cron`.
- A domain name pointing at the host, with ports 80/443 open.
- A non-root deployment user (example below: `star`), paths:

```text
/srv/star/         # git checkout of the star repo
/srv/star/.env     # secrets (mode 600, owned by star)
/srv/star/backend/
/srv/media/        # PRIVATE_MEDIA_ROOT — served by NO one except Django
```

Clone and install:

```bash
sudo -iu star
git clone git@github.com:fabiljayson/star_2.0.git /srv/star
cd /srv/star/backend
uv venv && uv pip install -e .
```

### 12.2 Environment variables

Copy `.env.example` to `.env` (repo root) and change **every** value before
the first boot. The key production values:

| Variable | Production value | Why |
|---|---|---|
| `DJANGO_SETTINGS_MODULE` | `config.settings.production` | Enables the production hardening block (SSL, HSTS, security headers, mock-payments kill-switch). |
| `DJANGO_SECRET_KEY` | `python -c "import secrets;print(secrets.token_urlsafe(64))"` | Anything starting with `dev-only` or empty **refuses to boot**. |
| `DJANGO_ALLOWED_HOSTS` | your real domain(s) for the API | Production boots fail without it. |
| `DJANGO_CSRF_TRUSTED_ORIGINS` | `https://star.example.org` | CSRF checks for browser form posts. |
| `CORS_ALLOWED_ORIGINS` | `https://star.example.org` (+ capacitor origins) | Never `*` in production. |
| `DATABASE_URL` or `POSTGRES_*` | strong credentials | `DATABASE_URL` wins when set (e.g. a Neon URL). |
| `PAYMENT_WEBHOOK_SECRET` | `secrets.token_urlsafe(48)` | HMAC key for payment webhooks. |
| `REQUIRE_EMAIL_VERIFICATION` | `true` | Sends verification links on registration. |
| `REQUIRE_MFA_FOR_PLATFORM_ADMINS` | `true` (recommended) | Platform admins must enrol TOTP first. |
| `FRONTEND_URL` | `https://star.example.org` | Used in verification / password-reset links. |
| `PRIVATE_MEDIA_ROOT` | `/srv/media` | Clinical attachments outside any web-served path (local backend only). |
| `PRIVATE_STORAGE_BACKEND` | `s3` | Durable private storage; `local` is lost on redeploy. |
| `PRIVATE_STORAGE_S3_*` | bucket/endpoint/keys | See §5 — works identically on a VM. |
| `TRANSCRIPTION_PROVIDER` | `openai` | `mock` returns labelled simulated text. |
| `SECURE_HSTS_SECONDS` | `31536000` | Start with `86400` only on shared domains. |

### 12.3 Database

Keep the shipped `docker-compose.yml` for Postgres, editing `.env` so the
container reads the production credentials:

```bash
cd /srv/star
docker compose up -d     # waits for the pg_isready healthcheck
```

Create the schema and an admin account:

```bash
cd /srv/star/backend
DJANGO_SETTINGS_MODULE=config.settings.production \
  uv run python manage.py migrate
DJANGO_SETTINGS_MODULE=config.settings.production \
  uv run python manage.py seed_legal
DJANGO_SETTINGS_MODULE=config.settings.production \
  uv run python manage.py createsuperuser
```

Tighten permissions and test:

```bash
chmod 600 /srv/star/.env
DJANGO_SETTINGS_MODULE=config.settings.production uv run python manage.py check
DJANGO_SETTINGS_MODULE=config.settings.production uv run python manage.py check --deploy
```

`check --deploy` prints Django's own production readiness warnings — fix all
of them before exposing the service.

**Backups** (non-negotiable for a clinical logbook). Nightly dump + 30-day
retention via cron:

```cron
30 3 * * * docker exec star-postgres pg_dump -U star star | gzip > /srv/backups/star-$(date +\%F).sql.gz && find /srv/backups -name 'star-*.sql.gz' -mtime +30 -delete
```

Store at least one copy off-host. Test a restore (`zcat dump | docker exec -i
star-postgres psql -U star star`) before go-live, not after an incident.

### 12.4 Application server

STAR ships `gunicorn` as a dependency. WSGI only — no ASGI/worker features
are used, so no extra process manager is needed.

```bash
cd /srv/star/backend
DJANGO_SETTINGS_MODULE=config.settings.production \
  uv run gunicorn config.wsgi:application \
  --bind 127.0.0.1:8002 --workers 4 --timeout 60
```

Run it under systemd so restarts survive reboots
(`/etc/systemd/system/star.service`):

```ini
[Unit]
Description=STAR API (gunicorn)
After=network.target docker.service
Requires=docker.service

[Service]
User=star
WorkingDirectory=/srv/star/backend
EnvironmentFile=/srv/star/.env
ExecStart=/usr/bin/env uv run gunicorn config.wsgi:application --bind 127.0.0.1:8002 --workers 4 --timeout 60
Restart=always

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now star
curl -fsS http://127.0.0.1:8002/api/v1/health/
```

Static assets (Django admin + API docs) are served by WhiteNoise in
production (`config.settings.production`); still run
`collectstatic --noinput` once per release for the finders fallback:

```bash
DJANGO_SETTINGS_MODULE=config.settings.production uv run python manage.py collectstatic --noinput
```

### 12.5 HTTPS reverse proxy

`config/settings/production.py` already sets `SECURE_PROXY_SSL_HEADER =
("HTTP_X_FORWARDED_PROTO", "https")`, so the proxy must send
`X-Forwarded-Proto`. Minimal Nginx:

```nginx
server {
    listen 443 ssl http2;
    server_name api.star.example.org;

    ssl_certificate     /etc/letsencrypt/live/api.star.example.org/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/api.star.example.org/privkey.pem;

    client_max_body_size 15m;   # attachments + audio stay under 10 MB each

    location / {
        proxy_pass         http://127.0.0.1:8002;
        proxy_set_header   Host              $host;
        proxy_set_header   X-Forwarded-Proto https;
        proxy_set_header   X-Real-IP         $remote_addr;
    }
}
```

Caddy alternative: `api.star.example.org { reverse_proxy 127.0.0.1:8002 }`
(it sends `X-Forwarded-Proto` automatically).

The web frontend (`web/`) is a static Vite build — host `web/dist/` on
Cloudflare Pages (see §6) or anywhere static; build it with
`VITE_API_BASE=https://api.star.example.org/api/v1`.

### 12.6 Scheduled maintenance

Systemd units are committed in `deploy/systemd/`:

```bash
sudo install -m 644 deploy/systemd/star-maintenance.service /etc/systemd/system/
sudo install -m 644 deploy/systemd/star-maintenance.timer   /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now star-maintenance.timer
systemctl list-timers star-maintenance.timer
journalctl -u star-maintenance.service --since today   # one run's output
```

Adjust `User=`, `WorkingDirectory=` and the `uv` path in the unit to the real
host layout. A failed unit is visible in `systemctl --failed`; for alerting
they are also a good `OnFailure=` or healthchecks.io ping target.

Cron equivalent if systemd is not available:

```cron
0 * * * * cd /srv/star/backend && DJANGO_SETTINGS_MODULE=config.settings.production uv run python manage.py run_maintenance >> /srv/star/cron.log 2>&1
```

### 12.7 Vercel demo deployment (demo only)

`vercel.json` deploys the showcase (API service + Vite site) and seeds the
legal drafts. It contains **no credentials**. To seed the shared demo
administrator and showcase dataset, set `DEMO_ADMIN_PASSWORD` in the Vercel
project environment; when it is unset the build skips demo seeding and no
administrator is created (use `createsuperuser` instead).

Two constraints make this a demo topology, not production:

- The backend filesystem is ephemeral, so the `local` private-storage
  backend is not durable and clinical attachments are lost on redeploy. Use
  `PRIVATE_STORAGE_BACKEND=s3` (§5) or the single-host layout above when
  files must survive.
- `seed_legal` creates agreements in **draft**; they must still be reviewed
  and published by an administrator, and legal review remains mandatory.

## Mock integrations you must swap

| Component | Today | Before real use |
|---|---|---|
| Payments | `PAYMENT_PROVIDER=sandbox`: signed mock webhook | Contract a real PSP; implement its provider in `apps/marketplace/payments.py` (same webhook-verification pattern: signature over canonical JSON, idempotence, amount/currency checks). Keep `PAYMENTS_ACCEPT_MOCK=False` in production. |
| Transcription | `TRANSCRIPTION_PROVIDER=openai` (OpenAI-compatible endpoint) is implemented; `mock` remains for offline development and returns labelled simulated text | Point `TRANSCRIPTION_API_URL`/`_API_KEY`/`_MODEL` at your chosen service and check the provider's data-retention terms. Audio is forwarded in memory and never persisted by STAR; build the retention policy WITH your DPO. |
| Email | `.env.example` wires an SMTP block already (`EMAIL_*` keys are consolidated in `MAILERS` — see README troubleshooting). It is used for verification and password-reset mail; notification email is **not implemented** — the preference centre exposes in-app delivery only. | Point at a real SMTP relay; verify from-address SPF/DKIM; hosting provider stuffs e-mail, so use a transactional service. Notification email needs its own delivery implementation before the channel is offered. |

**Updating (VM layout):** pull code → `uv pip install -e .` → `migrate` →
`collectstatic` → `systemctl restart star` → curl the health endpoint. Keep
changes visible in one window of downtime, not many.

**Updating (container layout):** build a new image tag → `docker run` (or
roll your orchestrator) → the entrypoint migrates on boot → verify
`/api/v1/health/` → keep the previous tag for rollback (§10).
