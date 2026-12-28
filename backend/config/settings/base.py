import os
from datetime import timedelta
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent.parent
load_dotenv(BASE_DIR / ".env")


# ── Environment helpers ────────────────────────────────────────────────
def env_bool(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def env_list(name: str, default: str = "") -> list[str]:
    raw = os.environ.get(name, default)
    return [item.strip() for item in raw.split(",") if item.strip()]


def env_int(name: str, default: int) -> int:
    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return default
    return int(raw)


def env_days(name: str, default: int) -> timedelta:
    return timedelta(days=env_int(name, default))


def env_minutes(name: str, default: int) -> timedelta:
    return timedelta(minutes=env_int(name, default))


# ── Core ───────────────────────────────────────────────────────────────
SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "")
DEBUG = False
ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1")
CSRF_TRUSTED_ORIGINS = env_list("DJANGO_CSRF_TRUSTED_ORIGINS")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Third party
    "corsheaders",
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "django_filters",
    "drf_spectacular",
    # STAR apps
    "apps.core",
    "apps.accounts",
    "apps.organizations",
    "apps.logbook",
    "apps.training",
    "apps.notifications",
    "apps.reports",
    "apps.analytics",
    "apps.marketplace",
    "apps.legal",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "apps.core.middleware.RequestIDMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"


# ── Database ───────────────────────────────────────────────────────────
def _database_from_url(url: str) -> dict:
    """Parse DATABASE_URL (set by Vercel database integrations, e.g. Neon)."""
    parsed = urlparse(url)
    config = {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": unquote(parsed.path.lstrip("/")),
        "USER": unquote(parsed.username or ""),
        "PASSWORD": unquote(parsed.password or ""),
        "HOST": parsed.hostname or "",
        "PORT": str(parsed.port or 5432),
        "CONN_MAX_AGE": env_int("DB_CONN_MAX_AGE", 60),
    }
    options = {}
    query = parse_qs(parsed.query)
    for key in ("sslmode", "channel_binding"):
        if query.get(key):
            options[key] = query[key][0]
    if options:
        config["OPTIONS"] = options
    # Neon's pooled endpoint (host contains "-pooler") runs PgBouncer in
    # transaction mode, which breaks server-side cursors (QuerySet.iterator()
    # and large result sets). Django's documented fix is to disable them.
    # DB_DISABLE_SERVER_SIDE_CURSORS overrides the auto-detection.
    pooled = "-pooler" in (parsed.hostname or "")
    if env_bool("DB_DISABLE_SERVER_SIDE_CURSORS", pooled):
        config["DISABLE_SERVER_SIDE_CURSORS"] = True
    return config


DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.environ.get("POSTGRES_DB", "star"),
        "USER": os.environ.get("POSTGRES_USER", "star"),
        "PASSWORD": os.environ.get("POSTGRES_PASSWORD", "star_dev_password"),
        "HOST": os.environ.get("POSTGRES_HOST", "localhost"),
        "PORT": os.environ.get("POSTGRES_PORT", "5433"),
        "CONN_MAX_AGE": env_int("DB_CONN_MAX_AGE", 60),
    }
}

if os.environ.get("DATABASE_URL"):
    DATABASES = {"default": _database_from_url(os.environ["DATABASE_URL"])}


# ── Auth ───────────────────────────────────────────────────────────────
AUTH_USER_MODEL = "accounts.User"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

JWT_ACCESS_TOKEN_LIFETIME = env_minutes("JWT_ACCESS_TOKEN_LIFETIME_MINUTES", 15)
JWT_REFRESH_TOKEN_LIFETIME = env_days("JWT_REFRESH_TOKEN_LIFETIME_DAYS", 7)
AUTH_ACTION_TOKEN_TTL = env_minutes("AUTH_TOKEN_TTL_MINUTES", 60)
MFA_SESSION_TTL = timedelta(minutes=5)
REQUIRE_MFA_FOR_PLATFORM_ADMINS = env_bool("REQUIRE_MFA_FOR_PLATFORM_ADMINS", False)
REQUIRE_EMAIL_VERIFICATION = env_bool("REQUIRE_EMAIL_VERIFICATION", True)


