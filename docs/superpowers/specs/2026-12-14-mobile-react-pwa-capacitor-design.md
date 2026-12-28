# Mobile direction: Responsive PWA first, Capacitor for the stores

**Date:** 2026-12-14
**Status:** Draft — awaiting owner approval
**Decision:** The existing Vite/React web app becomes the mobile app. Flutter (`mobile/`) is set aside.

## Context

- Flutter app exists (43 Dart files, 8 feature areas, own CI job) but covers fewer features than the web app (20+ page groups).
- Two frontends for a subset of features is the dominant long-term cost. One API client, one design system (`DESIGN.md`, teal `#00adb5`, Atkinson Hyperlegible), one CI wins.
- Owner requires App Store / Play Store presence, so a pure browser PWA is not sufficient — Capacitor wraps the same web app for the stores.
- React Native was considered and rejected: it rewrites every screen and still leaves two codebases.

## What already works on mobile (evidence)

- `web/index.html` has the viewport meta.
- `AppShell.tsx` + `global.css:342`: drawer sidebar under 900px with backdrop, 44px nav toggle, slide transition.
- Most grids use `repeat(auto-fit, minmax(...))` — already reflow.
- Buttons: `min-height: 44px` (touch-friendly baseline).
- Auth: access token in memory, refresh token in `localStorage` — works in both PWA and the Capacitor webview unchanged.

## Gaps

1. **Tables:** 10+ pages render raw `<table>` (admin, institution, supplier, training, analytics, orders, cart…). No horizontal-scroll wrapper — these overflow on 360–390px screens.
2. **No PWA:** no `manifest.webmanifest`, no service worker, no install prompt. Icons exist (`public/app-icon.png`, `logo.png`, `favicon.svg`) but no maskable/square icon set.
3. **Thin responsive coverage:** only 8 media queries; several page layouts are fixed two-column (e.g. `grid-template-columns: 1.1fr 0.9fr`, `280px 1fr`).
4. **API base is relative:** `API_BASE = '/api/v1'` in `web/src/lib/api.ts` relies on the Vite proxy / same-origin hosting. In a Capacitor webview there is no proxy — this breaks unless made configurable.
5. **No push anywhere:** backend has no FCM/APNs code; Flutter never had `firebase_messaging`. Push is greenfield, not a migration.
6. **CORS:** `CORS_ALLOWED_ORIGINS` is env-driven (defaults to `http://localhost:5174`) — Capacitor origins are an env addition, no code change.

## Scope

**In:**
- M1 — Responsive audit and fixes on key screens.
- M2 — PWA (manifest, icons, service worker, installable, offline shell for static assets).
- M3 — Capacitor wrap (iOS + Android projects, configurable API base, CORS origin).
- M4 — Store submission prep (signing, splash, privacy-policy deep link, listing checklist).
- M5 — Optional, separately approved: native push (FCM), and retirement of `mobile/` + its CI job.

**Out:**
- React Native / Expo.
- Feature work — web already exceeds Flutter's feature set.
- Native push in M1–M4: in-app `NotificationCenter` (bell) keeps working as-is; FCM needs a backend device-token model + APNs/FCM credentials and is deferred to M5.

## Design decisions

1. **One codebase.** The web app IS the mobile app. Capacitor consumes the Vite build (`npm run build && npx cap sync ios|android`). No screen is written twice.
2. **Tables:** wrap in a `.table-scroll { overflow-x: auto; }` container (with `-webkit-overflow-scrolling: touch`) as the default. Card-stacked layouts only where the user experience demands it (logbook list) — decided per screen during M1, not globally up front.
3. **PWA tooling:** `vite-plugin-pwa` (Workbox). Precache static assets; **network-first for `/api` and never cache auth/refresh endpoints**. The service worker is **disabled in Capacitor builds** (`VITE_DISABLE_SW=1`) — Capacitor serves assets from the local filesystem and SW caching causes stale-build bugs.
4. **API base:** `API_BASE = import.meta.env.VITE_API_BASE ?? '/api/v1'`. Web keeps the current relative default; Capacitor builds set an absolute `https://<api-host>/api/v1`.
5. **Capacitor config lives in `web/`** (`capacitor.config.ts`, `ios/`, `android/` generated). Build scripts: `build:cap` = `VITE_DISABLE_SW=1 VITE_API_BASE=... vite build && cap sync`.
6. **Flutter retirement is last.** `mobile/` and its CI job are deleted only after a store-ready Capacitor build exists (rollback safety), and only with explicit owner confirmation.

## Milestones (each validated by the owner before the next)

| # | Deliverable | Validation |
|---|-------------|------------|
| M1 | Responsive fixes: table scroll wrappers, two-column collapses, touch targets, auth screens | Key screens (login, dashboard, logbook, marketplace, account) reviewed at 360 / 390 / 768px |
| M2 | PWA: manifest, icons, SW, offline static shell, install prompt | Lighthouse "installable" + app installs to home screen; static routes load offline |
| M3 | Capacitor: ios/android projects, `VITE_API_BASE`, CORS origin added | App runs on iOS + Android emulator against dev/staging API |
| M4 | Store prep: splash/icons, signing, privacy-policy URL (legal pages exist), listing checklist | Internal TestFlight / Play internal-track builds pass store validation |
| M5 (optional) | FCM push + delete `mobile/` + remove its CI job | Push received on both platforms; CI green without Flutter job |

## Risks

| Risk | Mitigation |
|------|------------|
| Capacitor webview can't reach relative `/api/v1` | `VITE_API_BASE` env (M3); CORS origin via existing env var |
| Stale assets from SW in native shell | SW disabled in Capacitor builds |
| Apple Developer account / Google Play Console may not exist yet | Flagged as M4 prerequisite — owner to confirm before M3 ends |
| Responsive pass regresses desktop layouts | Every M1 change verified at ≥900px too; existing tests (`npm test`) stay green each milestone |
| Push deferred means no surgical case alerts on mobile | Same as today (Flutter never had push either) — decide at M5 |

## Prerequisites (owner)

- Apple Developer Program ($99/yr) and Google Play Console ($25 one-time) accounts for M4.
- Confirmation of the production API host for Capacitor builds.
- Confirmation that `mobile/` deletion at M5 is desired (otherwise it stays as archive).
