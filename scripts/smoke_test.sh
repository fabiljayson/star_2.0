#!/usr/bin/env bash
# STAR production smoke test — no secrets required.
# Usage: DOMAIN=example.com API=https://api.example.com ./scripts/smoke_test.sh
#        (API defaults to https://api.$DOMAIN)
set -u

DOMAIN="${DOMAIN:?Set DOMAIN, e.g. DOMAIN=example.com}"
API="${API:-https://api.${DOMAIN}}"
WEB="${WEB:-https://${DOMAIN}}"
ORIGIN="${WEB}"
FAILURES=0

check() { # name expected actual
    if [ "$2" = "$3" ]; then
        echo "PASS  $1"
    else
        echo "FAIL  $1 (expected '$2', got '$3')"
        FAILURES=$((FAILURES + 1))
    fi
}

hdr() { curl -sS -o /dev/null -D - --max-time 20 "$@" 2>/dev/null; }

# ── API health ──
body=$(curl -sS --max-time 20 "${API}/api/v1/health/" || true)
echo "$body" | grep -q '"database":"ok"' \
    && echo "PASS  api health database ok" \
    || { echo "FAIL  api health: $body"; FAILURES=$((FAILURES + 1)); }

# ── Web root + SPA deep link ──
check "web root 200" 200 "$(hdr "${WEB}/" | head -1 | awk '{print $2}')"
check "deep link /logbook 200" 200 "$(hdr "${WEB}/logbook" | head -1 | awk '{print $2}')"

# ── CORS preflight from the web origin ──
preflight=$(curl -sS -o /dev/null -D - --max-time 20 -X OPTIONS \
    "${API}/api/v1/auth/login/" \
    -H "Origin: ${ORIGIN}" \
    -H "Access-Control-Request-Method: POST" \
    -H "Access-Control-Request-Headers: content-type" || true)
echo "$preflight" | grep -qi "access-control-allow-origin: ${ORIGIN}" \
    && echo "PASS  CORS preflight allows ${ORIGIN}" \
    || { echo "FAIL  CORS preflight"; echo "$preflight" | head -10; FAILURES=$((FAILURES + 1)); }

# ── Security headers on both hosts ──
for base in "$WEB" "$API"; do
    headers=$(hdr "${base}/" | tr -d '\r')
    echo "$headers" | grep -qi '^strict-transport-security:' \
        && echo "PASS  HSTS on ${base}" \
        || { echo "FAIL  HSTS missing on ${base}"; FAILURES=$((FAILURES + 1)); }
    if [ "$base" = "$WEB" ]; then
        echo "$headers" | grep -qi '^content-security-policy:' \
            && echo "PASS  CSP on ${base}" \
            || { echo "FAIL  CSP missing on ${base}"; FAILURES=$((FAILURES + 1)); }
    fi
done

echo "─────────────────────────────"
if [ "$FAILURES" -eq 0 ]; then
    echo "ALL CHECKS PASSED"
else
    echo "$FAILURES CHECK(S) FAILED"
    exit 1
fi
