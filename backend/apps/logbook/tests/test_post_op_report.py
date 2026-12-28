import importlib

import pytest
from django.core.exceptions import ValidationError

from apps.accounts.models import UserRole
from apps.accounts.tests.factories import RoleAssignmentFactory, UserFactory
from apps.logbook.models import (
    AnaesthesiaType,
    ProcedureNoteVersion,
    ProcedureParticipant,
    VersionChangeKind,
)
from apps.logbook.tests.factories import (
    PatientReferenceFactory,
    ProcedureParticipantFactory,
    SurgicalProcedureFactory,
)
from apps.organizations.tests.factories import InstitutionFactory

from .helpers import error_details

pytestmark = pytest.mark.django_db


@pytest.fixture
def world():
    institution = InstitutionFactory(name="Report Institute")
    author = UserFactory(email="report-author@example.test")
    RoleAssignmentFactory(
        user=author, role=UserRole.SUPERVISOR, institution=institution
    )
    procedure = SurgicalProcedureFactory(
        institution=institution,
        author=author,
        procedure_name="Laparoscopic cholecystectomy",
        indication_preop="Symptomatic cholelithiasis",
        procedure_performed="Four-port cholecystectomy.",
    )
    return {
        "institution": institution,
        "author": author,
        "procedure": procedure,
    }


def test_participant_requires_exactly_one_identity(world):
    external = ProcedureParticipant(
        procedure=world["procedure"],
        external_name="Dr Awa Ndiaye",
        external_title="Consultant surgeon",
        role="assistant",
    )
    external.save()
    assert str(external).startswith("Dr Awa Ndiaye")

    with pytest.raises(ValidationError):
        ProcedureParticipant(
            procedure=world["procedure"], role="assistant"
        ).full_clean()

    member = UserFactory(email="member@example.test")
    with pytest.raises(ValidationError):
        ProcedureParticipant(
            procedure=world["procedure"],
            user=member,
            external_name="Also external",
            role="assistant",
        ).full_clean()


def test_author_is_never_a_participant(world):
    with pytest.raises(ValidationError):
        ProcedureParticipant(
            procedure=world["procedure"],
            user=world["author"],
            role="assistant",
        ).full_clean()


def test_external_participants_may_repeat_without_unique_conflict(world):
    ProcedureParticipant.objects.create(
        procedure=world["procedure"],
        external_name="Dr One",
        role="assistant",
    )
    ProcedureParticipant.objects.create(
        procedure=world["procedure"],
        external_name="Dr One",
        role="assistant",
    )
    assert world["procedure"].participants.count() == 2


def test_anaesthesia_other_requires_a_description(world):
    procedure = world["procedure"]
    procedure.anaesthesia_type = AnaesthesiaType.OTHER
    procedure.anaesthesia_type_other = ""
    with pytest.raises(ValidationError) as exc:
        procedure.full_clean()
    assert "anaesthesia_type_other" in exc.value.message_dict

    procedure.anaesthesia_type_other = "Erector spinae block"
    procedure.full_clean()


def test_indication_data_migration_copies_existing_text():
    migration = importlib.import_module(
        "apps.logbook.migrations.0006_post_op_report"
    )
    captured = {}

    class FakeQuerySet:
        def exclude(self, **kwargs):
            captured["exclude"] = kwargs
            return self

        def update(self, **kwargs):
            captured["update"] = kwargs

    class FakeManager:
        def exclude(self, **kwargs):
            return FakeQuerySet().exclude(**kwargs)

    class FakeModel:
        objects = FakeManager()

    class FakeApps:
        def get_model(self, app_label, model_name):
            assert (app_label, model_name) == ("logbook", "SurgicalProcedure")
            return FakeModel

    migration.copy_indication_to_preop(FakeApps(), None)

    assert captured["exclude"] == {"indication": ""}
    assert set(captured["update"]) == {"indication_preop"}


def test_serializer_round_trip_includes_team_link_and_extras(
    client_factory, world
):
    assistant = UserFactory(email="assistant@example.test")
    client = client_factory(world["author"])
    response = client.post(
        "/api/v1/procedures/",
        {
            "institution": world["institution"].pk,
            "procedure_date": "2026-11-02",
            "category": "elective",
            "procedure_name": "Open hernia repair",
            "indication_preop": "Right inguinal hernia",
            "indication_postop": "Recovered well",
            "anaesthesia_type": "other",
            "anaesthesia_type_other": "Field block",
            "operative_findings": "Indirect hernia sac",
            "steps_performed": "Mesh placed",
            "procedure_performed": "Lichtenstein repair",
            "postoperative": "Day case",
            "participants": [
                {"user": assistant.pk, "role": "assistant"},
                {
                    "external_name": "Dr External",
                    "external_title": "Anaesthetist",
                    "role": "anaesthetist",
                },
            ],
        },
    )

    assert response.status_code == 201, response.data
    assert response.data["indication_preop"] == "Right inguinal hernia"
    assert response.data["indication_postop"] == "Recovered well"
    assert response.data["anaesthesia_type_other"] == "Field block"
    assert len(response.data["participants"]) == 2
    external = next(
        row for row in response.data["participants"] if not row["user"]
    )
    assert external["external_name"] == "Dr External"
    assert external["user_detail"] is None


