from __future__ import annotations

from apps.reports.rendering import render_pdf

from .models import ParticipantRole, SurgicalProcedure

# ── Section definitions ────────────────────────────────────────────────
POST_OP_SECTIONS = (
    ("patient_code", "Code patient", "Patient code"),
    ("procedure_type", "Type d'intervention", "Type of procedure"),
    (
        "indication",
        "Indication pré-opératoire et post-opératoire",
        "Pre-op and post-op indication",
    ),
    ("surgeons", "Chirurgiens et aides", "Surgeons and assistants"),
    ("anaesthesia_team", "Équipe d'anesthésie", "Anaesthesia team"),
    ("anaesthesia_type", "Type d'anesthésie", "Type of anaesthesia"),
    ("findings", "Trouvailles", "Operative findings"),
    ("steps", "Gestes", "Steps performed"),
    ("procedure", "Procédure opératoire", "Operative procedure"),
    (
        "postoperative_treatment",
        "Traitement post-opératoire",
        "Post-operative treatment",
    ),
)

_SURGICAL_ROLES = (ParticipantRole.PRIMARY_OPERATOR, ParticipantRole.ASSISTANT)
_ANAESTHESIA_ROLES = (
    ParticipantRole.ANAESTHETIST,
    ParticipantRole.ANAESTHESIA_NURSE,
)


def _full_name(user) -> str:
    if user is None:
        return ""
    return getattr(user, "full_name", "") or getattr(user, "email", "")


def _participant_line(participant) -> str:
    if participant.user_id:
        identity = _full_name(participant.user)
    else:
        identity = participant.external_name
    if participant.external_title and not participant.user_id:
        return f"{identity} ({participant.external_title})"
    return identity


def _team_lines(procedure: SurgicalProcedure, roles) -> list[str]:
    lines = []
    if ParticipantRole.PRIMARY_OPERATOR in roles:
        lines.append(f"{_full_name(procedure.author)} — chirurgien principal")
    for participant in procedure.participants.select_related("user"):
        if participant.role in roles and participant.user_id != procedure.author_id:
            role_label = participant.get_role_display()
            lines.append(f"{_participant_line(participant)} — {role_label}")
    return lines


def _anaesthesia_label(procedure: SurgicalProcedure) -> str:
    if not procedure.anaesthesia_type:
        return ""
    if procedure.anaesthesia_type_other.strip():
        extra = procedure.anaesthesia_type_other.strip()
    else:
        extra = ""
    label = procedure.get_anaesthesia_type_display()
    return f"{label} ({extra})" if extra else label


def _indication_text(procedure: SurgicalProcedure) -> str:
    parts = []
    if procedure.indication_preop.strip():
        parts.append(f"Pré-opératoire : {procedure.indication_preop.strip()}")
    if procedure.indication_postop.strip():
        parts.append(f"Post-opératoire : {procedure.indication_postop.strip()}")
    return "\n".join(parts)


def build_post_op_report(procedure: SurgicalProcedure) -> dict:
    """Return the ten ordered report sections for one procedure."""
    values = {
        "patient_code": procedure.patient_reference.code
        if procedure.patient_reference_id
        else "",
        "procedure_type": (
            f"{procedure.procedure_name} ({procedure.get_category_display()})"
        ),
        "indication": _indication_text(procedure),
        "surgeons": "\n".join(_team_lines(procedure, _SURGICAL_ROLES)),
        "anaesthesia_team": "\n".join(
            _team_lines(procedure, _ANAESTHESIA_ROLES)
        ),
        "anaesthesia_type": _anaesthesia_label(procedure),
        "findings": procedure.operative_findings,
        "steps": procedure.steps_performed,
        "procedure": procedure.procedure_performed,
        "postoperative_treatment": procedure.postoperative,
    }
    sections = [
        {
            "key": key,
            "label_fr": label_fr,
            "label_en": label_en,
            "value": values[key],
        }
        for key, label_fr, label_en in POST_OP_SECTIONS
    ]
    return {
        "procedure_id": str(procedure.pk),
        "reference": procedure.reference,
        "status": procedure.status,
        "version": procedure.version,
        "sections": sections,
    }


def render_post_op_report_pdf(procedure: SurgicalProcedure) -> bytes:
    report = build_post_op_report(procedure)
    rows = [
        [f"{index}. {section['label_fr']} / {section['label_en']}", section["value"]]
        for index, section in enumerate(report["sections"], start=1)
    ]
    subtitle = (
        f"{procedure.reference} · {procedure.procedure_date.isoformat()} · "
        f"v{procedure.version}"
    )
    return render_pdf(
        f"Rapport post-opératoire — {procedure.reference}",
        subtitle,
        ["Section", "Contenu"],
        rows,
    )
