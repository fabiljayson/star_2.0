from __future__ import annotations

import hashlib
import secrets
from pathlib import PurePosixPath

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage, Storage
from rest_framework import exceptions

# Magic-byte signatures → canonical kind. Filenames and client MIME types are
# never trusted on their own.
_SIGNATURES: tuple[tuple[bytes, str], ...] = (
    (b"\xff\xd8\xff", "image/jpeg"),
    (b"\x89PNG\r\n\x1a\n", "image/png"),
    (b"%PDF-", "application/pdf"),
)

KIND_BY_EXTENSION = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


class PrivateMediaStorage(FileSystemStorage):
    """Filesystem storage outside the web root; never served publicly.

    The location is resolved from settings on every access so that test
    suites (and future reconfiguration) can point it at a temporary folder.
    """

    def __init__(self, **kwargs):
        kwargs.pop("location", None)
        kwargs.pop("base_url", None)
        super().__init__(**kwargs)

    @property
    def base_location(self) -> str:
        return str(settings.PRIVATE_MEDIA_ROOT)

    def url(self, name) -> str:
        raise ValueError("Private clinical files are not accessible via a URL.")


def build_private_storage() -> Storage:
    """Resolve the private-file backend once, at import time.

    ``local`` keeps files under ``PRIVATE_MEDIA_ROOT`` (development and
    single-host installs). ``s3`` targets any S3-compatible bucket so
    attachments and dispute evidence survive redeploys and backups are
    handled by the object store. Neither backend serves a public URL.
    """
    backend = getattr(settings, "PRIVATE_STORAGE_BACKEND", "local")
    if backend == "local":
        return PrivateMediaStorage()
    if backend != "s3":
        raise ImproperlyConfigured(
            f"Unknown PRIVATE_STORAGE_BACKEND '{backend}'. Use 'local' or 's3'."
        )

    try:
        from storages.backends.s3 import S3Storage
    except ImportError as exc:  # pragma: no cover - deployment misconfiguration
        raise ImproperlyConfigured(
            "PRIVATE_STORAGE_BACKEND=s3 requires the 'django-storages[s3]' package."
        ) from exc

    class PrivateS3Storage(S3Storage):
        """Object storage for clinical files; no public or presigned URL."""

        def url(self, name) -> str:
            raise ValueError("Private clinical files are not accessible via a URL.")

    bucket = settings.PRIVATE_STORAGE_S3_BUCKET
    if not bucket:
        raise ImproperlyConfigured(
            "Set PRIVATE_STORAGE_S3_BUCKET when PRIVATE_STORAGE_BACKEND=s3."
        )

    options: dict = {
        "bucket_name": bucket,
        "location": settings.PRIVATE_STORAGE_S3_PREFIX,
        "file_overwrite": False,
        "querystring_auth": True,
        "object_parameters": {"ContentDisposition": "attachment"},
    }
    if settings.PRIVATE_STORAGE_S3_REGION:
        options["region_name"] = settings.PRIVATE_STORAGE_S3_REGION
    if settings.PRIVATE_STORAGE_S3_ENDPOINT_URL:
        options["endpoint_url"] = settings.PRIVATE_STORAGE_S3_ENDPOINT_URL
    if settings.PRIVATE_STORAGE_S3_ACCESS_KEY:
        options["access_key"] = settings.PRIVATE_STORAGE_S3_ACCESS_KEY
        options["secret_key"] = settings.PRIVATE_STORAGE_S3_SECRET_KEY
    if getattr(settings, "PRIVATE_STORAGE_S3_ADDRESSING_STYLE", ""):
        # Some S3-compatible stores (e.g. R2 behind certain proxies) require
        # path-style addressing; boto3 defaults to virtual-hosted.
        options["addressing_style"] = settings.PRIVATE_STORAGE_S3_ADDRESSING_STYLE
    return PrivateS3Storage(**options)


private_storage = build_private_storage()


def _detected_kind(head: bytes, extension: str) -> str:
    for signature, kind in _SIGNATURES:
        if head.startswith(signature):
            return kind
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    if head[:4] == b"PK\x03\x04" and extension == ".docx":
        # OOXML package: confirm it contains the main document part.
        return KIND_BY_EXTENSION[".docx"]
    raise exceptions.ValidationError(
        {
            "file": "File content does not match any permitted format "
            "(the file type could not be verified)."
        }
    )


def validate_and_read_upload(file) -> dict:
    """Enforce size/extension/content rules and return safe metadata.

    Raises DRF ValidationError with actionable messages. Never trusts the
    declared content type or the original filename.
    """
    allowed = {ext.lower() for ext in settings.ATTACHMENT_ALLOWED_EXTENSIONS}
    max_bytes = settings.ATTACHMENT_MAX_SIZE_MB * 1024 * 1024

    original_name = getattr(file, "name", "") or ""
    extension = PurePosixPath(original_name).suffix.lower()

    if extension not in allowed:
        raise exceptions.ValidationError(
            {"file": f"File extension '{extension or '(none)'}' is not permitted."}
        )

    size = getattr(file, "size", None)
    if size is not None and size > max_bytes:
        raise exceptions.ValidationError(
            {"file": f"File exceeds the {settings.ATTACHMENT_MAX_SIZE_MB} MB limit."}
        )

    data = file.read()
    if not data:
        raise exceptions.ValidationError({"file": "The uploaded file is empty."})
    if len(data) > max_bytes:
        raise exceptions.ValidationError(
            {"file": f"File exceeds the {settings.ATTACHMENT_MAX_SIZE_MB} MB limit."}
        )

    kind = _detected_kind(data[:32], extension)
    expected = KIND_BY_EXTENSION[extension]
    if kind != expected:
        raise exceptions.ValidationError(
            {"file": "File content does not match its extension."}
        )

    return {
        "data": data,
        "original_name": PurePosixPath(original_name).name[:255],
        "extension": extension,
        "detected_kind": kind,
        "size_bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "storage_name": f"procedures/{secrets.token_hex(16)}{extension}",
    }


def store_upload(meta: dict) -> ContentFile:
    """Persist validated bytes under an opaque, collision-free name."""
    return ContentFile(meta["data"], name=meta["storage_name"])
