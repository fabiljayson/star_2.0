"""External participants and atomic nested team updates (PR #1 fixes)."""

import pytest

from apps.accounts.models import UserRole
from apps.accounts.tests.factories import RoleAssignmentFactory, UserFactory
from apps.core.models import AuditEvent
from apps.logbook.models import (
    ProcedureNoteVersion,
    ProcedureParticipant,
    ProcedureStatus,
    VersionChangeKind,
)
from apps.logbook.tests.factories import (
    ProcedureParticipantFactory,
    SurgicalProcedureFactory,
)
from apps.organizations.tests.factories import InstitutionFactory

from .helpers import error_details

pytestmark = pytest.mark.django_db


@pytest.fixture
def world():
    institution = InstitutionFactory(name="Team Institute")
    author = UserFactory(email="team-author@example.test")
    RoleAssignmentFactory(
        user=author, role=UserRole.SUPERVISOR, institution=institution
    )
    procedure = SurgicalProcedureFactory(
        institution=institution,
        author=author,
        procedure_name="Appendicectomy",
        summary="Original note.",
    )
    return {"institution": institution, "author": author, "procedure": procedure}


def _participants_url(procedure):
    return f"/api/v1/procedures/{procedure.pk}/participants/"


def _detail_url(procedure):
    return f"/api/v1/procedures/{procedure.pk}/"


# ── POST procedures/<id>/participants/ with external people ────────────
def test_post_external_participant_is_created(client_factory, world):
    client = client_factory(world["author"])
    response = client.post(
        _participants_url(world["procedure"]),
        {
            "external_name": "Dr Awa Ndiaye",
            "external_title": "Visiting surgeon",
            "role": "assistant",
        },
    )

    assert response.status_code == 201, response.data
    assert response.data["user"] is None
    assert response.data["external_name"] == "Dr Awa Ndiaye"
    participant = ProcedureParticipant.objects.get(pk=response.data["id"])
    assert participant.user_id is None
    assert AuditEvent.objects.filter(
        action=AuditEvent.Action.PARTICIPANT_ADDED,
        object_pk=str(participant.pk),
    ).exists()


def test_post_allows_several_external_participants(client_factory, world):
    client = client_factory(world["author"])
    url = _participants_url(world["procedure"])
    first = client.post(
        url, {"external_name": "Dr One", "role": "assistant"}
    )
    second = client.post(
        url, {"external_name": "Nurse Two", "role": "anaesthesia_nurse"}
    )

    assert first.status_code == 201, first.data
    assert second.status_code == 201, second.data
    assert (
        world["procedure"].participants.filter(user__isnull=True).count() == 2
    )


def test_post_requires_user_or_external_name(client_factory, world):
    client = client_factory(world["author"])
    response = client.post(
        _participants_url(world["procedure"]), {"role": "assistant"}
    )
    assert response.status_code == 400


def test_post_still_rejects_duplicate_real_user(client_factory, world):
    member = UserFactory(email="team-member@example.test")
    client = client_factory(world["author"])
    url = _participants_url(world["procedure"])
    first = client.post(url, {"user": member.pk, "role": "assistant"})
    again = client.post(url, {"user": member.pk, "role": "observer"})

    assert first.status_code == 201, first.data
    assert again.status_code == 400
    assert world["procedure"].participants.filter(user=member).count() == 1


# ── PATCH procedure with nested team ───────────────────────────────────
def test_patch_team_is_atomic_with_content(client_factory, world):
    procedure = world["procedure"]
    keeper = UserFactory(email="team-keeper@example.test")
    ProcedureParticipantFactory(procedure=procedure, user=keeper, role="assistant")
    client = client_factory(world["author"])

    # The second row is invalid (the author cannot be a participant), so the
    # content change and the deletion of the existing team must roll back.
    response = client.patch(
        _detail_url(procedure),
        {
            "summary": "Should not be saved.",
            "participants": [
                {"external_name": "Dr Valid", "role": "assistant"},
                {"user": world["author"].pk, "role": "assistant"},
            ],
        },
    )

    assert response.status_code == 400
    procedure.refresh_from_db()
    assert procedure.summary == "Original note."
    assert list(procedure.participants.values_list("user_id", flat=True)) == [
        keeper.pk
    ]


def test_patch_team_rejects_marketplace_account(client_factory, world):
    procedure = world["procedure"]
    supplier = UserFactory(email="team-supplier@example.test")
    RoleAssignmentFactory(user=supplier, role=UserRole.SUPPLIER, institution=None)
    client = client_factory(world["author"])

    response = client.patch(
        _detail_url(procedure),
        {"participants": [{"user": supplier.pk, "role": "assistant"}]},
    )

    assert response.status_code == 400
    assert "participants" in error_details(response)
    assert not procedure.participants.exists()


def test_create_team_rejects_marketplace_account(client_factory, world):
    supplier = UserFactory(email="team-supplier-create@example.test")
    RoleAssignmentFactory(user=supplier, role=UserRole.SUPPLIER, institution=None)
    client = client_factory(world["author"])

    response = client.post(
        "/api/v1/procedures/",
        {
            "institution": world["institution"].pk,
            "procedure_date": "2026-11-02",
            "procedure_name": "Supplier on the team",
            "participants": [{"user": supplier.pk, "role": "assistant"}],
        },
    )

    assert response.status_code == 400
    assert not ProcedureParticipant.objects.filter(user=supplier).exists()


