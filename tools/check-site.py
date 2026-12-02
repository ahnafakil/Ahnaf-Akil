#!/usr/bin/env python3
"""Crawl the local preview server and sanity-check every page. Usage: tools/check-site.py [base_url]"""
import re, sys, urllib.request, urllib.error, xml.dom.minidom
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8099").rstrip("/")
ORIGIN = "https://ahnafakil.com"
seen, queue, problems = {}, ["/", "/404.html", "/sitemap.xml", "/robots.txt", "/feed.xml", "/favicon.ico"], []

class P(HTMLParser):
    def __init__(s): super().__init__(); s.links=[]; s.h1=0; s.meta={}; s.canon=None; s.imgs=[]
    def handle_starttag(s, t, a):
        a = dict(a)
        if t == "a" and "href" in a: s.links.append(a["href"])
        if t in ("link",) and a.get("href") and a.get("rel") != "canonical": s.links.append(a["href"]) if not a["href"].startswith("http") else None
        if t == "link" and a.get("rel") == "canonical": s.canon = a["href"]
        if t == "script" and a.get("src") and not a["src"].startswith("http"): s.links.append(a["src"])
        if t == "img": s.imgs.append(a); s.links.append(a.get("src",""))
        if t == "source" and a.get("srcset"): s.links += [x.split()[0] for x in a["srcset"].split(",")]
        if t == "h1": s.h1 += 1
        if t == "meta":
            k = a.get("property") or a.get("name")
            if k: s.meta[k] = a.get("content")

def get(path):
    try:
        r = urllib.request.urlopen(BASE + path); return r.status, r.read()
    except urllib.error.HTTPError as e: return e.code, b""

pages = []
while queue:
    path = queue.pop(0)
    if path in seen: continue
    code, body = get(path); seen[path] = code
    if code != 200 and path != "/404.html": problems.append(f"{code} {path}")
    if path.endswith("/") or path.endswith(".html"):
        txt = body.decode("utf8", "ignore"); p = P(); p.feed(txt); pages.append((path, txt, p))
        for l in p.links:
            if not l or l.startswith(("mailto:", "http", "#", "tel:")): continue
            u = urlparse(urljoin(path, l)).path
            queue.append(u)
for path, txt, p in pages:
    errs = []
    if p.h1 != 1: errs.append(f"h1 count={p.h1}")
    if not p.canon or not p.canon.startswith(ORIGIN): errs.append(f"canonical={p.canon}")
    for k in ("og:title","og:description","og:url","og:image","og:type","twitter:card","twitter:title","twitter:description","twitter:image","description"):
        if not p.meta.get(k): errs.append("missing "+k)
    if 'href="#"' in txt: errs.append('href="#"')
    if re.search(r"blogs?\.ahnafakil\.com", txt): errs.append("blog subdomain")
    if re.search(r"formspree|YOUR_FORM_ID", txt, re.I): errs.append("formspree")
    if re.search(r"opacity\s*:\s*0\b", txt): errs.append("opacity:0 inline")
    for im in p.imgs:
        if "alt" not in im: errs.append("img missing alt")
    print(("FAIL " if errs else "ok   ") + path, errs or "")
    problems += [f"{path}: {e}" for e in errs]
css = get("/assets/css/main.css")[1].decode()
if re.search(r"opacity\s*:\s*0\b", css): problems.append("css opacity:0")
for path in ("/sitemap.xml", "/feed.xml"): xml.dom.minidom.parseString(get(path)[1])
print(f"\n{len(seen)} URLs checked; statuses:", {c: list(seen.values()).count(c) for c in set(seen.values())})
print("PROBLEMS:" if problems else "ALL GOOD", *problems, sep="\n")
sys.exit(1 if problems else 0)
