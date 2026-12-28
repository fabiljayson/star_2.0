# STAR API image — Django + gunicorn + WhiteNoise, non-root.
# Build context is this directory:  docker build -t star-api .

# ── Dependencies ───────────────────────────────────────────────────────
FROM python:3.14-slim AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY . .
RUN uv sync --frozen --no-dev

# ── Runtime ────────────────────────────────────────────────────────────
FROM python:3.14-slim

# WeasyPrint needs Pango/HarfBuzz; fonts-liberation keeps generated PDFs
# readable (DejaVu metrics, broad glyph coverage).
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        libpango-1.0-0 \
        libpangoft2-1.0-0 \
        libharfbuzz-subset0 \
        fonts-liberation \
    && rm -rf /var/lib/apt/lists/*

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/app/.venv/bin:$PATH" \
    DJANGO_SETTINGS_MODULE=config.settings.production

WORKDIR /app
COPY --from=builder /app /app
COPY docker/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh \
    && useradd --system --uid 10001 --home-dir /app star \
    && mkdir -p /app/private_media \
    && chown -R star:star /app
USER star

# collectstatic runs at build time so the image serves admin/docs assets
# without a writable filesystem. A throwaway key is fine: static files do
# not depend on it.
RUN DJANGO_SECRET_KEY=build-only-not-a-secret \
    DJANGO_ALLOWED_HOSTS=localhost \
    python manage.py collectstatic --noinput

EXPOSE 8002

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import urllib.request,sys;sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8002/api/v1/health/',timeout=4).status==200 else 1)"

ENTRYPOINT ["/entrypoint.sh"]
