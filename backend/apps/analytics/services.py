from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

from django.db.models import Q
from django.utils import timezone
from rest_framework import exceptions

from apps.accounts.models import RoleAssignment, User, UserRole
from apps.logbook.models import ProcedureStatus, SurgicalProcedure
from apps.training.models import TrainingPlacement

CLINICAL_VIEW_ROLES = frozenset(
    {
        UserRole.INDEPENDENT_SURGEON,
        UserRole.TRAINEE,
        UserRole.SUPERVISOR,
        UserRole.EXAMINER,
        UserRole.DEPARTMENT_MANAGER,
        UserRole.INSTITUTION_ADMIN,
    }
)
FLAG_MANAGER_ROLES = frozenset(
    {UserRole.SUPERVISOR, UserRole.DEPARTMENT_MANAGER, UserRole.INSTITUTION_ADMIN}
)
PRACTICES = [
    ("preop_diagnosis_recorded", "Preoperative diagnosis recorded", "preoperative_diagnosis"),
    ("procedure_performed_recorded", "Procedure performed recorded", "procedure_performed"),
    ("patient_reference_linked", "Patient reference linked", "patient_reference_id"),
    ("approved_logbook_entry", "Approved logbook entry", "approved"),
]


@dataclass
class AnalyticsScope:
    level: str
    institution_id: str | None
    institution_name: str | None
    department_id: str | None
    department_name: str | None
    surgeon_id: str | None
    surgeon_name: str | None
    can_view_flagged_resolution: bool
    can_flag: bool


def _active_assignments(user):
    return list(
        RoleAssignment.objects.filter(user=user, is_active=True).select_related("institution", "department")
    )


def _role_set(assignments):
    return {a.role for a in assignments}


def _is_marketplace_only(user, roles):
    marketplace = {UserRole.SUPPLIER, UserRole.BUYER}
    return bool(roles) and roles.issubset(marketplace) and not user.is_platform_admin


def _date_bounds(date_from: date | None, date_to: date | None):
    today = timezone.localdate()
    end = date_to or today
    start = date_from or (end - timedelta(days=29))
    if start > end:
        raise exceptions.ValidationError({"date_from": "date_from must not be after date_to."})
    return start, end


def _previous_bounds(start: date, end: date):
    span = (end - start).days + 1
    prev_end = start - timedelta(days=1)
    prev_start = prev_end - timedelta(days=span - 1)
    return prev_start, prev_end


def _percent(numerator: int, denominator: int) -> float:
    if denominator <= 0:
        return 0.0
    return round((numerator / denominator) * 100, 1)


def _change_percent(current: int, previous: int) -> float:
    if previous == 0:
        return 0.0 if current == 0 else 100.0
    return round(((current - previous) / previous) * 100, 1)


def _name(user: User | None) -> str | None:
    if user is None:
        return None
    full = f"{user.first_name} {user.last_name}".strip()
    return full or user.email


def _supervised_trainee_ids(user, institution_ids: list[str]):
    qs = TrainingPlacement.objects.filter(supervisor=user, status="active")
    if institution_ids:
        qs = qs.filter(institution_id__in=institution_ids)
    return list(qs.values_list("trainee_id", flat=True))