def test_serializer_rejects_other_without_description(client_factory, world):
    client = client_factory(world["author"])
    response = client.patch(
        f"/api/v1/procedures/{world['procedure'].pk}/",
        {"anaesthesia_type": "other"},
    )
    assert response.status_code == 400
    assert "anaesthesia_type_other" in error_details(response)


def test_version_snapshot_contains_report_fields(client_factory, world):
    procedure = world["procedure"]
    procedure.operative_findings = "Gallbladder distended."
    procedure.steps_performed = "Clip and divide cystic duct."
    procedure.indication_postop = "Benign histology."
    procedure.save()

    client_factory(world["author"]).post(
        f"/api/v1/procedures/{procedure.pk}/submit/"
    )

    version = ProcedureNoteVersion.objects.get(
        procedure=procedure, change_kind=VersionChangeKind.SUBMITTED
    )
    assert version.snapshot["operative_findings"] == "Gallbladder distended."
    assert version.snapshot["steps_performed"] == "Clip and divide cystic duct."
    assert version.snapshot["indication_postop"] == "Benign histology."
    assert "indication_preop" in version.snapshot
    assert "anaesthesia_type" in version.snapshot


def test_procedure_performed_accepts_long_text(client_factory, world):
    long_text = ("Lorem ipsum dolor sit amet. " * 3600).strip()
    assert len(long_text) > 100_000
    client = client_factory(world["author"])
    url = f"/api/v1/procedures/{world['procedure'].pk}/"

    saved = client.patch(url, {"procedure_performed": long_text})
    assert saved.status_code == 200, saved.data

    read = client.get(url)
    assert read.status_code == 200
    assert len(read.data["procedure_performed"]) == len(long_text)


def test_report_returns_ten_sections_in_order(client_factory, world):
    procedure = world["procedure"]
    ProcedureParticipantFactory(
        procedure=procedure, user=UserFactory(email="assist@example.test"), role="assistant"
    )
    ProcedureParticipant.objects.create(
        procedure=procedure,
        external_name="Dr Awa",
        external_title="Anaesthetist",
        role="anaesthetist",
    )
    procedure.anaesthesia_type = AnaesthesiaType.GENERAL
    procedure.operative_findings = "Chronic cholecystitis."
    procedure.steps_performed = "Calot dissection."
    procedure.postoperative = "Analgesia, early feeding."
    procedure.save()

    client = client_factory(world["author"])
    response = client.get(
        f"/api/v1/procedures/{procedure.pk}/post-op-report/"
    )

    assert response.status_code == 200
    sections = response.data["sections"]
    assert [section["key"] for section in sections] == [
        "patient_code",
        "procedure_type",
        "indication",
        "surgeons",
        "anaesthesia_team",
        "anaesthesia_type",
        "findings",
        "steps",
        "procedure",
        "postoperative_treatment",
    ]
    assert "chirurgien principal" in sections[3]["value"]
    assert "Dr Awa" in sections[4]["value"]
    assert sections[6]["value"] == "Chronic cholecystitis."
    assert "Laparoscopic cholecystectomy" in sections[1]["value"]


def test_report_is_visible_to_participants_and_hidden_from_outsiders(
    client_factory, world
):
    procedure = world["procedure"]
    participant = UserFactory(email="reader@example.test")
    ProcedureParticipantFactory(
        procedure=procedure, user=participant, role="assistant"
    )

    participant_response = client_factory(participant).get(
        f"/api/v1/procedures/{procedure.pk}/post-op-report/"
    )
    assert participant_response.status_code == 200

    outsider = UserFactory(email="outsider@example.test")
    RoleAssignmentFactory(
        user=outsider,
        role=UserRole.SUPERVISOR,
        institution=InstitutionFactory(name="Elsewhere"),
    )
    outsider_response = client_factory(outsider).get(
        f"/api/v1/procedures/{procedure.pk}/post-op-report/"
    )
    assert outsider_response.status_code == 404


def test_report_pdf_endpoint_returns_pdf(client_factory, world):
    client = client_factory(world["author"])
    response = client.get(
        f"/api/v1/procedures/{world['procedure'].pk}/post-op-report/pdf/"
    )
    assert response.status_code == 200
    assert response["Content-Type"] == "application/pdf"
    assert response.content.startswith(b"%PDF")


def test_report_omits_identifying_patient_data(client_factory, world):
    procedure = world["procedure"]
    reference = PatientReferenceFactory(
        institution=world["institution"], label="OR-3 working label"
    )
    procedure.patient_reference = reference
    procedure.save()

    client = client_factory(world["author"])
    response = client.get(
        f"/api/v1/procedures/{procedure.pk}/post-op-report/"
    )
    section = response.data["sections"][0]
    assert section["value"] == reference.code
    assert reference.label not in section["value"]
