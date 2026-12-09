# STAR 2.0 Master Checklist (working)

Legend: `[x]` done, `[~]` partial, `[ ]` missing, `[!]` blocked/needs decision.
Evidence is code-level unless marked "smoke/UI".

## Phase 1 - Audit / local smoke
- [x] Architecture inspected: Django/DRF backend (`backend/apps/*`), React/Vite web (`web/src`), Flutter mobile (`mobile/lib`).
- [x] Local stack running: Postgres 5433, API 8002, web 5174 (smoke).
- [x] Analytics endpoint smoke as institution admin: `GET /api/v1/analytics/surgeon/` 200 (smoke).
- [x] Case flag/resolve smoke via API (smoke).
- [~] Full browser/UI smoke across all 9 roles not completed.

## Phase 2 - Backend architecture / security / permissions
- [~] RBAC present in modules (accounts/core permissions + per-app checks) but full matrix not fully re-verified end-to-end.
- [~] Institution/department/placement isolation exists in training/logbook/analytics; needs systematic cross-module audit.
- [~] Account security: email verify/login/logout/forgot+reset password/change password/profile edit present. Gaps: 2FA management UX completeness, session/device management UI, stronger account settings (notifications/security/profile completeness) parity.
- [x] Dictation transcript persisted on `SurgicalProcedure.dictation_transcript` (migration 0005); mock transcribe endpoint saves transcript; manual transcript save endpoint added (`POST /procedures/<id>/dictation/`).
- [x] Analytics case flag fields read-only in normal logbook serializer; flag/resolve only via analytics endpoints with RBAC + audit.
- [ ] Audit coverage review for account/profile/notification preference changes and admin governance actions.

## Phase 3 - Role-specific dashboards/workflows (web)
- [x] Role-dispatched dashboard implemented in `DashboardPage.tsx` (role panels/actions + role-relevant stats/queues/notifications/audit for all 9 roles; uses real APIs).
- [x] Independent surgeon dashboard (own cases, pending/approved/rejected, recent flags/corrections, analytics/reports quick actions).
- [x] Trainee/resident dashboard (own cases, returned-for-correction, placement, assessments/progression links, required actions).
- [x] Supervising surgeon dashboard (submitted review queue, assessment queue, analytics/feedback links).
- [x] Examiner dashboard (pending assessments, evaluation history links, read-only analytics entry).
- [x] Department/service manager dashboard (dept analytics, submitted queue, training oversight).
- [x] Institution administrator dashboard (institution workspace, analytics, reports, audit).
- [~] Verified supplier dashboard (catalog/orders/subscription/status links present; commissions/payouts depth pending).
- [x] Authorized buyer dashboard (catalog/cart/orders/history links; entitlement/subscription visibility basic).
- [x] Platform admin dashboard (admin workspace, audit, reports, institution oversight).
- [x] Routes exist for dashboard/analytics/logbook/training/reports/marketplace/supplier/institution/admin/legal/account/notifications.

## Phase 4 - Surgical analytics (priority)
- [x] Backend analytics endpoint scoped by role/institution/department/supervised trainees (`/api/v1/analytics/surgeon/`).
- [x] Filters: date range, surgeon, department, procedure type, search (web/API).
- [x] Views: Overview / By surgeon / By procedure type (web).
- [x] Summary: total/recorded/flagged/flagged%, approved/completion%.
- [~] Unrecorded cases: no external OR-schedule source; explicit `unrecorded_note`, value reported as 0 baseline.
- [x] Time-series volume chart/table.
- [x] Procedure distribution and best-practice adoption with dept avg + historical trend.
- [x] "Explore" links open logbook with `practice=` filter; logbook consumes/applies filter.
- [x] Training/evaluation signals: trainee vs supervisor, supervisor evaluations/feedback, competency progression (from training models).
- [x] Case mix/complexity/experience proxy metrics added (category mix, emergency/trauma, complications, postop notes, primary-operator, active days).
- [x] Flag/resolve case workflow with permissions + audit.
- [~] Export/report: report-job download wired from analytics UI (PDF default); CSV/PDF selector + role-specific report content validation still pending.
- [x] Scope-vs-wider comparison panel added (cases/flagged%/completion%); richer dept/institution drill-down still pending.
- [~] Flagged-case workflow supports flag/resolve + deep link to case; full investigation history/evidence UI pending.

## Phase 5 - Surgical logbook
- [x] Structured fields include operating_room/preoperative_diagnosis/procedure_performed (model/API/web/mobile).
- [x] Draft/review workflow exists (submit/review/return/approve) with tests.
- [~] Full spec-field fidelity still needs audit (postop diagnosis/findings/technique/complications/postop course/participation/supervision/consent/anesthesia/attachments completeness).
- [~] Dictation: mock audio transcription endpoint exists; transcript persisted and visible; web can apply/append to summary; mobile can save simulated transcript text. Gaps: mobile audio capture/upload flow, explicit "dictation artifact" UX/tests.
- [ ] Search/filter completeness against spec.

## Phase 6 - Training / competency
- [~] Models/APIs/web pages exist for placements/competencies/assessments.
- [ ] Role-specific training workflows and dashboards fully wired per persona.
- [ ] Mobile training/assessments parity.

## Phase 7 - Marketplace / commercial
- [~] Catalog/cart/orders/payments/disputes/refunds/subscription models/APIs/web pages exist.
- [ ] Subscription plan definition/enforcement/renewal/expiration/failed-payment visibility fully validated against spec.
- [ ] Promotions/commission/payouts reporting if required by current product scope.

## Phase 8 - Legal / privacy / reporting / audit
- [~] Legal pages/policy/consent flows exist (web/mobile/API).
- [~] Reports/audit modules exist.
- [ ] Admin governance (user/role assignment management UX), audit monitoring, and admin report surfaces need completion/verification.

## Phase 9 - Mobile parity
- [x] Mobile account/profile/password screen.
- [x] Mobile shows/saves simulated dictation transcript on procedure detail (text flow; no audio capture/upload).
- [~] Mobile has home/logbook/orders/alerts/legal tabs only.
- [ ] Mobile training, assessments, reports, supplier/admin/legal-admin workflows.
- [ ] Mobile dictation capture/upload (audio) and richer logbook form parity.

## Phase 10 - QA / polish
- [x] Targeted checks passing: `ruff check apps/analytics`, `pytest apps/analytics/tests/test_analytics.py`, `pytest apps/logbook/tests/test_lifecycle.py apps/analytics/tests/test_analytics.py`, `web tsc --noEmit`.
- [ ] Broader backend/web/mobile test pass.
- [ ] Role-based UI smoke matrix (all 9 roles).
- [ ] Final spec-to-implementation audit report.
