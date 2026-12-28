import pytest
from django.core.exceptions import ImproperlyConfigured

from apps.logbook import uploads


def test_local_is_the_default(settings):
    settings.PRIVATE_STORAGE_BACKEND = "local"
    assert isinstance(uploads.build_private_storage(), uploads.PrivateMediaStorage)


def test_unknown_backend_is_rejected(settings):
    settings.PRIVATE_STORAGE_BACKEND = "ftp"
    with pytest.raises(ImproperlyConfigured, match="PRIVATE_STORAGE_BACKEND"):
        uploads.build_private_storage()


def test_s3_requires_a_bucket(settings):
    settings.PRIVATE_STORAGE_BACKEND = "s3"
    settings.PRIVATE_STORAGE_S3_BUCKET = ""
    with pytest.raises(ImproperlyConfigured, match="PRIVATE_STORAGE_S3_BUCKET"):
        uploads.build_private_storage()


def test_local_storage_has_no_url(settings, tmp_path):
    settings.PRIVATE_MEDIA_ROOT = tmp_path
    storage = uploads.PrivateMediaStorage()
    with pytest.raises(ValueError, match="not accessible via a URL"):
        storage.url("procedures/example.pdf")


def test_s3_storage_has_no_url(settings):
    pytest.importorskip("storages", reason="django-storages is optional at test time")
    settings.PRIVATE_STORAGE_BACKEND = "s3"
    settings.PRIVATE_STORAGE_S3_BUCKET = "star-private-test"
    settings.PRIVATE_STORAGE_S3_REGION = "eu-west-1"
    settings.PRIVATE_STORAGE_S3_ACCESS_KEY = "test-key"
    settings.PRIVATE_STORAGE_S3_SECRET_KEY = "test-secret"

    storage = uploads.build_private_storage()

    assert storage.bucket_name == "star-private-test"
    assert storage.location == "private"
    with pytest.raises(ValueError, match="not accessible via a URL"):
        storage.url("disputes/example.pdf")


def test_s3_addressing_style_is_optional(settings):
    pytest.importorskip("storages", reason="django-storages is optional at test time")
    settings.PRIVATE_STORAGE_BACKEND = "s3"
    settings.PRIVATE_STORAGE_S3_BUCKET = "star-private-test"
    settings.PRIVATE_STORAGE_S3_ENDPOINT_URL = "https://account.r2.cloudflarestorage.com"
    settings.PRIVATE_STORAGE_S3_REGION = "auto"
    settings.PRIVATE_STORAGE_S3_ACCESS_KEY = "test-key"
    settings.PRIVATE_STORAGE_S3_SECRET_KEY = "test-secret"
    settings.PRIVATE_STORAGE_S3_ADDRESSING_STYLE = "path"

    storage = uploads.build_private_storage()

    assert storage.addressing_style == "path"
    assert storage.endpoint_url == "https://account.r2.cloudflarestorage.com"
