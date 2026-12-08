import pytest
from django.utils import timezone

from apps.accounts.models import UserRole
from apps.accounts.tests.factories import RoleAssignmentFactory, UserFactory
from apps.logbook.tests.factories import SurgicalProcedureFactory
from apps.organizations.tests.factories import DepartmentFactory, InstitutionFactory
from apps.training.tests.factories import TrainingPlacementFactory

pytestmark = pytest.mark.django_db


@pytest.fixture
def world():
    institution = InstitutionFactory(name="Analytics Institute")
    dept = DepartmentFactory(institution=institution, name="General Surgery")
    surgeon = UserFactory(email="an-surgeon@example.test")
    trainee = UserFactory(email="an-trainee@example.test")
    supervisor = UserFactory(email="an-supervisor@example.test")
    manager = UserFactory(email="an-manager@example.test")
    other = UserFactory(email="an-other@example.test")
    other_inst = InstitutionFactory(name="Other Institute")

    # Platform-scoped roles must not carry institution.
    RoleAssignmentFactory(user=surgeon, role=UserRole.INDEPENDENT_SURGEON)
    RoleAssignmentFactory(user=trainee, role=UserRole.TRAINEE, institution=institution, department=dept)
    RoleAssignmentFactory(user=supervisor, role=UserRole.SUPERVISOR, institution=institution)
    RoleAssignmentFactory(
        user=manager,
        role=UserRole.DEPARTMENT_MANAGER,
        institution=institution,
        department=dept,
    )
    RoleAssignmentFactory(user=other, role=UserRole.INDEPENDENT_SURGEON)

    TrainingPlacementFactory(
        institution=institution, department=dept, trainee=trainee, supervisor=supervisor
    )

    recent = timezone.localdate()
    p1 = SurgicalProcedureFactory(
        institution=institution,
        department=dept,
        author=trainee,
        procedure_name="Appendectomy",
        status="approved",
        procedure_date=recent,
    )
    p2 = SurgicalProcedureFactory(
        institution=institution,
        department=dept,
        author=surgeon,
        procedure_name="Hernia repair",
        status="submitted",
        is_flagged=True,
        flag_reason="Missing diagnosis",
        procedure_date=recent,
    )
    SurgicalProcedureFactory(
        institution=other_inst,
        author=other,
        procedure_name="Outside case",
        procedure_date=recent,
    )
    return {
        "institution": institution,
        "dept": dept,
        "surgeon": surgeon,
        "trainee": trainee,
        "supervisor": supervisor,
        "manager": manager,
        "other": other,
        "p1": p1,
        "p2": p2,
    }


def test_independent_surgeon_sees_only_own_cases(client_factory, world):
    client = client_factory(world["surgeon"])
    response = client.get("/api/v1/analytics/surgeon/")
    assert response.status_code == 200
    data = response.data
    assert data["scope"]["level"] == "individual"
    assert data["summary"]["total_cases"] == 1
    expected = world["surgeon"].full_name or world["surgeon"].email
    assert all(row["surgeon"] == expected for row in data["recent_cases"])


def test_supervisor_can_view_supervised_trainee_and_cannot_view_unrelated(client_factory, world):
    client = client_factory(world["supervisor"])
    ok = client.get(f"/api/v1/analytics/surgeon/?surgeon={world['trainee'].pk}")
    assert ok.status_code == 200
    assert ok.data["summary"]["total_cases"] >= 1

    denied = client.get(f"/api/v1/analytics/surgeon/?surgeon={world['other'].pk}")
    assert denied.status_code == 403


def test_department_manager_scoped_to_department(client_factory, world):
    client = client_factory(world["manager"])
    response = client.get("/api/v1/analytics/surgeon/")
    assert response.status_code == 200
    assert response.data["scope"]["level"] == "department"
    assert response.data["summary"]["total_cases"] == 2


def test_marketplace_blocked(client_factory):
    supplier = UserFactory(email="an-supplier@example.test")
    RoleAssignmentFactory(user=supplier, role=UserRole.SUPPLIER, institution=None)
    client = client_factory(supplier)
    response = client.get("/api/v1/analytics/surgeon/")
    assert response.status_code == 403


def test_flag_and_resolve_case(client_factory, world):
    client = client_factory(world["manager"])
    flag = client.post(
        f"/api/v1/analytics/cases/{world['p1'].pk}/flag/",
        {"reason": "Incomplete note"},
        format="json",
    )
    assert flag.status_code == 200
    world["p1"].refresh_from_db()
    assert world["p1"].is_flagged is True
    assert world["p1"].flag_reason == "Incomplete note"

    resolve = client.post(
        f"/api/v1/analytics/cases/{world['p1'].pk}/resolve/",
        {"resolution": "Note corrected"},
        format="json",
    )
    assert resolve.status_code == 200
    world["p1"].refresh_from_db()
    assert world["p1"].is_flagged is False
    assert world["p1"].flag_resolution == "Note corrected"


def test_response_shape_keys(client_factory, world):
    client = client_factory(world["manager"])
    response = client.get("/api/v1/analytics/surgeon/")
    assert response.status_code == 200
    data = response.data
    for key in [
        "filters",
        "scope",
        "access",
        "summary",
        "case_volume",
        "volume_by_date",
        "procedure_distribution",
        "practice_adoption",
        "by_surgeon",
        "by_procedure_type",
        "flagged_cases",
        "recent_cases",
        "historical_comparison",
        "selectors",
    ]:
        assert key in data
    assert "can_view_flagged_resolution" in data["access"]
    assert "surgeons" in data["selectors"]