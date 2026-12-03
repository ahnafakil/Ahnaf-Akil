#!/usr/bin/env bash
# Regenerates favicons + OG image + CMS logo from the monogram SVGs.
# Needs google-chrome and Python Pillow. Run from the repo root.
# The seal is outlined in tools/favicon.svg, src/_includes/logo-mark.njk and tools/og.html.
# 16/32px favicon.ico frames are baked from the heavier coarse cut in tools/favicon-coarse.svg.
set -euo pipefail
CH="google-chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars --allow-file-access-from-files"
ROOT="$(pwd)"
$CH --default-background-color=00000000 --window-size=512,512 --screenshot=/tmp/icon512.png "file://$ROOT/tools/icon-page.html" >/dev/null 2>&1
# Coarse (thicker) seal on charcoal, for small ICO frames
cat > /tmp/icon-coarse.html <<HTML
<!doctype html><html><body style="margin:0;background:transparent"><img src="file://$ROOT/tools/favicon-coarse.svg" width="512" height="512" style="display:block"></body></html>
HTML
$CH --default-background-color=00000000 --window-size=512,512 --screenshot=/tmp/icon512-coarse.png "file:///tmp/icon-coarse.html" >/dev/null 2>&1
# CMS logo: vanilla ground, charcoal seal (no rounded app-icon plate)
cat > /tmp/logo-cms.html <<HTML
<!doctype html><html><body style="margin:0;background:#F5F1E8">
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
  <rect width="256" height="256" fill="#F5F1E8"/>
  <g fill="#3F3F44" transform="translate(28 28) scale(2.00)">
    <path fill-rule="evenodd" d="$(python3 -c "import re;from pathlib import Path;print(re.search(r'd=\"([^\"]+)\"', Path('src/assets/img/logo-mark.svg').read_text()).group(1))")"/>
  </g>
</svg>
</body></html>
HTML
$CH --window-size=256,256 --screenshot=/tmp/logo-cms.png "file:///tmp/logo-cms.html" >/dev/null 2>&1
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
coarse = Image.open("/tmp/icon512-coarse.png").convert("RGBA")
# Composite coarse onto charcoal so 16/32/48 ico frames are opaque and thick
plate = Image.new("RGBA", (512,512), "#3F3F44FF")
plate.alpha_composite(coarse)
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
    plate.resize((16,16), Image.LANCZOS),
    plate.resize((32,32), Image.LANCZOS),
    plate.resize((48,48), Image.LANCZOS),
])
cms = Image.open("/tmp/logo-cms.png").convert("RGB").resize((256,256), Image.LANCZOS)
cms.save("src/assets/img/logo-cms.png", optimize=True)
og = Image.open("/tmp/og.png").convert("RGB").resize((1200,630), Image.LANCZOS)
og.save("src/assets/img/og-default.jpg", "JPEG", quality=84, optimize=True, progressive=True)
print("icons + OG + CMS logo written")
PY