def _scoped_queryset(user, *, institution=None, department=None, surgeon=None):
    assignments = _active_assignments(user)
    roles = _role_set(assignments)
    if not user.is_authenticated or not user.is_active:
        raise exceptions.PermissionDenied("Authentication required.")
    if user.is_platform_admin or _is_marketplace_only(user, roles):
        raise exceptions.PermissionDenied("Clinical analytics are not available for this account.")
    if not (roles & CLINICAL_VIEW_ROLES):
        raise exceptions.PermissionDenied("You do not have access to surgical analytics.")

    inst_ids = [str(a.institution_id) for a in assignments if a.institution_id]
    dept_ids = [str(a.department_id) for a in assignments if a.department_id]
    if institution and str(institution) not in inst_ids:
        raise exceptions.PermissionDenied("You do not have access to this institution.")
    if department and dept_ids and str(department) not in dept_ids and not (roles & {UserRole.INSTITUTION_ADMIN, UserRole.SUPERVISOR, UserRole.EXAMINER}):
        raise exceptions.PermissionDenied("You do not have access to this department.")

    qs = SurgicalProcedure.objects.select_related("author", "institution", "department", "specialty", "flagged_by")
    scope = AnalyticsScope("individual", None, None, None, None, str(user.pk), _name(user), False, False)

    if roles & {UserRole.INSTITUTION_ADMIN}:
        qs = qs.filter(institution_id__in=inst_ids)
        scope = AnalyticsScope("institution", inst_ids[0] if len(inst_ids) == 1 else None, None, None, None, None, None, True, True)
    elif roles & {UserRole.DEPARTMENT_MANAGER}:
        if dept_ids:
            qs = qs.filter(department_id__in=dept_ids)
        else:
            qs = qs.filter(institution_id__in=inst_ids)
        scope = AnalyticsScope("department", inst_ids[0] if len(inst_ids) == 1 else None, None, dept_ids[0] if len(dept_ids) == 1 else None, None, None, None, True, True)
    elif roles & {UserRole.SUPERVISOR}:
        trainee_ids = _supervised_trainee_ids(user, inst_ids)
        allowed = list({str(user.pk), *[str(i) for i in trainee_ids]})
        qs = qs.filter(institution_id__in=inst_ids).filter(Q(author_id__in=allowed) | Q(participants__user_id__in=allowed)).distinct()
        scope = AnalyticsScope("department", inst_ids[0] if len(inst_ids) == 1 else None, None, None, None, None, None, True, True)
    elif roles & {UserRole.EXAMINER}:
        qs = qs.filter(institution_id__in=inst_ids)
        scope = AnalyticsScope("institution", inst_ids[0] if len(inst_ids) == 1 else None, None, None, None, None, None, True, False)
    else:
        qs = qs.filter(Q(author=user) | Q(participants__user=user)).distinct()
        scope = AnalyticsScope("individual", None, None, None, None, str(user.pk), _name(user), False, False)

    if institution:
        qs = qs.filter(institution_id=institution)
    if department:
        qs = qs.filter(department_id=department)
    if surgeon:
        # validate surgeon is in scope
        allowed_surgeon = qs.filter(Q(author_id=surgeon) | Q(participants__user_id=surgeon)).exists() or str(surgeon) == str(user.pk)
        if not allowed_surgeon:
            raise exceptions.PermissionDenied("You do not have access to this surgeon.")
        qs = qs.filter(Q(author_id=surgeon) | Q(participants__user_id=surgeon)).distinct()
        surgeon_user = User.objects.filter(pk=surgeon).first()
        scope.surgeon_id = str(surgeon)
        scope.surgeon_name = _name(surgeon_user)
        scope.level = "individual"

    # Populate scope names from data/assignments
    if not scope.institution_id:
        inst_ids_seen = [str(a.institution_id) for a in assignments if a.institution_id]
        if len(set(inst_ids_seen)) == 1:
            scope.institution_id = inst_ids_seen[0]
    if scope.institution_id:
        inst = next((a.institution for a in assignments if str(a.institution_id) == scope.institution_id and a.institution), None)
        scope.institution_name = getattr(inst, "name", None)
    if not scope.department_id:
        dep_ids_seen = [str(a.department_id) for a in assignments if a.department_id]
        if len(set(dep_ids_seen)) == 1:
            scope.department_id = dep_ids_seen[0]
    if scope.department_id:
        dep = next((a.department for a in assignments if str(a.department_id) == scope.department_id and a.department), None)
        scope.department_name = getattr(dep, "name", None)
    return qs, scope, assignments, roles


def _has_practice(procedure, field: str) -> bool:
    if field == "approved":
        return procedure.status == ProcedureStatus.APPROVED
    return bool(getattr(procedure, field))


