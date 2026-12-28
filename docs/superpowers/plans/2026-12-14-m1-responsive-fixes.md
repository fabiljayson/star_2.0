# M1 — Responsive audit & fixes (mobile PWA migration)

Plan for milestone M1 of `docs/superpowers/specs/2026-12-14-mobile-react-pwa-capacitor-design.md`.
Owner validates M1 at 360 / 390 / 768px before M2 (PWA) begins.

## What this is

Make the existing Vite/React app usable at phone widths (360–430px), comfortable at
768px, and unchanged at desktop (≥900px). No feature work, no PWA/Capacitor work yet.

## Tech stack / context

- Vite + React + React Router + TanStack Query, CSS in one file: `web/src/styles/global.css`.
- Tests: Vitest (jsdom) + Testing Library. Helpers: `web/src/test/render.tsx`
  (`renderPage`), `web/src/test/helpers.ts` (`stubFetch`, `jsonResponse`).
- Run: `npm test`, `npm run build` (tsc -b && vite build) from `web/`. Both green at start.
- Existing responsive base (already shipped, do NOT redo):
  - Viewport meta in `index.html` ✓
  - Drawer sidebar + `.nav-toggle` (44px) below 900px, `.app-main` padding (global.css:342)
  - `.data-table-wrap { overflow-x: auto }` (global.css:2044) — already used by 16 of 18 tables
  - `.form-grid` collapses at 560px (global.css:528); `.landing-hero` / `.security-band`
    at 899px (global.css:1293); `.account-grid` / `.policy-detail__body` at 900px
    (global.css:2048, 2068); other grids use `auto-fit, minmax(...)` (already fluid)
  - `.btn` min-height 44px ✓; `.btn--block` exists for full-width actions

## Findings (audited 2026-12-14)

| # | Finding | Where |
|---|---------|-------|
| F1 | 2 tables lack the scroll wrapper: Cart items table, Order detail items table | `CartPage.tsx:144`, `OrderDetailPage.tsx:295` |
| F2 | Notification bell button is 40px tall (< 44px touch target) | global.css `.bell` (line ~1686 block, min-height: 40px) |
| F3 | `.tab` buttons are 40px tall | global.css `.tab` (line ~1947) |
| F4 | `.qty-input` is 36px tall / 76px wide — fiddly on touch | global.css `.qty-input` (line ~1685) |
| F5 | Topbar at 360px is crowded: nav-toggle + brand + bell + user chip (name+role) | `AppShell.tsx`, `.user-chip__meta` |
| F6 | `.auth-card` padding `--space-xxl` is desktop-generous at 360px | global.css:760 |
| F7 | `.definition-list` keeps a `minmax(120px, auto)` label column at 360px — tight but functional; stack below 480px | global.css:862 |
| F8 | `.data-table` 14.5px font + `--space-md` cell padding is dense-but-OK at 360px once wrapped; no change unless owner flags it during validation | global.css:1564 |

Not broken (verified — leave alone): dashboard (`account-grid` auto-fit), landing page,
logbook list (`list-filters` wraps, search min 240px fits 360px), marketplace catalog
(`product-grid` auto-fill), analytics (all 11 tables already wrapped), policy pages,
institution/admin pages (all wrapped).

## Tasks

### Task 1 — Wrap the two bare tables (F1)

**Test first** (TDD): create `web/src/pages/marketplace/CartPage.test.tsx` and
`web/src/pages/marketplace/OrderDetailPage.test.tsx`, modeled on
`CatalogPage.test.tsx`:

- `CartPage.test.tsx`:
  - `stubFetch()`; register `'/marketplace/cart/'` → `jsonResponse({ count: 1, next: null, previous: null, results: [cartItem] })` where `cartItem: CartItem` matches `web/src/lib/types.ts` (id, product, product_name, unit_price, quantity, line_total — copy field names exactly from the type).
  - `storeRefreshToken('refresh-1')` and register `'/users/me/'` → `jsonResponse(makeUser())` (AuthContext needs it, same as CatalogPage test).
  - `renderPage(<CartPage />, { route: '/marketplace/cart' })`.
  - Assert: `const table = await screen.findByRole('table'); expect(table.closest('.data-table-wrap')).not.toBeNull()`.
- `OrderDetailPage.test.tsx`:
  - Register the order detail endpoint the page queries (read `OrderDetailPage.tsx` first to get the exact path — it is `/marketplace/orders/:id/`-shaped; pass `route`/`path` with the `:id` param and the matching URL to `stubFetch`).
  - Same assertion: `table.closest('.data-table-wrap')` is not null.

