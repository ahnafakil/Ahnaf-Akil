#!/usr/bin/env bash
# Regenerates favicons + OG image + CMS logo from the monogram SVGs.
# Needs google-chrome and Python Pillow. Run from the repo root.
# The letterforms themselves are outlined in tools/favicon.svg, src/_includes/logo-mark.njk
# and tools/og.html (Playfair Display Italic 700, plus a heavier 850 cut for 16px).
set -euo pipefail
CH="google-chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars --allow-file-access-from-files"
ROOT="$(pwd)"
$CH --default-background-color=00000000 --window-size=512,512 --screenshot=/tmp/icon512.png "file://$ROOT/tools/icon-page.html" >/dev/null 2>&1
$CH --window-size=1200,630 --virtual-time-budget=4000 --screenshot=/tmp/og.png "file://$ROOT/tools/og.html" >/dev/null 2>&1
python3 - <<'PY'
from PIL import Image
import io, struct
from pathlib import Path
o = Path("src/static/")
big = Image.open("/tmp/icon512.png").convert("RGBA")
big.save(o/"icon-512.png", optimize=True)
big.resize((192,192), Image.LANCZOS).save(o/"icon-192.png", optimize=True)
bg = Image.new("RGB", (512,512), "#3F3F44")
bg.paste(big, (0,0), big)
bg.resize((180,180), Image.LANCZOS).save(o/"apple-touch-icon.png", optimize=True)
# 16px in this one-shot path is a downsample of the fine mark (softer than the baked 850 cut
# already in src/static/favicon.ico). Re-export 16px from the coarse layer in tools/favicon.svg if you regenerate.
def png_bytes(im):
    buf = io.BytesIO(); im.save(buf, format="PNG", optimize=True); return buf.getvalue()
def write_ico(path, images):
    images = list(images); n = len(images); chunks = [png_bytes(im) for im in images]
    offset = 6 + 16 * n; buf = io.BytesIO(); buf.write(struct.pack("<HHH", 0, 1, n))
    for im, data in zip(images, chunks):
        w,h = im.size
        buf.write(struct.pack("<BBBBHHII", w if w<256 else 0, h if h<256 else 0, 0, 0, 1, 32, len(data), offset))
        offset += len(data)
    for data in chunks: buf.write(data)
    path.write_bytes(buf.getvalue())
write_ico(o/"favicon.ico", [
    big.resize((16,16), Image.LANCZOS),
    big.resize((32,32), Image.LANCZOS),
    big.resize((48,48), Image.LANCZOS),
])
og = Image.open("/tmp/og.png").convert("RGB").resize((1200,630), Image.LANCZOS)
og.save("src/assets/img/og-default.jpg", "JPEG", quality=84, optimize=True, progressive=True)
print("icons + OG written")
PY