def _practice_stats(records, department_records, prev_records):
    total = len(records)
    dept_total = len(department_records)
    prev_total = len(prev_records)
    out = []
    for key, label, field in PRACTICES:
        count = sum(1 for p in records if _has_practice(p, field))
        dept_count = sum(1 for p in department_records if _has_practice(p, field))
        prev_count = sum(1 for p in prev_records if _has_practice(p, field))
        adoption = _percent(count, total)
        dept_avg = _percent(dept_count, dept_total) if dept_total else adoption
        prev_adoption = _percent(prev_count, prev_total)
        trend = round(adoption - prev_adoption, 1)
        explore = f"/logbook?practice={key}"
        out.append(
            {
                "practice": label,
                "adoption_percent": adoption,
                "department_average_percent": dept_avg,
                "historical_trend": trend,
                "explore_url": explore,
            }
        )
    return out
def _assignment_role_label(user_id, assignments):
    roles = {a.role for a in assignments if str(a.user_id) == str(user_id)}
    if UserRole.TRAINEE in roles:
        return "trainee"
    if UserRole.SUPERVISOR in roles:
        return "supervisor"
    return "surgeon"


def _training_metrics(user_ids, *, institution_ids, department_ids, start, end):
    from apps.training.models import Assessment, AssessmentStatus, TrainingPlacement

    if not user_ids:
        return {}, [], []
    placement_qs = TrainingPlacement.objects.filter(trainee_id__in=user_ids).select_related(
        "trainee", "supervisor", "institution", "department"
    ).prefetch_related("expected_competencies")
    if institution_ids:
        placement_qs = placement_qs.filter(institution_id__in=institution_ids)
    if department_ids:
        placement_qs = placement_qs.filter(department_id__in=department_ids)

    placements = list(placement_qs)
    placement_ids = [p.pk for p in placements]
    all_assessments = list(
        Assessment.objects.filter(placement_id__in=placement_ids)
        .select_related("competency", "assessor", "placement", "placement__trainee")
        .order_by("created_at")
    )
    period_assessments = [a for a in all_assessments if start <= a.created_at.date() <= end]

    by_user: dict[str, dict] = {}
    latest_by_user_comp: dict[tuple[str, str], object] = {}
    for a in all_assessments:
        uid = str(a.placement.trainee_id)
        u = by_user.setdefault(
            uid,
            {
                "assessments_total": 0,
                "assessments_approved": 0,
                "assessments_needs_correction": 0,
                "latest_overall_level": None,
                "latest_feedback": None,
                "competency_progress": [],
            },
        )
        latest_by_user_comp[(uid, str(a.competency_id))] = a
        u["latest_overall_level"] = a.overall_level or u["latest_overall_level"]
        if a.feedback:
            u["latest_feedback"] = a.feedback

    for a in period_assessments:
        uid = str(a.placement.trainee_id)
        u = by_user.setdefault(
            uid,
            {
                "assessments_total": 0,
                "assessments_approved": 0,
                "assessments_needs_correction": 0,
                "latest_overall_level": None,
                "latest_feedback": None,
                "competency_progress": [],
            },
        )
        u["assessments_total"] += 1
        if a.status == AssessmentStatus.APPROVED:
            u["assessments_approved"] += 1
        if a.status == AssessmentStatus.NEEDS_CORRECTION:
            u["assessments_needs_correction"] += 1

    for p in placements:
        uid = str(p.trainee_id)
        u = by_user.setdefault(
            uid,
            {
                "assessments_total": 0,
                "assessments_approved": 0,
                "assessments_needs_correction": 0,
                "latest_overall_level": None,
                "latest_feedback": None,
                "competency_progress": [],
            },
        )
        seen: set[str] = set()
        for comp in p.expected_competencies.all():
            code = comp.code
            if code in seen:
                continue
            seen.add(code)
            a = latest_by_user_comp.get((uid, str(comp.pk)))
            u["competency_progress"].append(
                {
                    "competency": code,
                    "title": comp.title,
                    "status": a.status if a else "not_assessed",
                    "overall_level": a.overall_level if a else None,
                }
            )

    evaluations = []
    for a in sorted(period_assessments, key=lambda x: x.created_at, reverse=True)[:20]:
        evaluations.append(
            {
                "id": str(a.pk),
                "date": a.created_at.date().isoformat(),
                "trainee": _name(a.placement.trainee),
                "assessor": _name(a.assessor),
                "competency": a.competency.code,
                "status": a.status,
                "overall_level": a.overall_level,
                "feedback": a.feedback,
                "decision_reason": a.decision_reason,
            }
        )
    return by_user, evaluations, placements


