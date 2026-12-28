"""Container health probe.

The probe connects to 127.0.0.1 but sends the first DJANGO_ALLOWED_HOSTS
entry as the Host header; production only allows the public API hostname,
so a bare 127.0.0.1 request would get a DisallowedHost 400 and the container
would be marked unhealthy. X-Forwarded-Proto keeps SSL redirect out of the way
even if the health path is ever removed from SECURE_REDIRECT_EXEMPT.
"""

import os
import sys
import urllib.request

hosts = [h.strip() for h in os.environ.get("DJANGO_ALLOWED_HOSTS", "").split(",") if h.strip()]
host = next((h.lstrip(".") for h in hosts if h != "*"), "localhost")

request = urllib.request.Request(
    "http://127.0.0.1:8002/api/v1/health/",
    headers={"Host": host, "X-Forwarded-Proto": "https"},
)
try:
    with urllib.request.urlopen(request, timeout=4) as response:
        sys.exit(0 if response.status == 200 else 1)
except Exception:
    sys.exit(1)
