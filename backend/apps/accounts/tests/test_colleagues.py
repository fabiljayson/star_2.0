"""Same-institution colleague lookup (/users/colleagues/)."""

import pytest

from apps.accounts.models import UserRole
from apps.accounts.tests.factories import (
    PlatformAdminFactory,
    RoleAssignmentFactory,
    UserFactory,
)
from apps.organizations.tests.factories import InstitutionFactory

pytestmark = pytest.mark.django_db


def _url(institution, search=""):
    return f"/api/v1/users/colleagues/?institution={institution}&search={search}"


@pytest.fixture
def world():
    institution = InstitutionFactory(name="Colleague General")
    other = InstitutionFactory(name="Other Hospital")
    surgeon = UserFactory(
        email="surgeon@example.test", first_name="Awa", last_name="Sarr"
    )
    RoleAssignmentFactory(
        user=surgeon, role=UserRole.SUPERVISOR, institution=institution
    )
    colleague = UserFactory(
        email="nurse@example.test", first_name="Moussa", last_name="Fall"
    )
    RoleAssignmentFactory(
        user=colleague, role=UserRole.TRAINEE, institution=institution
    )
    outsider = UserFactory(
        email="outsider@example.test", first_name="Moussa", last_name="Diallo"
    )
    RoleAssignmentFactory(user=outsider, role=UserRole.TRAINEE, institution=other)
    return {
        "institution": institution,
        "surgeon": surgeon,
        "colleague": colleague,
        "outsider": outsider,
    }


def test_member_finds_colleagues_at_own_institution(client_factory, world):
    client = client_factory(world["surgeon"])
    response = client.get(_url(world["institution"].pk, "moussa"))

    assert response.status_code == 200, response.data
    emails = [row["email"] for row in response.data["results"]]
    assert emails == [world["colleague"].email]


def test_member_cannot_search_another_institution(client_factory, world):
    client = client_factory(world["surgeon"])
    response = client.get(_url(world["outsider"].role_assignments.first().institution_id, "moussa"))

    assert response.status_code == 403


def test_non_member_is_denied(client_factory, world):
    stranger = UserFactory(email="stranger@example.test")
    RoleAssignmentFactory(user=stranger, role=UserRole.TRAINEE, institution=InstitutionFactory())
    client = client_factory(stranger)
    response = client.get(_url(world["institution"].pk, "moussa"))

    assert response.status_code == 403


def test_platform_admin_can_search_any_institution(client_factory, world):
    admin = PlatformAdminFactory()
    client = client_factory(admin)
    response = client.get(_url(world["institution"].pk, "fall"))

    assert response.status_code == 200, response.data
    assert [row["email"] for row in response.data["results"]] == [
        world["colleague"].email
    ]


def test_institution_is_required_and_validated(client_factory, world):
    client = client_factory(world["surgeon"])

    missing = client.get("/api/v1/users/colleagues/?search=moussa")
    assert missing.status_code == 400

    invalid = client.get("/api/v1/users/colleagues/?institution=nope&search=moussa")
    assert invalid.status_code == 400


def test_search_requires_two_characters(client_factory, world):
    client = client_factory(world["surgeon"])
    response = client.get(_url(world["institution"].pk, "m"))

    assert response.status_code == 400


def test_inactive_users_and_revoked_memberships_are_hidden(client_factory, world):
    institution = world["institution"]
    gone = UserFactory(email="gone@example.test", first_name="Moussa", last_name="Gone")
    RoleAssignmentFactory(user=gone, role=UserRole.TRAINEE, institution=institution)
    gone.is_active = False
    gone.save()

    revoked = UserFactory(email="revoked@example.test", first_name="Moussa", last_name="Revoked")
    assignment = RoleAssignmentFactory(
        user=revoked, role=UserRole.TRAINEE, institution=institution
    )
    assignment.is_active = False
    assignment.save()

    client = client_factory(world["surgeon"])
    response = client.get(_url(institution.pk, "moussa"))

    assert response.status_code == 200, response.data
    emails = [row["email"] for row in response.data["results"]]
    assert world["colleague"].email in emails
    assert gone.email not in emails
    assert revoked.email not in emails


def test_anonymous_is_rejected(api, world):
    response = api.get(_url(world["institution"].pk, "moussa"))
    assert response.status_code == 401