# ── Django REST Framework ──────────────────────────────────────────────
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "apps.accounts.authentication.JWTAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "DEFAULT_PAGINATION_CLASS": "apps.core.pagination.StandardPagination",
    "PAGE_SIZE": env_int("API_PAGE_SIZE", 20),
    "DEFAULT_FILTER_BACKENDS": [
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ],
    "EXCEPTION_HANDLER": "apps.core.exceptions.api_exception_handler",
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "TEST_REQUEST_DEFAULT_FORMAT": "json",
    "DEFAULT_THROTTLE_RATES": {
        "login": os.environ.get("LOGIN_THROTTLE_RATE", "10/min"),
        "register": "5/hour",
        "password": "5/hour",
        "mfa": "10/min",
        "consent_write": os.environ.get("CONSENT_THROTTLE_RATE", "20/hour"),
        "privacy_request": os.environ.get("PRIVACY_REQUEST_THROTTLE_RATE", "5/hour"),
    },
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": JWT_ACCESS_TOKEN_LIFETIME,
    "REFRESH_TOKEN_LIFETIME": JWT_REFRESH_TOKEN_LIFETIME,
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": True,
    "AUTH_HEADER_TYPES": ("Bearer",),
    "AUTH_TOKEN_CLASSES": ("rest_framework_simplejwt.tokens.AccessToken",),
    "TOKEN_OBTAIN_SERIALIZER": "apps.accounts.jwt.StarTokenObtainPairSerializer",
    "TOKEN_REFRESH_SERIALIZER": "apps.accounts.jwt.StarTokenRefreshSerializer",
}


# ── CORS (browser clients; API also reachable through the Vite proxy) ──
CORS_ALLOWED_ORIGINS = env_list(
    "CORS_ALLOWED_ORIGINS",
    # localhost:5174 is the Vite dev server; the capacitor:// / https://
    # localhost origins are the native app webviews (see web/capacitor.config.ts).
    "http://localhost:5174,http://127.0.0.1:5174,"
    "capacitor://localhost,https://localhost",
)
CORS_ALLOW_CREDENTIALS = False


# ── Email (development prints to the console) ──────────────────────────
FRONTEND_URL = os.environ.get("FRONTEND_URL", "http://localhost:5174").rstrip("/")
DEFAULT_FROM_EMAIL = os.environ.get("DEFAULT_FROM_EMAIL", "star@example.invalid")

MAILERS = {
    "default": {
        "BACKEND": os.environ.get(
            "EMAIL_BACKEND", "django.core.mail.backends.console.EmailBackend"
        ),
        "HOST": os.environ.get("EMAIL_HOST", "localhost"),
        "PORT": env_int("EMAIL_PORT", 1025),
        "USERNAME": os.environ.get("EMAIL_HOST_USER", ""),
        "PASSWORD": os.environ.get("EMAIL_HOST_PASSWORD", ""),
        "USE_TLS": env_bool("EMAIL_USE_TLS", False),
        "TIMEOUT": env_int("EMAIL_TIMEOUT", 10),
    }
}


