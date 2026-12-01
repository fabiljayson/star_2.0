from __future__ import annotations

import hashlib
import json
import os
import urllib.error
import urllib.request
import uuid
from dataclasses import dataclass
from pathlib import PurePosixPath

from django.conf import settings
from rest_framework import exceptions, status

# Extension → audio container verified from magic bytes (filenames and
# declared MIME types are never trusted).
AUDIO_KIND_BY_EXTENSION = {
    ".wav": "wav",
    ".ogg": "ogg",
    ".webm": "webm",
    ".mp3": "mp3",
    ".m4a": "m4a",
}

# Deterministic mock transcripts — clearly labelled, never presented as
# real speech or medically accurate output.
_MOCK_TEXT = {
    "en": (
        "[SIMULATED TRANSCRIPTION - MOCK PROVIDER, NOT REAL SPEECH] "
        "Demonstration operative note dictation for the STAR platform. "
        "The patient reference stays pseudonymous. Review and correct this "
        "text manually before saving a draft or submitting the record."
    ),
    "fr": (
        "[TRANSCRIPTION SIMULEE - MOCK, PAS DE VRAIE PAROLE] "
        "Diction de note operatoire de demonstration pour la plateforme STAR. "
        "La reference patient reste pseudonyme. Relisez et corrigez ce texte "
        "avant d'enregistrer un brouillon ou de soumettre le compte rendu."
    ),
}


class TranscriptionUnavailable(exceptions.APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = (
        "The transcription service is unavailable. Continue typing manually; "
        "your draft is untouched."
    )
    default_code = "transcription_unavailable"


@dataclass(frozen=True)
class TranscriptionResult:
    text: str
    language: str
    provider: str
    simulated: bool
    confidence: float
    uncertain: bool


class BaseTranscriptionProvider:
    name = "base"

    def transcribe(self, data: bytes, *, language: str, filename: str) -> TranscriptionResult:
        raise NotImplementedError


class MockTranscriptionProvider(BaseTranscriptionProvider):
    """Deterministic development provider.

    Honours `TRANSCRIPTION_MOCK_FAILURE` so automated tests and demos can
    exercise the provider-failure path without any external dependency.
    """

    name = "mock"

    def transcribe(self, data: bytes, *, language: str, filename: str) -> TranscriptionResult:
        if settings.TRANSCRIPTION_MOCK_FAILURE:
            raise TranscriptionUnavailable(
                "The configured transcription provider did not accept the "
                "audio (simulated outage). Your draft is untouched."
            )
        return TranscriptionResult(
            text=_MOCK_TEXT.get(language, _MOCK_TEXT["en"]),
            language=language,
            provider=self.name,
            simulated=True,
            confidence=0.0,
            uncertain=True,
        )


# Audio container → MIME type sent to the provider, keyed by the canonical
# kind detected from magic bytes (never from the client's declared type).
_CONTENT_TYPE_BY_KIND = {
    "wav": "audio/wav",
    "ogg": "audio/ogg",
    "webm": "audio/webm",
    "mp3": "audio/mpeg",
    "m4a": "audio/mp4",
}


def _multipart_body(
    fields: dict[str, str], *, filename: str, data: bytes, content_type: str
) -> tuple[bytes, str]:
    """Encode one file plus scalar fields as multipart/form-data (stdlib only)."""
    boundary = f"----star{uuid.uuid4().hex}"
    chunks: list[bytes] = []
    for name, value in fields.items():
        chunks.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n'
            f"{value}\r\n".encode()
        )
    chunks.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; '
        f'filename="{filename}"\r\nContent-Type: {content_type}\r\n\r\n'.encode()
    )
    chunks.append(data)
    chunks.append(f"\r\n--{boundary}--\r\n".encode())
    return b"".join(chunks), boundary


def _post_transcription(
    url: str, *, api_key: str, body: bytes, content_type: str, timeout: int
) -> dict:
    """POST the recording and return the decoded JSON response.

    Separate module-level function so tests can fake the provider without
    opening a socket.
    """
    request = urllib.request.Request(
        url,
        data=body,
        method="POST",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": content_type,
            "Accept": "application/json",
            "User-Agent": "star-transcription/1.0",
        },
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


