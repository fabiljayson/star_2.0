from config.settings.base import _database_from_url


def test_pooled_neon_url_disables_server_side_cursors(monkeypatch):
    monkeypatch.delenv("DB_DISABLE_SERVER_SIDE_CURSORS", raising=False)
    config = _database_from_url(
        "postgresql://u:p@ep-x-123-pooler.eu-central-1.aws.neon.tech/star?sslmode=require"
    )
    assert config["DISABLE_SERVER_SIDE_CURSORS"] is True
    assert config["OPTIONS"]["sslmode"] == "require"


def test_direct_url_keeps_server_side_cursors(monkeypatch):
    monkeypatch.delenv("DB_DISABLE_SERVER_SIDE_CURSORS", raising=False)
    config = _database_from_url(
        "postgresql://u:p@ep-x-123.eu-central-1.aws.neon.tech/star?sslmode=require"
    )
    assert "DISABLE_SERVER_SIDE_CURSORS" not in config


def test_env_override_forces_setting(monkeypatch):
    monkeypatch.setenv("DB_DISABLE_SERVER_SIDE_CURSORS", "true")
    config = _database_from_url("postgresql://u:p@db.internal/star")
    assert config["DISABLE_SERVER_SIDE_CURSORS"] is True
