import pytest
from django.core.management import call_command
from django.core.management.base import CommandError

from apps.core.management.commands import run_maintenance


def test_runs_every_task_in_order(monkeypatch):
    calls: list[str] = []
    monkeypatch.setattr(
        run_maintenance, "call_command", lambda name, *a, **k: calls.append(name)
    )

    call_command("run_maintenance")

    assert calls == list(run_maintenance.TASKS)


def test_failure_still_runs_the_rest_then_exits_non_zero(monkeypatch):
    calls: list[str] = []

    def fake(name, *args, **kwargs):
        calls.append(name)
        if name == "expire_marketplace_orders":
            raise RuntimeError("database unavailable")

    monkeypatch.setattr(run_maintenance, "call_command", fake)

    with pytest.raises(CommandError) as excinfo:
        call_command("run_maintenance")

    assert calls == list(run_maintenance.TASKS)
    assert "expire_marketplace_orders" in str(excinfo.value)


def test_skip_leaves_a_task_out(monkeypatch):
    calls: list[str] = []
    monkeypatch.setattr(
        run_maintenance, "call_command", lambda name, *a, **k: calls.append(name)
    )

    call_command("run_maintenance", skip=["purge_expired_reports"])

    assert calls == [
        "expire_marketplace_orders",
        "expire_marketplace_subscriptions",
    ]
