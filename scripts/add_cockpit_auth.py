#!/usr/bin/env python3
"""Insert the cockpit Basic Auth location into nginx (idempotent)."""
import os
from pathlib import Path

TARGET = Path(os.environ.get("NGINX_SNIPPET", "/etc/nginx/snippets/ai-ops/locations.conf"))
WEB_ROOT = os.environ.get("WEB_ROOT", "/var/www/ai-ops")
NEEDLE = "    location ^~ /web/shengling/ {"
BLOCK = """    # 站点驾驶舱：流量数据需要登录（独立凭据，不动 token 看板）
    location ^~ /web/cockpit/ {
        alias __WEB_ROOT__/cockpit/;
        index index.html;
        try_files $uri $uri/ =404;
        auth_basic "Cockpit";
        auth_basic_user_file /etc/nginx/.htpasswd-cockpit;
        add_header Cache-Control "no-store" always;
        add_header X-Robots-Tag "noindex, nofollow" always;
        include snippets/aihot-sec-headers.conf;
    }

"""

text = TARGET.read_text(encoding="utf-8")
if "/web/cockpit/" in text:
    print("already present")
elif NEEDLE not in text:
    raise SystemExit("insertion point not found")
else:
    TARGET.write_text(
        text.replace(NEEDLE, BLOCK.replace("__WEB_ROOT__", WEB_ROOT) + NEEDLE, 1),
        encoding="utf-8",
    )
    print("inserted")
