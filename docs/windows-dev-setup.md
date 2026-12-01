# Windows local development setup

This is the working setup for STAR on Windows with PowerShell. It runs the
**development** environment: `config.settings.development`, local PostgreSQL in
Docker, the Django API on port 8002 and the Vite web app on port 5174. Never
use these secrets or settings for production — see
[deployment.md](deployment.md) for that.

## 1. Prerequisites

- Docker Desktop with the Compose plugin (daemon running).
- Python 3.14 via [uv](https://docs.astral.sh/uv/getting-started/installation/).
  `backend/.python-version` pins 3.14, so `uv sync` selects the right interpreter.
- Node.js 20+ and npm.
- Git.

Confirm the tools:

```powershell
uv --version
node --version
npm --version
docker compose version
```

## 2. Environment files

STAR uses **two** `.env` files. They are git-ignored; create them from
`.env.example`:

```powershell
Copy-Item .env.example .env
Copy-Item .env.example backend\.env
```

- Root `.env` is read by Docker Compose (the `POSTGRES_*` values).
- `backend\.env` is read by Django via `python-dotenv` in
  `config/settings/base.py`. It is the one that sets
  `DJANGO_SETTINGS_MODULE=config.settings.development`.

Keep `POSTGRES_*` identical in both files. If you change `POSTGRES_PORT`, update
it in both places and restart the container. See
[windows-database-setup.md](windows-database-setup.md) for connection
troubleshooting.

For a normal local setup the development defaults are safe: sandbox payments,
mock transcription, console email and a generated local `DJANGO_SECRET_KEY`.

### PDF reports need native libraries

PDF export uses WeasyPrint, which needs GTK/Pango DLLs on Windows. WeasyPrint
70 does **not** search `PATH` for them; it reads `WEASYPRINT_DLL_DIRECTORIES`.

1. Install the GTK3 runtime into a user-writable folder (no admin required):

   ```powershell
   $installer = "$env:TEMP\gtk3-runtime-3.24.31-2022-01-04-ts-win64.exe"
   Invoke-WebRequest -Uri 'https://github.com/tschoonj/GTK-for-Windows-Runtime-Environment-Installer/releases/download/2022-01-04/gtk3-runtime-3.24.31-2022-01-04-ts-win64.exe' -OutFile $installer
   Start-Process $installer -ArgumentList "/S /D=$env:LOCALAPPDATA\gtk3" -Wait
   ```

2. Set this in `backend\.env` (adjust the path if you installed elsewhere):

   ```dotenv
   WEASYPRINT_DLL_DIRECTORIES=C:\Users\<you>\AppData\Local\gtk3\bin
   ```

3. Leave `PAYMENTS_ACCEPT_MOCK` unset in `backend\.env`. Development enables
   sandbox payments by default; setting it explicitly would also leak into
   production settings when they import the same environment.

## 3. Install and initialise

From the repository root:

```powershell
docker compose up -d db
docker compose ps
```

From `backend\`:

```powershell
uv sync
uv run python manage.py migrate
uv run python manage.py check
```

Optional synthetic data and administrator:

```powershell
uv run python manage.py seed_legal
uv run python manage.py seed_demo
uv run python manage.py createsuperuser
```

Registration requires published Terms of Service; `seed_legal` creates drafts,
which must be published from **Admin → Policies** before real sign-ups work.

## 4. Web app

From `web\`:

```powershell
npm install
npm run build
```

## 5. Run locally

Two terminals, both from the repository root:

```powershell
# Terminal 1 — API
cd backend
uv run python manage.py runserver 0.0.0.0:8002
```

```powershell
# Terminal 2 — web
cd web
npm run dev
```

Open <http://localhost:5174/>. The Vite dev server proxies `/api` to
`http://127.0.0.1:8002`, so the browser never needs a CORS exception. API docs
are at <http://localhost:8002/api/v1/docs/> and the health check at
<http://localhost:8002/api/v1/health/>.

## 6. Verify the environment

```powershell
# backend/
uv run pytest
uv run ruff check .
uv run python manage.py makemigrations --check --dry-run

# web/
npm run test
npx oxlint src
npm run build
```

A healthy local setup reports `391 passed` on the backend and `89 passed` on
the web app. The Django settings check must print `System check identified no
issues`.

## 7. Keeping the database running

`docker compose up -d db` is enough; the container restarts with Docker Desktop
and survives shell restarts. Stop it with `docker compose stop db`. The data is
in the `star_pgdata` volume, so `docker compose down` (without `-v`) keeps it.
