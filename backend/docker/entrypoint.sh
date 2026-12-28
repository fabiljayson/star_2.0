#!/bin/sh
# Container entrypoint: apply schema + legal drafts, then serve.
# Never seeds demo/showcase data — those are local-development only.
set -eu

# RUN_MIGRATIONS_ON_BOOT=false disables this for multi-instance deploys —
# concurrent first-boot migrations race. Run `manage.py migrate` once as a
# separate job/container, then start replicas with the flag off.
if [ "${RUN_MIGRATIONS_ON_BOOT:-true}" = "true" ]; then
    # MIGRATION_DATABASE_URL (optional) points at Neon's *direct* endpoint for
    # migrations while DATABASE_URL uses the pooled endpoint for the app.
    if [ -n "${MIGRATION_DATABASE_URL:-}" ]; then
        DATABASE_URL="$MIGRATION_DATABASE_URL" python manage.py migrate --noinput
    else
        python manage.py migrate --noinput
    fi
fi

if [ "${SEED_LEGAL_ON_BOOT:-true}" = "true" ]; then
    python manage.py seed_legal
fi

exec gunicorn config.wsgi:application \
    --bind 0.0.0.0:8002 \
    --workers "${GUNICORN_WORKERS:-3}" \
    --timeout "${GUNICORN_TIMEOUT:-60}"
