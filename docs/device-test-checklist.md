# Device test checklist — STAR mobile app

Run this on **one Android phone** and **one iPhone** before the owner
demo and before any store submission. Build with `npm run build:cap`
(uses `web/.env.capacitor` → production API) then `npx cap sync` and
install via Android Studio / Xcode.

Legend: ☐ = not run, ✓ = pass, ✗ = fail (note below)

## Install & first run

- ☐ Fresh install launches to the login screen (no white screen, no crash)
- ☐ App icon and splash render correctly (see `web/public/app-icon.png`)
- ☐ App works on cellular AND wifi (no captive-portal surprises)

## Auth

- ☐ Login with email + password
- ☐ MFA enrolment prompt appears for admin accounts; TOTP code accepted
- ☐ Wrong password shows a clear error, not a crash
- ☐ Logout returns to login; token refresh survives app backgrounding

## Logbook

- ☐ `/logbook` list loads, pull-to-refresh / reload works
- ☐ Create a procedure: all fields save, appears in list
- ☐ Edit an existing procedure (draft)
- ☐ Submit for review; status changes visibly
- ☐ As reviewer/examiner: approve a submitted record
- ☐ Re-version an approved record; both versions visible in history

## Post-op report (10 sections)

- ☐ Open a procedure → post-op report page
- ☐ Fill all 10 sections + nested team editor (incl. an external
      participant via colleague lookup)
- ☐ Save draft, close app, reopen — data persisted
- ☐ Generate PDF: downloads on device
- ☐ Share sheet opens with the PDF attached (Android share / iOS share)

## Other surfaces

- ☐ Notifications centre loads; mark-all-read works
- ☐ Account page: profile edit, privacy request entry
- ☐ Marketplace browse → product detail → cart (read-only check is fine
      if payments aren't configured yet)

## Network behaviour

- ☐ **Airplane mode**: app shows a sensible error, not a blank screen;
      recovers when connectivity returns
- ☐ **Slow network** (devtools throttling or Network Link Conditioner):
      pages show loading states, no frozen UI
- ☐ **Background/foreground**: app resumes without re-login; JWT refresh
      transparent
- ☐ **Rotate device**: layouts hold up on phone + tablet widths

## Platform quirks

- Android:
  - ☐ Back button navigates correctly (no accidental exit)
  - ☐ PDF opens in an external viewer after download
- iOS:
  - ☐ Safe-area insets respected (notch / home indicator)
  - ☐ Share sheet presents UIActivityViewController correctly

## Sign-off

| Device | OS version | Build | Tester | Date | Result |
|---|---|---|---|---|---|
| Android | | | | | ☐ pass ☐ fail |
| iPhone | | | | | ☐ pass ☐ fail |

Notes / bugs found:

```
(paste here)
```