def can_manage_case_flag(user, procedure: SurgicalProcedure) -> bool:
    assignments = _active_assignments(user)
    roles = _role_set(assignments)
    if user.is_platform_admin or not (roles & FLAG_MANAGER_ROLES):
        return False
    for a in assignments:
        if not a.institution_id or str(a.institution_id) != str(procedure.institution_id):
            continue
        if a.role in {UserRole.INSTITUTION_ADMIN, UserRole.SUPERVISOR, UserRole.EXAMINER}:
            if a.role == UserRole.SUPERVISOR:
                allowed = set(_supervised_trainee_ids(user, [str(a.institution_id)])) | {user.pk}
                return procedure.author_id in allowed or procedure.participants.filter(user_id__in=allowed).exists()
            return True
        if a.role == UserRole.DEPARTMENT_MANAGER and a.department_id and procedure.department_id == a.department_id:
            return True
    return False


def build_surgeon_analytics(
    user,
    *,
    date_from: date | None = None,
    date_to: date | None = None,
    institution=None,
    department=None,
    surgeon=None,
    procedure_name=None,
    view="overview",
):
    start, end = _date_bounds(date_from, date_to)
    prev_start, prev_end = _previous_bounds(start, end)
    base_qs, scope, assignments, roles = _scoped_queryset(
        user, institution=institution, department=department, surgeon=surgeon
    )
    if procedure_name:
        base_qs = base_qs.filter(procedure_name__icontains=procedure_name)

    period_qs = base_qs.filter(procedure_date__gte=start, procedure_date__lte=end).prefetch_related("participants")
    prev_qs = base_qs.filter(procedure_date__gte=prev_start, procedure_date__lte=prev_end)
    records = list(period_qs.order_by("-procedure_date", "-created_at"))
    prev_records = list(prev_qs)

    # department comparison set
    dept_records = records
    if scope.department_id:
        dept_records = list(
            SurgicalProcedure.objects.filter(
                department_id=scope.department_id,
                procedure_date__gte=start,
                procedure_date__lte=end,
            )
        )
    elif scope.institution_id:
        dept_records = list(
            SurgicalProcedure.objects.filter(
                institution_id=scope.institution_id,
                procedure_date__gte=start,
                procedure_date__lte=end,
            )
        )

    total_cases = len(records)
    flagged_cases = sum(1 for p in records if p.is_flagged)
    approved_cases = sum(1 for p in records if p.status == ProcedureStatus.APPROVED)
    recorded_cases = total_cases
    # No external OR schedule integration exists; report recorded baseline explicitly.
    unrecorded_cases = 0
    unrecorded_note = (
        "Unrecorded cases require an external operating-room schedule source; "
        "this dashboard reports cases recorded in STAR."
    )
    flagged_percent = _percent(flagged_cases, total_cases)
    completion_percent = _percent(approved_cases, total_cases)

    # distributions
    normal_count = total_cases - flagged_cases
    distribution = [
        {"label": "Normal cases", "count": normal_count, "percent": _percent(normal_count, total_cases)},
        {"label": "Flagged cases", "count": flagged_cases, "percent": flagged_percent},
    ]

    by_date = {}
    for p in records:
        key = p.procedure_date.isoformat()
        row = by_date.setdefault(key, {"date": key, "total": 0, "normal": 0, "flagged": 0})
        row["total"] += 1
        if p.is_flagged:
            row["flagged"] += 1
        else:
            row["normal"] += 1
    volume_by_date = [by_date[k] for k in sorted(by_date.keys())]

    proc_map = {}
    for p in records:
        name = p.procedure_name or "Unspecified procedure"
        row = proc_map.setdefault(name, {"procedure": name, "category": p.category, "cases": 0, "flagged": 0})
        row["cases"] += 1
        if p.is_flagged:
            row["flagged"] += 1
    procedure_distribution = []
    for row in sorted(proc_map.values(), key=lambda r: (-r["cases"], r["procedure"].lower())):
        cases = row["cases"]
        procedure_distribution.append(
            {
                "procedure": row["procedure"],
                "category": row["category"],
                "cases": cases,
                "percent": _percent(cases, total_cases),
                "flagged": row["flagged"],
                "flagged_percent": _percent(row["flagged"], cases),
            }
        )

    category_map = {}
    for p in records:
        label = p.get_category_display() if hasattr(p, "get_category_display") else (p.category or "other")
        category_map[label] = category_map.get(label, 0) + 1
    case_mix = [
        {"label": k, "count": v, "percent": _percent(v, total_cases)}
        for k, v in sorted(category_map.items(), key=lambda kv: (-kv[1], kv[0].lower()))
    ]
    active_days = len({p.procedure_date.isoformat() for p in records})
    complexity_profile = [
        {"label": "Emergency / trauma cases", "count": sum(1 for p in records if p.category in {"emergency", "trauma"}), "percent": _percent(sum(1 for p in records if p.category in {"emergency", "trauma"}), total_cases)},
        {"label": "Cases with complications recorded", "count": sum(1 for p in records if (p.complications or "").strip()), "percent": _percent(sum(1 for p in records if (p.complications or "").strip()), total_cases)},
        {"label": "Cases with postoperative notes", "count": sum(1 for p in records if (p.postoperative or "").strip()), "percent": _percent(sum(1 for p in records if (p.postoperative or "").strip()), total_cases)},
        {"label": "Primary operator (author is primary)", "count": sum(1 for p in records if any(getattr(part, "role", "") == "primary_operator" and str(part.user_id) == str(p.author_id) for part in p.participants.all())), "percent": _percent(sum(1 for p in records if any(getattr(part, "role", "") == "primary_operator" and str(part.user_id) == str(p.author_id) for part in p.participants.all())), total_cases)},
    ]
    experience_profile = {
        "unique_procedures": len(proc_map),
        "active_days": active_days,
        "latest_case_date": max((p.procedure_date.isoformat() for p in records), default=None),
        "average_cases_per_active_day": round((total_cases / active_days), 2) if active_days else 0,
    }

    # scope label used by comparisons/response
    scope_label = scope.surgeon_name or scope.department_name or scope.institution_name or "My cases"
    if scope.level == "department" and scope.department_name:
        scope_label = scope.department_name
    elif scope.level == "institution" and scope.institution_name:
        scope_label = scope.institution_name

    dept_total = len(dept_records)
    dept_flagged = sum(1 for p in dept_records if p.is_flagged)
    dept_approved = sum(1 for p in dept_records if p.status == ProcedureStatus.APPROVED)
    comparison = {
        "scope_label": scope_label,
        "comparison_label": scope.department_name or scope.institution_name or "Wider scope",
        "metrics": [
            {"label": "Cases", "scope_value": total_cases, "comparison_value": dept_total},
            {"label": "Flagged %", "scope_value": flagged_percent, "comparison_value": _percent(dept_flagged, dept_total)},
            {"label": "Completion %", "scope_value": completion_percent, "comparison_value": _percent(dept_approved, dept_total)},
        ],
    }

    by_surgeon_map = {}
    for p in records:
        author = p.author
        row = by_surgeon_map.setdefault(
            str(author_id := author.pk),
            {
                "surgeon_id": str(author_id),
                "surgeon_name": _name(author) or str(author_id),
                "role": _assignment_role_label(author_id, assignments),
                "total_cases": 0,
                "flagged_cases": 0,
                "approved_cases": 0,
            },
        )
        row["total_cases"] += 1
        row["flagged_cases"] += 1 if p.is_flagged else 0
        row["approved_cases"] += 1 if p.status == ProcedureStatus.APPROVED else 0
    months = max(1, round(((end - start).days + 1) / 30))

    inst_ids = [str(a.institution_id) for a in assignments if a.institution_id]
    dept_ids = [str(a.department_id) for a in assignments if a.department_id]
    training_by_user, supervisor_evaluations, placements = _training_metrics(
        list(by_surgeon_map.keys()), institution_ids=inst_ids, department_ids=dept_ids, start=start, end=end
    )

    by_surgeon = []
    for row in by_surgeon_map.values():
        total = row["total_cases"]
        t = training_by_user.get(row["surgeon_id"], {})
        by_surgeon.append(
            {
                **row,
                "flagged_percent": _percent(row["flagged_cases"], total),
                "completion_percent": _percent(row["approved_cases"], total),
                "average_cases_per_month": round(total / months, 1),
                "assessments_total": t.get("assessments_total", 0),
                "assessments_approved": t.get("assessments_approved", 0),
                "latest_overall_level": t.get("latest_overall_level"),
                "latest_feedback": t.get("latest_feedback"),
                "competency_progress": t.get("competency_progress", []),
            }
        )
    by_surgeon.sort(key=lambda r: (-r["total_cases"], r["surgeon_name"].lower()))

    trainee_rows = [r for r in by_surgeon if r.get("role") == "trainee"]
    supervisor_rows = [r for r in by_surgeon if r.get("role") == "supervisor"]
    def _group_summary(label, rows):
        cases = sum(r["total_cases"] for r in rows)
        flagged = sum(r["flagged_cases"] for r in rows)
        approved = sum(r["approved_cases"] for r in rows)
        return {
            "group": label,
            "members": len(rows),
            "total_cases": cases,
            "flagged_percent": _percent(flagged, cases),
            "completion_percent": _percent(approved, cases),
            "avg_cases_per_member": round(cases / len(rows), 1) if rows else 0.0,
        }
    trainee_vs_supervisor = [
        _group_summary("Trainees", trainee_rows),
        _group_summary("Supervising surgeons", supervisor_rows),
    ]

    by_procedure_type = [
        {
            "procedure": row["procedure"],
            "category": row["category"],
            "total_cases": row["cases"],
            "flagged_cases": row["flagged"],
            "flagged_percent": row["flagged_percent"],
        }
        for row in procedure_distribution
    ]

    prev_total = len(prev_records)
    prev_flagged = sum(1 for p in prev_records if p.is_flagged)
    prev_approved = sum(1 for p in prev_records if p.status == ProcedureStatus.APPROVED)
    historical_comparison = [
        {"period": "total_cases", "current": total_cases, "previous": prev_total, "change_percent": _change_percent(total_cases, prev_total)},
        {"period": "flagged_cases", "current": flagged_cases, "previous": prev_flagged, "change_percent": _change_percent(flagged_cases, prev_flagged)},
        {"period": "approved_cases", "current": approved_cases, "previous": prev_approved, "change_percent": _change_percent(approved_cases, prev_approved)},
    ]

    can_view_resolution = scope.can_view_flagged_resolution
    flagged_rows = []
    if can_view_resolution:
        for p in records:
            if not p.is_flagged and not p.flag_resolution:
                continue
            flagged_rows.append(
                {
                    "id": str(p.pk),
                    "reference": p.reference,
                    "date": p.procedure_date.isoformat(),
                    "procedure": p.procedure_name,
                    "surgeon": _name(p.author),
                    "reason": p.flag_reason,
                    "status": "resolved" if p.flag_resolution and not p.is_flagged else ("flagged" if p.is_flagged else "normal"),
                    "resolution": p.flag_resolution,
                }
            )

    recent_cases = []
    for p in records[:20]:
        row = {
            "id": str(p.pk),
            "reference": p.reference,
            "date": p.procedure_date.isoformat(),
            "procedure": p.procedure_name,
            "surgeon": _name(p.author),
            "is_flagged": p.is_flagged,
        }
        if can_view_resolution:
            row["flag_reason"] = p.flag_reason
            row["resolution"] = p.flag_resolution
        recent_cases.append(row)

    # selectors
    inst_options = []
    seen_inst = set()
    for a in assignments:
        if a.institution_id and str(a.institution_id) not in seen_inst:
            seen_inst.add(str(a.institution_id))
            inst_options.append({"id": str(a.institution_id), "name": a.institution.name if a.institution else str(a.institution_id)})
    dept_options = []
    seen_dept = set()
    for a in assignments:
        if a.department_id and str(a.department_id) not in seen_dept:
            seen_dept.add(str(a.department_id))
            dept_options.append({"id": str(a.department_id), "name": a.department.name if a.department else str(a.department_id)})
    surgeons = []
    seen_surgeon = set()
    for p in base_qs.order_by("author__last_name", "author__first_name"):
        sid = str(p.author_id)
        if sid in seen_surgeon:
            continue
        seen_surgeon.add(sid)
        surgeons.append({"id": sid, "name": _name(p.author) or sid, "role": _assignment_role_label(sid, assignments)})
    procedure_types = [
        {"value": name, "label": name}
        for name in base_qs.values_list("procedure_name", flat=True).distinct().order_by("procedure_name")
        if name
    ]

    competency_progression = []
    for uid, t in training_by_user.items():
        person = next((r for r in by_surgeon if r["surgeon_id"] == uid), None)
        if not person or not t.get("competency_progress"):
            continue
        competency_progression.append({
            "surgeon_id": uid,
            "surgeon_name": person["surgeon_name"],
            "latest_overall_level": t.get("latest_overall_level"),
            "items": t.get("competency_progress", []),
        })

    return {
        "filters": {
            "date_from": start.isoformat(),
            "date_to": end.isoformat(),
            "institution": str(institution) if institution else None,
            "department": str(department) if department else None,
            "surgeon": str(surgeon) if surgeon else None,
            "procedure_name": procedure_name,
            "view": view,
        },
        "scope": {
            "level": scope.level,
            "label": scope_label,
            "institution_id": scope.institution_id,
            "institution_name": scope.institution_name,
            "department_id": scope.department_id,
            "department_name": scope.department_name,
            "surgeon_id": scope.surgeon_id,
            "surgeon_name": scope.surgeon_name,
        },
        "access": {
            "can_view_flagged_resolution": can_view_resolution,
            "can_export": True,
            "can_flag_cases": scope.can_flag,
        },
        "summary": {
            "total_cases": total_cases,
            "recorded_cases": recorded_cases,
            "unrecorded_cases": unrecorded_cases,
            "unrecorded_note": unrecorded_note,
            "flagged_cases": flagged_cases,
            "flagged_percent": flagged_percent,
            "approved_cases": approved_cases,
            "completion_percent": completion_percent,
            "comparative_note": "Compared with the previous equivalent period.",
        },
        "case_volume": {
            "total": total_cases,
            "including_unrecorded": total_cases + unrecorded_cases,
            "flagged": flagged_cases,
            "flagged_percent": flagged_percent,
            "distribution": distribution,
        },
        "volume_by_date": volume_by_date,
        "procedure_distribution": procedure_distribution,
        "practice_adoption": _practice_stats(records, dept_records, prev_records),
        "case_mix": case_mix,
        "complexity_profile": complexity_profile,
        "experience_profile": experience_profile,
        "comparison": comparison,
        "by_surgeon": by_surgeon,
        "by_procedure_type": by_procedure_type,
        "trainee_vs_supervisor": trainee_vs_supervisor,
        "supervisor_evaluations": supervisor_evaluations,
        "competency_progression": competency_progression,
        "flagged_cases": flagged_rows,
        "recent_cases": recent_cases,
        "historical_comparison": historical_comparison,
        "selectors": {
            "surgeons": surgeons,
            "departments": dept_options,
            "procedure_types": procedure_types,
            "institutions": inst_options,
        },
    }