def test_team_only_change_on_approved_record_forces_rereview(
    client_factory, world
):
    procedure = world["procedure"]
    original = UserFactory(email="team-original@example.test")
    ProcedureParticipantFactory(procedure=procedure, user=original, role="assistant")
    procedure.status = ProcedureStatus.APPROVED
    procedure.save()
    client = client_factory(world["author"])

    response = client.patch(
        _detail_url(procedure),
        {
            "participants": [
                {
                    "external_name": "Dr Replacement",
                    "external_title": "Locum",
                    "role": "assistant",
                }
            ]
        },
    )

    assert response.status_code == 200, response.data
    procedure.refresh_from_db()
    assert procedure.status == ProcedureStatus.SUBMITTED
    assert procedure.version == 2
    assert procedure.approved_at is None

    version = ProcedureNoteVersion.objects.get(
        procedure=procedure, change_kind=VersionChangeKind.CORRECTION
    )
    # The correction snapshot keeps the team that was approved.
    assert version.snapshot["participants"] == [
        {
            "user": str(original.pk),
            "external_name": "",
            "external_title": "",
            "role": "assistant",
        }
    ]
    team = list(procedure.participants.all())
    assert len(team) == 1 and team[0].external_name == "Dr Replacement"

    audit = AuditEvent.objects.filter(
        action=AuditEvent.Action.PROCEDURE_CORRECTED, object_pk=str(procedure.pk)
    ).latest("created_at")
    assert "participants" in audit.metadata["fields"]


def test_add_participant_on_approved_record_creates_correction(
    client_factory, world
):
    procedure = world["procedure"]
    procedure.status = ProcedureStatus.APPROVED
    procedure.version = 3
    procedure.save()
    client = client_factory(world["author"])

    response = client.post(
        _participants_url(procedure),
        {"external_name": "Dr Latecomer", "role": "assistant"},
    )

    assert response.status_code == 201, response.data
    procedure.refresh_from_db()
    assert procedure.status == ProcedureStatus.SUBMITTED
    assert procedure.version == 4
    assert procedure.approved_at is None

    version = ProcedureNoteVersion.objects.get(
        procedure=procedure, change_kind=VersionChangeKind.CORRECTION
    )
    # The snapshot keeps the team as it was approved (empty here).
    assert version.snapshot["participants"] == []
    assert procedure.participants.filter(external_name="Dr Latecomer").exists()


def test_remove_participant_on_approved_record_creates_correction(
    client_factory, world
):
    procedure = world["procedure"]
    participant = ProcedureParticipantFactory(
        procedure=procedure, user=None, external_name="Dr Departing", role="observer"
    )
    procedure.status = ProcedureStatus.APPROVED
    procedure.save()
    client = client_factory(world["author"])

    response = client.delete(
        f"{_participants_url(procedure)}{participant.pk}/"
    )

    assert response.status_code == 204
    procedure.refresh_from_db()
    assert procedure.status == ProcedureStatus.SUBMITTED
    assert procedure.version == 2

    version = ProcedureNoteVersion.objects.get(
        procedure=procedure, change_kind=VersionChangeKind.CORRECTION
    )
    # The snapshot keeps the departing member as approved.
    assert version.snapshot["participants"] == [
        {
            "user": None,
            "external_name": "Dr Departing",
            "external_title": "",
            "role": "observer",
        }
    ]
    assert not procedure.participants.exists()


def test_participant_change_on_draft_record_keeps_version(client_factory, world):
    procedure = world["procedure"]
    client = client_factory(world["author"])

    response = client.post(
        _participants_url(procedure),
        {"external_name": "Dr Early", "role": "assistant"},
    )

    assert response.status_code == 201, response.data
    procedure.refresh_from_db()
    assert procedure.status == ProcedureStatus.DRAFT
    assert procedure.version == 1
    assert not ProcedureNoteVersion.objects.filter(procedure=procedure).exists()


def test_unchanged_team_on_approved_record_keeps_approval(client_factory, world):
    procedure = world["procedure"]
    member = UserFactory(email="team-same@example.test")
    ProcedureParticipantFactory(procedure=procedure, user=member, role="assistant")
    procedure.status = ProcedureStatus.APPROVED
    procedure.save()
    client = client_factory(world["author"])

    response = client.patch(
        _detail_url(procedure),
        {"participants": [{"user": member.pk, "role": "assistant"}]},
    )

    assert response.status_code == 200, response.data
    procedure.refresh_from_db()
    assert procedure.status == ProcedureStatus.APPROVED
    assert procedure.version == 1
    assert not ProcedureNoteVersion.objects.filter(procedure=procedure).exists()


def test_submit_snapshot_includes_team(client_factory, world):
    procedure = world["procedure"]
    ProcedureParticipant.objects.create(
        procedure=procedure, external_name="Dr Snapshot", role="anaesthetist"
    )
    client_factory(world["author"]).post(f"{_detail_url(procedure)}submit/")

    version = ProcedureNoteVersion.objects.get(
        procedure=procedure, change_kind=VersionChangeKind.SUBMITTED
    )
    assert version.snapshot["participants"] == [
        {
            "user": None,
            "external_name": "Dr Snapshot",
            "external_title": "",
            "role": "anaesthetist",
        }
    ]