# ── Uploads / integrations ─────────────────────────────────────────────
# Private clinical files (attachments, dispute evidence) live outside the web
# root. "local" is the development default; "s3" targets any S3-compatible
# object store in production. Neither path ever exposes a public URL.
PRIVATE_STORAGE_BACKEND = os.environ.get("PRIVATE_STORAGE_BACKEND", "local")
PRIVATE_MEDIA_ROOT = Path(
    os.environ.get("PRIVATE_MEDIA_ROOT") or BASE_DIR / "private_media"
)
PRIVATE_STORAGE_S3_BUCKET = os.environ.get("PRIVATE_STORAGE_S3_BUCKET", "")
PRIVATE_STORAGE_S3_PREFIX = os.environ.get("PRIVATE_STORAGE_S3_PREFIX", "private")
PRIVATE_STORAGE_S3_REGION = os.environ.get("PRIVATE_STORAGE_S3_REGION", "")
PRIVATE_STORAGE_S3_ENDPOINT_URL = os.environ.get(
    "PRIVATE_STORAGE_S3_ENDPOINT_URL", ""
)
# Optional boto3 addressing style ("path"/"virtual") for S3-compatible stores
# that require it; leave empty for the boto3 default.
PRIVATE_STORAGE_S3_ADDRESSING_STYLE = os.environ.get(
    "PRIVATE_STORAGE_S3_ADDRESSING_STYLE", ""
)
PRIVATE_STORAGE_S3_ACCESS_KEY = os.environ.get(
    "PRIVATE_STORAGE_S3_ACCESS_KEY", ""
)
PRIVATE_STORAGE_S3_SECRET_KEY = os.environ.get(
    "PRIVATE_STORAGE_S3_SECRET_KEY", ""
)
# Provider credentials are omitted on purpose when the instance uses an IAM
# role (EC2/ECS) so the SDK resolves them from the environment.
ATTACHMENT_MAX_SIZE_MB = env_int("ATTACHMENT_MAX_SIZE_MB", 10)
ATTACHMENT_ALLOWED_EXTENSIONS = [
    ext.strip().lower()
    for ext in os.environ.get(
        "ATTACHMENT_ALLOWED_EXTENSIONS", ".jpg,.jpeg,.png,.webp,.pdf,.docx"
    ).split(",")
    if ext.strip()
]
AUDIO_RETENTION_DAYS = env_int("AUDIO_RETENTION_DAYS", 7)
PAYMENT_PROVIDER = os.environ.get("PAYMENT_PROVIDER", "sandbox")
PAYMENT_WEBHOOK_SECRET = os.environ.get("PAYMENT_WEBHOOK_SECRET", "")
# A payment attempt stays open this long before the order auto-cancels.
PAYMENT_PENDING_TTL_HOURS = env_int("PAYMENT_PENDING_TTL_HOURS", 24)
# Sandbox outcomes (mock HMAC webhooks) are only honoured outside production;
# production.py forces this to False so mock money can never look real.
PAYMENTS_ACCEPT_MOCK = env_bool("PAYMENTS_ACCEPT_MOCK", True)
TRANSCRIPTION_PROVIDER = os.environ.get("TRANSCRIPTION_PROVIDER", "mock")
TRANSCRIPTION_MOCK_FAILURE = env_bool("TRANSCRIPTION_MOCK_FAILURE", False)
# Any OpenAI-compatible audio-transcription endpoint (hosted Whisper, Groq,
# a self-hosted faster-whisper server, …). Only read by the "openai" provider.
TRANSCRIPTION_API_URL = os.environ.get(
    "TRANSCRIPTION_API_URL", "https://api.openai.com/v1"
)
TRANSCRIPTION_API_KEY = os.environ.get("TRANSCRIPTION_API_KEY", "")
TRANSCRIPTION_MODEL = os.environ.get("TRANSCRIPTION_MODEL", "whisper-1")
TRANSCRIPTION_TIMEOUT_SECONDS = env_int("TRANSCRIPTION_TIMEOUT_SECONDS", 30)
TRANSCRIPTION_LANGUAGES = [
    lang.strip().lower()
    for lang in os.environ.get("TRANSCRIPTION_LANGUAGES", "en,fr").split(",")
    if lang.strip()
]
AUDIO_MAX_SIZE_MB = env_int("AUDIO_MAX_SIZE_MB", 10)
AUDIO_ALLOWED_EXTENSIONS = [
    ext.strip().lower()
    for ext in os.environ.get(
        "AUDIO_ALLOWED_EXTENSIONS", ".wav,.ogg,.webm,.mp3,.m4a"
    ).split(",")
    if ext.strip()
]

# ── Reports / exports ──
REPORT_ARTIFACT_TTL_HOURS = env_int("REPORT_ARTIFACT_TTL_HOURS", 24)
REPORT_SYNC_ROW_LIMIT = env_int("REPORT_SYNC_ROW_LIMIT", 50000)
REPORT_RETENTION_BACKLOG_ALERT = env_int("REPORT_RETENTION_BACKLOG_ALERT", 100)


# ── API documentation ──────────────────────────────────────────────────
SPECTACULAR_SETTINGS = {
    "TITLE": "STAR API",
    "DESCRIPTION": (
        "STAR — Secure Surgical Tracking, Assessment & Resources platform. "
        "Versioned REST API for surgical logbook, training assessment, "
        "reporting and the surgical equipment marketplace."
    ),
    "VERSION": "v1",
    "SERVE_INCLUDE_SCHEMA": False,
    "SCHEMA_PATH_PREFIX": r"/api/v1",
    "ENUM_NAME_OVERRIDES": {
        "UserRoleEnum": "apps.accounts.models.UserRole.choices",
        "ParticipantRoleEnum": "apps.logbook.models.ParticipantRole.choices",
    },
    "APPEND_COMPONENTS": {
        "securitySchemes": {
            "JWTAuth": {
                "type": "apiKey",
                "in": "header",
                "name": "Authorization",
                "description": "Obtain an access token at `/api/v1/auth/login/` then send `Bearer <access>`.",
            }
        }
    },
    "SECURITY": [{"JWTAuth": []}],
}


# ── Logging (operational logs only — never clinical content) ──────────
LOG_LEVEL = os.environ.get("DJANGO_LOG_LEVEL", "INFO")
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "verbose": {
            "format": "{asctime} {levelname} {name} {message}",
            "style": "{",
        },
    },
    "handlers": {
        "console": {"class": "logging.StreamHandler", "formatter": "verbose"},
    },
    "root": {"handlers": ["console"], "level": "WARNING"},
    "loggers": {
        "django": {"handlers": ["console"], "level": LOG_LEVEL, "propagate": False},
        "django.request": {
            "handlers": ["console"],
            "level": "WARNING",
            "propagate": False,
        },
        "star": {"handlers": ["console"], "level": LOG_LEVEL, "propagate": False},
    },
}


# ── Internationalization / time ────────────────────────────────────────
LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
