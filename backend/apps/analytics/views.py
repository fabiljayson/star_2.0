from __future__ import annotations

from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import exceptions, permissions, status, views
from rest_framework.response import Response

from apps.core.audit import record_audit
from apps.core.models import AuditEvent
from apps.logbook.services import visible_procedures

from .services import build_surgeon_analytics, can_manage_case_flag


def _parse_date(value: str | None):
    if not value:
        return None
    try:
        from datetime import date

        return date.fromisoformat(value)
    except ValueError:
        raise exceptions.ValidationError({"date": "Expected an ISO date (YYYY-MM-DD)."}) from None


class SurgeonAnalyticsView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        params = request.query_params
        data = build_surgeon_analytics(
            request.user,
            date_from=_parse_date(params.get("date_from")),
            date_to=_parse_date(params.get("date_to")),
            institution=params.get("institution") or None,
            department=params.get("department") or None,
            surgeon=params.get("surgeon") or None,
            procedure_name=params.get("procedure_name") or params.get("q") or None,
            view=params.get("view") or "overview",
        )
        return Response(data)


class CaseFlagView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        procedure = get_object_or_404(
            visible_procedures(request.user).select_related("institution", "author"), pk=pk
        )
        if not can_manage_case_flag(request.user, procedure):
            raise exceptions.PermissionDenied("You cannot flag this case.")

        reason = str(request.data.get("reason") or "").strip()
        if not reason:
            raise exceptions.ValidationError({"reason": "A reason is required to flag a case."})

        procedure.is_flagged = True
        procedure.flag_reason = reason
        procedure.flagged_at = timezone.now()
        procedure.flagged_by = request.user
        procedure.save(update_fields=["is_flagged", "flag_reason", "flagged_at", "flagged_by", "updated_at"])
        record_audit(
            request=request,
            actor=request.user,
            action=AuditEvent.Action.PROCEDURE_UPDATED,
            object_type="surgical_procedure",
            object_pk=procedure.pk,
            institution=procedure.institution,
            metadata={"flagged": True, "reference": procedure.reference},
        )
        return Response(
            {
                "id": str(procedure.pk),
                "is_flagged": procedure.is_flagged,
                "flag_reason": procedure.flag_reason,
                "flagged_at": procedure.flagged_at,
            },
            status=status.HTTP_200_OK,
        )


class CaseResolveView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        procedure = get_object_or_404(
            visible_procedures(request.user).select_related("institution", "author"), pk=pk
        )
        if not can_manage_case_flag(request.user, procedure):
            raise exceptions.PermissionDenied("You cannot resolve this case.")
        if not procedure.is_flagged:
            raise exceptions.ValidationError({"case": "This case is not flagged."})

        resolution = str(request.data.get("resolution") or "").strip()
        if not resolution:
            raise exceptions.ValidationError({"resolution": "A resolution note is required."})

        procedure.is_flagged = False
        procedure.flag_resolution = resolution
        procedure.flag_resolved_at = timezone.now()
        procedure.save(
            update_fields=["is_flagged", "flag_resolution", "flag_resolved_at", "updated_at"]
        )
        record_audit(
            request=request,
            actor=request.user,
            action=AuditEvent.Action.PROCEDURE_UPDATED,
            object_type="surgical_procedure",
            object_pk=procedure.pk,
            institution=procedure.institution,
            metadata={"flagged": False, "resolved": True, "reference": procedure.reference},
        )
        return Response(
            {
                "id": str(procedure.pk),
                "is_flagged": procedure.is_flagged,
                "flag_resolution": procedure.flag_resolution,
                "flag_resolved_at": procedure.flag_resolved_at,
            },
            status=status.HTTP_200_OK,
        )