class OpenAICompatibleTranscriptionProvider(BaseTranscriptionProvider):
    """Any service exposing the OpenAI audio-transcription contract.

    `POST {TRANSCRIPTION_API_URL}/audio/transcriptions` with a multipart
    recording returns `{"text": "..."}`. That covers hosted providers and
    self-hosted Whisper servers alike, so the vendor stays a deployment
    choice rather than a code change.

    The recording is forwarded in memory and never written to storage.
    """

    name = "openai"

    def transcribe(self, data: bytes, *, language: str, filename: str) -> TranscriptionResult:
        api_url = (settings.TRANSCRIPTION_API_URL or "").rstrip("/")
        api_key = settings.TRANSCRIPTION_API_KEY or ""
        if not api_url or not api_key:
            raise TranscriptionUnavailable(
                "The transcription provider is not configured. "
                "Set TRANSCRIPTION_API_URL and TRANSCRIPTION_API_KEY, "
                "or continue typing manually."
            )

        kind = _detected_audio_kind(data[:16])
        content_type = _CONTENT_TYPE_BY_KIND.get(kind or "", "application/octet-stream")
        body, boundary = _multipart_body(
            {
                "model": settings.TRANSCRIPTION_MODEL,
                "language": language,
                "response_format": "json",
            },
            filename=PurePosixPath(filename).name or "dictation",
            data=data,
            content_type=content_type,
        )

        try:
            payload = _post_transcription(
                f"{api_url}/audio/transcriptions",
                api_key=api_key,
                body=body,
                content_type=f"multipart/form-data; boundary={boundary}",
                timeout=settings.TRANSCRIPTION_TIMEOUT_SECONDS,
            )
        except urllib.error.HTTPError as exc:
            raise TranscriptionUnavailable(
                f"The transcription provider rejected the recording (HTTP {exc.code}). "
                "Your draft is untouched."
            ) from None
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise TranscriptionUnavailable(
                "The transcription provider could not be reached. "
                f"Your draft is untouched. ({type(exc).__name__})"
            ) from None
        except (ValueError, UnicodeDecodeError):
            raise TranscriptionUnavailable(
                "The transcription provider returned an unreadable response. "
                "Your draft is untouched."
            ) from None

        text = str(payload.get("text") or "").strip() if isinstance(payload, dict) else ""
        if not text:
            raise TranscriptionUnavailable(
                "The transcription provider returned no text (silence or an "
                "unsupported recording). Your draft is untouched."
            )

        try:
            confidence = float(payload.get("confidence") or 0.0)
        except (TypeError, ValueError):
            confidence = 0.0

        return TranscriptionResult(
            text=text,
            language=str(payload.get("language") or language),
            provider=self.name,
            simulated=False,
            confidence=confidence,
            uncertain=False,
        )


_PROVIDERS = {
    "mock": MockTranscriptionProvider,
    "openai": OpenAICompatibleTranscriptionProvider,
}


def get_provider() -> BaseTranscriptionProvider:
    name = settings.TRANSCRIPTION_PROVIDER
    try:
        return _PROVIDERS[name]()
    except KeyError:
        raise RuntimeError(
            f"Unknown TRANSCRIPTION_PROVIDER '{name}'. "
            f"Available: {', '.join(sorted(_PROVIDERS))}."
        ) from None


def _detected_audio_kind(head: bytes) -> str | None:
    if head[:4] == b"RIFF" and head[8:12] == b"WAVE":
        return "wav"
    if head[:4] == b"OggS":
        return "ogg"
    if head[:4] == b"\x1a\x45\xdf\xa3":  # EBML (WebM/Matroska)
        return "webm"
    if head[:3] == b"ID3":
        return "mp3"
    if len(head) >= 2 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0:
        return "mp3"
    if head[4:8] == b"ftyp":  # MP4/M4A family
        return "m4a"
    return None


def validate_and_read_audio(file) -> dict:
    """Enforce size/extension/content rules for dictation audio uploads."""
    allowed = {
        ext.lower(): AUDIO_KIND_BY_EXTENSION[ext.lower()]
        for ext in settings.AUDIO_ALLOWED_EXTENSIONS
        if ext.lower() in AUDIO_KIND_BY_EXTENSION
    }
    max_bytes = settings.AUDIO_MAX_SIZE_MB * 1024 * 1024

    original_name = getattr(file, "name", "") or ""
    extension = PurePosixPath(original_name).suffix.lower()

    if extension not in allowed:
        raise exceptions.ValidationError(
            {"audio": f"Audio extension '{extension or '(none)'}' is not permitted."}
        )

    size = getattr(file, "size", None)
    if size is not None and size > max_bytes:
        raise exceptions.ValidationError(
            {"audio": f"Audio exceeds the {settings.AUDIO_MAX_SIZE_MB} MB limit."}
        )

    data = file.read()
    if not data:
        raise exceptions.ValidationError({"audio": "The uploaded audio is empty."})
    if len(data) > max_bytes:
        raise exceptions.ValidationError(
            {"audio": f"Audio exceeds the {settings.AUDIO_MAX_SIZE_MB} MB limit."}
        )

    detected = _detected_audio_kind(data[:16])
    expected = allowed[extension]
    if detected is None:
        raise exceptions.ValidationError(
            {
                "audio": "Audio content could not be verified "
                "(the file type is not recognised)."
            }
        )
    if detected != expected:
        raise exceptions.ValidationError(
            {"audio": "Audio content does not match its extension."}
        )

    return {
        "data": data,
        "extension": extension,
        "detected_kind": detected,
        "size_bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
    }


def supported_languages() -> list[str]:
    return [lang.strip().lower() for lang in settings.TRANSCRIPTION_LANGUAGES if lang.strip()]


def provider_name() -> str:
    """Name reported to clients — simulated results are always labelled."""
    return os.environ.get("TRANSCRIPTION_PROVIDER", "mock")
