#!/usr/bin/env bash
# Regenerates favicons + OG image. Needs google-chrome and Python Pillow. Run from repo root.
set -euo pipefail
CH="google-chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars --allow-file-access-from-files"
ROOT="$(pwd)"
$CH --default-background-color=00000000 --window-size=512,512 --screenshot=/tmp/icon512.png "file://$ROOT/tools/icon-page.html" >/dev/null 2>&1
$CH --window-size=1200,630 --virtual-time-budget=4000 --screenshot=/tmp/og.png "file://$ROOT/tools/og.html" >/dev/null 2>&1
python3 - <<'PY'
from PIL import Image
o="src/static/"
big=Image.open('/tmp/icon512.png').convert('RGBA')
big.save(o+'icon-512.png',optimize=True)
big.resize((192,192),Image.LANCZOS).save(o+'icon-192.png',optimize=True)
# apple touch icon: opaque, full-bleed
bg=Image.new('RGB',(512,512),'#3F3F44'); bg.paste(big,(0,0),big)
bg.resize((180,180),Image.LANCZOS).save(o+'apple-touch-icon.png',optimize=True)
big.save(o+'favicon.ico',sizes=[(16,16),(32,32),(48,48)])
og=Image.open('/tmp/og.png').convert('RGB').resize((1200,630),Image.LANCZOS)
og.save('src/assets/img/og-default.jpg','JPEG',quality=84,optimize=True,progressive=True)
PY