Run `npm test` → the two new tests fail.

**Fix:**
- `web/src/pages/marketplace/CartPage.tsx` line ~143: wrap
  `<table className="data-table">…</table>` in `<div className="data-table-wrap">`.
- `web/src/pages/marketplace/OrderDetailPage.tsx` line ~294: same.

Run `npm test` → green. Commit: `fix(web): wrap cart and order tables for horizontal scroll`

### Task 2 — Touch targets (F2, F3, F4)

CSS-only; no unit tests possible in jsdom — verify with `npm run build` + manual viewport check later.

In `web/src/styles/global.css`:
- `.bell`: `min-height: 40px` → `min-height: 44px`.
- `.tab`: `min-height: 40px` → `min-height: 44px`.
- `.qty-input`: `min-height: 36px` → `min-height: 44px`; `width: 76px` → `width: 84px`
  (keep it a stepper, just finger-sized).
- `.btn--sm` stays 36px (desktop density; it is not used as a primary touch control on
  mobile — flag to owner during validation if any `btn--sm` proves hard to tap).

Commit: `fix(web): raise bell, tab, qty-input touch targets to 44px`

### Task 3 — Topbar crowding at 360px (F5)

In `web/src/styles/global.css`, add to a new `@media (max-width: 480px)` block:

```css
@media (max-width: 480px) {
  .user-chip__meta {
    display: none;
  }
}
```

Avatar (initials) stays; full name/role remain visible in the drawer profile area
(`AppShell` sidebar renders `roleLabel` already — no TSX change needed).
Also in that block: `.brand__text { display: none; }` if the topbar still overflows at
360px after the first change — verify visually before adding (do not add speculatively).

Commit: `fix(web): declutter topbar at phone widths`

### Task 4 — Auth screens at 360px (F6)

In `web/src/styles/global.css`, inside a `@media (max-width: 480px)` block:

```css
.auth-card {
  padding: var(--space-lg);
}
.auth-page {
  padding: var(--space-lg) var(--space-md);
}
```

Applies to Login, Register, Forgot/Reset password, MFA, Verify email (all use
`AuthLayout`). No TSX changes.

Commit: `fix(web): tighten auth card padding on phones`

### Task 5 — Stack `.definition-list` below 480px (F7)

In the same 480px block:

```css
.definition-list {
  grid-template-columns: 1fr;
  gap: var(--space-xs);
}
```

Used by account/settings detail pages. Desktop unchanged.

Commit: `fix(web): stack definition lists on narrow phones`

### Task 6 — Full-bleed check for wide tables already wrapped

No code. Verify during Task 7 that `.data-table-wrap` sits inside a container without
`overflow: hidden` clipping it (`.card { overflow: hidden }` at global.css:537 — the
wrapper scrolls internally, so this is fine; confirm in browser).

### Task 7 — Manual validation pass (owner gate)

1. `npm run dev` (port 5174).
2. Check these screens at **360px, 390px, 768px** (browser devtools responsive mode):
   - Login (auth padding, full-width buttons)
   - Dashboard (stat-grid, account-grid, recent records)
   - Logbook list (filters wrap, table scrolls horizontally)
   - Marketplace cart (table scrolls — Task 1 fix visible here)
   - Order detail (table scrolls — Task 1 fix)
   - Account/settings (definition-list stacks)
   - Drawer opens/closes; bell tap works; tabs tappable
3. Re-check **≥900px** (1440px): nothing from Tasks 2–5 changed desktop layout
   (all changes are inside `max-width` media queries except the 44px min-heights,
   which only grow elements that were already 40/36px).
4. `npm test` + `npm run build` → green.
5. **Present screenshots to owner for M1 approval.**

### Task 8 — Regression gate + commit

- `npm test` (96+ tests) and `npm run build` must pass.
- Single commit if tasks 2–5 were done together; otherwise one commit per task as listed.
- Report: files changed, test count, screens validated.

## Out of scope (later milestones)

- Manifest / service worker / install prompt → M2
- `VITE_API_BASE`, `capacitor.config.ts`, ios/android → M3
- Store assets, signing, splash → M4
- FCM push, `mobile/` retirement → M5 (separate approval)
- Card-stacked tables (only if owner rejects horizontal scroll during Task 7)
