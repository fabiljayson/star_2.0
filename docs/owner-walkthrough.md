# Owner walkthrough — 20-minute demo script

Goal: sign-off on the post-op report feature and the mobile app before
store submission. Keep it live, not slides. Have a seeded procedure ready
(draft → submitted → approved states) and a second account or role for
the reviewer steps.

## 0: Setup (before the meeting, 10 min)

- [ ] Production URLs reachable; smoke test green (`scripts/smoke_test.sh`)
- [ ] Demo account logged in on the web (desktop) and the phone
- [ ] One procedure in each state: draft, submitted, approved
- [ ] Printer or second screen ready if PDF demo needs it
- [ ] This checklist printed or open

## 1: The problem STAR solves (2 min)

Surgical trainees must document cases for their logbook; today it's paper
or scattered files. STAR is the digital logbook + assessment + marketplace.
Show the dashboard: procedures, pending reviews, notifications.

## 2: Post-op report — the headline feature (8 min)

1. Open the demo procedure → **Post-op report**.
2. Walk the **10 sections** quickly (indication, procedure, team, findings,
   complications, outcome, follow-up, etc. — narrate, don't read).
3. **Team editor**: add a participant, then add an *external* colleague
   via lookup — shows non-admins can reference outside staff.
4. Save draft → close → reopen: persistence.
5. **Generate PDF** → download. Open it: formatted, complete, printable.
6. Submit → switch to reviewer view → approve. Mention re-versioning:
   approved records can be amended into a new version with history kept.

## 3: Colleague lookup & notifications (3 min)

- Show colleague lookup returning scoped results (privacy by design).
- Notification centre: in-app notifications for review requests etc.

## 4: Mobile app (5 min)

- On the phone: login → logbook → same procedure → post-op report.
- Generate PDF → **share sheet** (send to self / save to files).
- Emphasise: same data, offline-tolerant, native shell.

## 5: Marketplace & training (2 min, optional)

Quick pass: catalog, cart, subscriptions page; training placements and
competency assessments if time allows.

## 6: Ops & compliance (2 min)

- Admin/legal: policy centre, audit trail exists.
- Backups on Neon PITR; private files in R2; nothing clinical public.

## Sign-off checklist (owner fills in)

| Item | Owner initials | Date |
|---|---|---|
| Post-op report content & structure acceptable | | |
| PDF export acceptable for logbook submission | |
| Team editor incl. external participants acceptable | |
| Approval + re-versioning flow acceptable | |
| Mobile app acceptable for field use | |
| Go ahead for store submission | |
| Go-live date confirmed: ____________ | |

**Open issues to resolve before store submission:**

```
(list here)
```
