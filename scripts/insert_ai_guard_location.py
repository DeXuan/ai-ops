#!/usr/bin/env python3
"""Insert the guarded AI location into an nginx snippet (idempotent)."""
import sys
from pathlib import Path

TARGET = Path(sys.argv[1])
NEEDLE = "    location /web/ {"
BLOCK = """    # Guarded AI endpoint (shared/ai_guard.py on 127.0.0.1:9021)
    location /web-ai/v1/ {
        proxy_pass http://127.0.0.1:9021/v1/;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_http_version 1.1;
        proxy_read_timeout 90s;
        client_max_body_size 32k;
        add_header Cache-Control "no-store" always;
    }

"""
text = TARGET.read_text(encoding="utf-8")
if "/web-ai/v1/" in text:
    print("already present")
elif NEEDLE not in text:
    raise SystemExit("insertion point not found")
else:
    TARGET.write_text(text.replace(NEEDLE, BLOCK + NEEDLE, 1), encoding="utf-8")
    print("inserted")
