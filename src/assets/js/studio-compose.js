// Studio composer: three modes (Thought, Blog post, Photo). Posts go to /api/studio/publish,
// which commits the new files to GitHub in one commit; Cloudflare Pages then rebuilds the site.
const MODES = [
  ["thought", "Thought", "A short post, like a tweet or a quote"],
  ["post", "Blog post", "A longer piece with a title"],
  ["photo", "Photo", "One or more pictures with a caption"],
];
const MAX_TOTAL = 4_000_000; // bytes of photos per post (matches the server)
const MAX_PHOTOS = 12;

const S = {
  mode: "thought",
  thought: { text: "", quote: false, attribution: "" },
  post: { title: "", description: "", tags: "", body: "", draft: false },
  photo: { caption: "", items: [] },
  status: null, // { kind: "ok"|"error", html }
  busy: false,
  configured: null, // null = checking
};

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const kb = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + " MB" : Math.round(n / 1e3) + " KB");
const photoBytes = () => S.photo.items.reduce((a, i) => a + i.bytes, 0);

let root, ctx;

export function mountComposer(el, c) {
  root = el; ctx = c;
  draw();
  if (S.configured === null) {
    ctx.api("compose").then((r) => { S.configured = r.configured; draw(); }).catch(() => { S.configured = true; draw(); });
  }
  root.onclick = onClick;
  root.oninput = onInput;
  root.onchange = onChange;
  root.onsubmit = onSubmit;
  root.ondragover = (e) => { if (e.target.closest(".drop")) { e.preventDefault(); root.querySelector(".drop").classList.add("over"); } };
  root.ondragleave = () => root.querySelector(".drop")?.classList.remove("over");
  root.ondrop = (e) => { const d = e.target.closest(".drop"); if (d) { e.preventDefault(); d.classList.remove("over"); addFiles(e.dataTransfer.files); } };
}

// ---------- drawing ----------
function draw() {
  const m = S.mode;
  root.innerHTML = `<div class="composer">
    <div class="mode-tabs" role="tablist" aria-label="What are you posting?">
      ${MODES.map(([k, label, sub]) => `<button type="button" role="tab" id="tab-${k}" aria-selected="${m === k}" aria-controls="cpanel" data-c="mode" data-mode="${k}"><span>${label}</span><small>${esc(sub)}</small></button>`).join("")}
    </div>
    ${S.configured === false ? setup() : ""}
    <div class="compose-grid">
      <div class="compose-main" id="cpanel" role="tabpanel" aria-labelledby="tab-${m}"><form class="panel compose-form" id="cform" novalidate>
        ${m === "thought" ? thoughtForm() : m === "post" ? postForm() : photoForm()}
        <div class="compose-actions">
          <button class="btn" type="submit" ${S.busy || S.configured === false ? "disabled" : ""}>${S.busy ? (S.progress || "Posting…") : submitLabel()}</button>
          <span class="hint" id="count" aria-live="off">${counter()}</span>
        </div>
        <div id="status">${statusHtml()}</div>
      </form></div>
      <aside class="panel compose-aside" aria-label="Preview and tips">${aside()}</aside>
    </div>
  </div>`;
}
const submitLabel = () => (S.mode === "thought" ? "Post thought" : S.mode === "post" ? (S.post.draft ? "Save draft" : "Publish post") : `Post ${S.photo.items.length > 1 ? "photos" : "photo"}`);
const statusHtml = () => (S.status ? `<div class="banner ${S.status.kind === "ok" ? "good" : "bad"}" role="${S.status.kind === "ok" ? "status" : "alert"}">${S.status.html}</div>` : "");

function setup() {
  return `<div class="panel setup"><div class="panel-head"><h2>Connect GitHub to publish from here</h2></div>
  <p class="hint">The Studio saves new posts by committing them to your site’s GitHub repo, then Cloudflare Pages rebuilds the site. It needs a GitHub token that only the server can see.</p>
  <ol><li>GitHub → Settings → Developer settings → Fine-grained tokens → <b>Generate new token</b>. Give it access to <em>only this repo</em> with <b>Contents: Read and write</b>.</li>
  <li>Cloudflare → Workers &amp; Pages → your project → Settings → Variables and Secrets: add the secret <code>GITHUB_TOKEN</code> (the token). <code>GITHUB_REPO</code> and <code>GITHUB_BRANCH</code> are already in <code>wrangler.toml</code>.</li>
  <li>Redeploy the latest deployment.</li></ol></div>`;
}

function thoughtForm() {
  const t = S.thought;
  return `<div class="field"><label for="f-text">What’s on your mind?</label>
      <textarea id="f-text" data-f="thought.text" rows="5" maxlength="1000" placeholder="A sentence, a quote, a note to self…">${esc(t.text)}</textarea>
      <p class="hint">Short and sweet. Markdown works: *italic*, **bold**, [links](https://example.com).</p></div>
    <div class="field check"><label><input type="checkbox" data-f="thought.quote" ${t.quote ? "checked" : ""}> Style as a quote</label></div>
    ${t.quote ? `<div class="field"><label for="f-attr">Who said it? <span class="opt">(optional)</span></label><input id="f-attr" type="text" data-f="thought.attribution" maxlength="160" value="${esc(t.attribution)}" placeholder="e.g. Maya Angelou"></div>` : ""}`;
}
function postForm() {
  const p = S.post;
  return `<div class="field"><label for="f-title">Title</label><input id="f-title" type="text" data-f="post.title" maxlength="160" value="${esc(p.title)}"></div>
    <div class="field"><label for="f-desc">Summary <span class="opt">(optional)</span></label><input id="f-desc" type="text" data-f="post.description" maxlength="300" value="${esc(p.description)}"><p class="hint">One line shown in lists and when the post is shared.</p></div>
    <div class="field"><label for="f-tags">Tags <span class="opt">(optional, comma-separated)</span></label><input id="f-tags" type="text" data-f="post.tags" value="${esc(p.tags)}" placeholder="travel, family"></div>
    <div class="field"><label for="f-body">Post</label><textarea id="f-body" data-f="post.body" rows="14" placeholder="Write in Markdown. Blank line between paragraphs.">${esc(p.body)}</textarea></div>
    <div id="nudge" class="nudge" hidden>No title and not much text? That sounds like a Thought. <button type="button" class="link-btn" data-c="to-thought">Move it to Thoughts</button></div>
    <div class="field check"><label><input type="checkbox" data-f="post.draft" ${p.draft ? "checked" : ""}> Save as a draft (not shown on the site)</label></div>
    <p class="hint">Need cover images or the full editor? <a href="/admin/#/collections/posts/new" target="_blank" rel="noopener">Open the CMS ↗</a></p>`;
}
function photoForm() {
  const items = S.photo.items;
  return `<div class="field"><span class="lbl" id="drop-l">Photos</span>
      <label class="drop" for="f-files"><strong>Choose photos</strong> or drop them here<small>JPEG, PNG or WebP · up to ${MAX_PHOTOS} at a time</small></label>
      <input class="sr-file" id="f-files" type="file" accept="image/jpeg,image/png,image/webp,image/*" multiple>
      <p class="hint">Photos are resized to at most 2000 px and stripped of location data before they’re uploaded.</p></div>
    ${items.length ? `<ul class="thumbs" aria-label="Photos to post">${items.map((it, i) => `<li><img src="${it.url}" alt="" width="120" height="120"><div><label for="alt-${i}" class="sr">Describe photo ${i + 1}</label><input id="alt-${i}" type="text" data-alt="${i}" value="${esc(it.alt)}" placeholder="Describe it (optional)" maxlength="300"><span class="hint">${kb(it.bytes)}</span> <button type="button" class="link-btn" data-c="rm" data-i="${i}" aria-label="Remove photo ${i + 1}">Remove</button></div></li>`).join("")}</ul>` : ""}
    <div class="field"><label for="f-cap">Caption <span class="opt">(optional)</span></label><textarea id="f-cap" data-f="photo.caption" rows="3" maxlength="1000" placeholder="Where was this? What’s the story?">${esc(S.photo.caption)}</textarea></div>`;
}
function counter() {
  if (S.mode === "thought") return `${S.thought.text.length} / 1000`;
  if (S.mode === "photo") return `${S.photo.items.length} photo${S.photo.items.length === 1 ? "" : "s"} · ${kb(photoBytes())} of ${kb(MAX_TOTAL)}`;
  return `${S.post.body.trim() ? S.post.body.trim().split(/\s+/).length : 0} words`;
}

function aside() {
  if (S.mode === "thought") {
    const t = S.thought;
    return `<h2>Preview</h2><p class="hint">How it will look on /thoughts/.</p>
      <div class="tpreview${t.quote ? " q" : ""}"><div class="av" aria-hidden="true">AA</div><div><p class="th"><b>Ahnaf Akil</b> <span>now</span></p>
      <p class="tx" id="pv-text">${previewText()}</p><p class="at" id="pv-attr" ${t.quote && t.attribution ? "" : "hidden"}>— ${esc(t.attribution)}</p></div></div>`;
  }
  if (S.mode === "post") return `<h2>Blog post</h2><p class="hint">Goes to /blog/ and the RSS feed. It’s live a minute or two after you publish (Cloudflare Pages rebuilds the site). Drafts stay hidden and show up in Posts here.</p><p class="hint">For a one-liner or a quote, switch to <b>Thought</b>. That’s the default for short notes.</p>`;
  return `<h2>Photos</h2><p class="hint">Goes to /photos/, newest first, in a gallery with a viewer. All pictures in one post share the caption and are saved in a single update.</p>`;
}
const previewText = () => (S.thought.text.trim() ? esc(S.thought.text.trim()) : '<span class="ph">Your thought appears here…</span>');

// ---------- events ----------
function setPath(path, value) {
  const [a, b] = path.split(".");
  S[a][b] = value;
}
function onInput(e) {
  const f = e.target.dataset.f;
  if (e.target.dataset.alt !== undefined) { S.photo.items[+e.target.dataset.alt].alt = e.target.value; return; }
  if (!f || e.target.type === "checkbox") return;
  setPath(f, e.target.value);
  S.status = null; root.querySelector("#status").innerHTML = "";
  const c = root.querySelector("#count"); if (c) c.textContent = counter();
  if (f === "thought.text") { const p = root.querySelector("#pv-text"); if (p) p.innerHTML = previewText(); }
  if (f === "thought.attribution") { const p = root.querySelector("#pv-attr"); if (p) { p.textContent = "— " + S.thought.attribution; p.hidden = !S.thought.attribution; } }
  if (f.startsWith("post.")) nudge();
}
function nudge() {
  const n = root.querySelector("#nudge"); if (!n) return;
  const b = S.post.body.trim();
  n.hidden = !(b && !S.post.title.trim() && b.length <= 500);
}
function onChange(e) {
  const f = e.target.dataset.f;
  if (f && e.target.type === "checkbox") { setPath(f, e.target.checked); S.status = null; draw(); root.querySelector(`[data-f="${f}"]`)?.focus(); }
  if (e.target.id === "f-files") { addFiles(e.target.files); e.target.value = ""; }
}
function onClick(e) {
  const el = e.target.closest("[data-c]");
  if (!el) return;
  const c = el.dataset.c;
  if (c === "mode") { S.mode = el.dataset.mode; S.status = null; draw(); root.querySelector(`#tab-${S.mode}`).focus(); }
  if (c === "rm") { const [it] = S.photo.items.splice(+el.dataset.i, 1); URL.revokeObjectURL(it.url); S.status = null; draw(); }
  if (c === "to-thought") { S.thought.text = S.post.body.trim(); S.post.body = ""; S.mode = "thought"; S.status = null; draw(); root.querySelector("#f-text").focus(); }
}

async function addFiles(fileList) {
  const files = [...fileList].filter((f) => f.type.startsWith("image/"));
  if (!files.length) return;
  S.status = null;
  const room = MAX_PHOTOS - S.photo.items.length;
  if (files.length > room) S.status = { kind: "error", html: `Up to ${MAX_PHOTOS} photos per post. Added the first ${Math.max(room, 0)}.` };
  for (const f of files.slice(0, Math.max(room, 0))) {
    try { S.photo.items.push(await shrink(f)); }
    catch { S.status = { kind: "error", html: `Couldn’t read <b>${esc(f.name)}</b>. Try a JPEG, PNG or WebP.` }; }
  }
  draw();
}

// Resize in the browser: <= 2000 px on the long edge, JPEG, EXIF (GPS etc.) dropped by re-encoding.
async function shrink(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  let blob;
  for (const [max, q] of [[2000, 0.85], [1600, 0.78], [1280, 0.7]]) {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.drawImage(bmp, 0, 0, w, h);
    blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", q));
    if (blob && blob.size <= 1_000_000) break;
  }
  bmp.close?.();
  if (!blob) throw new Error("encode failed");
  const data = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1]); fr.onerror = rej; fr.readAsDataURL(blob); });
  return { name: file.name, data, bytes: blob.size, url: URL.createObjectURL(blob), alt: "" };
}

async function onSubmit(e) {
  e.preventDefault();
  if (S.busy) return;
  const m = S.mode;
  const fail = (msg, focus) => { S.status = { kind: "error", html: msg }; draw(); if (focus) root.querySelector(focus)?.focus(); };
  let body;
  if (m === "thought") {
    if (!S.thought.text.trim()) return fail("Write something first.", "#f-text");
    body = { mode: m, ...S.thought };
  } else if (m === "post") {
    if (!S.post.title.trim()) return fail("A blog post needs a title. For a short note, use the <b>Thought</b> tab.", "#f-title");
    if (!S.post.body.trim()) return fail("Write the post first.", "#f-body");
    body = { mode: m, ...S.post };
  } else {
    if (!S.photo.items.length) return fail("Add at least one photo.");
    if (photoBytes() > MAX_TOTAL) return fail("These photos are too big to send at once. Remove a few and post them in two batches.");
    body = { mode: m, caption: S.photo.caption, images: [] };
  }
  S.busy = true; S.status = null; draw();
  try {
    if (m === "photo") {
      // One request per photo (keeps each server request small), then one commit for the whole post.
      for (const [i, it] of S.photo.items.entries()) {
        S.progress = `Uploading photo ${i + 1} of ${S.photo.items.length}…`; draw();
        it.blob = it.blob || await ctx.api("publish/image", { method: "POST", body: it.data });
        body.images.push({ sha: it.blob.sha, ext: it.blob.ext, size: it.blob.size, alt: it.alt });
      }
      S.progress = null;
    }
    const r = await ctx.api("publish", { method: "POST", body: JSON.stringify(body) });
    S.busy = false;
    const where = { thought: "Thoughts", post: "the blog", photo: "Photos" }[m];
    const live = r.draft
      ? "Saved as a draft. It’s hidden from the site, and shows up under Posts once the site rebuilds (about a minute)."
      : `It will be on <a href="${esc(r.url)}" target="_blank" rel="noopener">${where} ↗</a> in a minute or two, once Cloudflare Pages rebuilds the site.`;
    S.status = r.demo
      ? { kind: "ok", html: "<strong>Preview only.</strong> Nothing was published, because this is sample-data mode. Once you sign in on the live site, this posts for real." }
      : { kind: "ok", html: `<strong>Saved.</strong> ${live}${r.commitUrl ? ` <a href="${esc(r.commitUrl)}" target="_blank" rel="noopener">See the change ↗</a>` : ""}` };
    if (m === "thought") S.thought = { text: "", quote: false, attribution: "" };
    if (m === "post") S.post = { title: "", description: "", tags: "", body: "", draft: false };
    if (m === "photo") { S.photo.items.forEach((i) => URL.revokeObjectURL(i.url)); S.photo = { caption: "", items: [] }; }
    draw();
  } catch (err) {
    S.busy = false; S.progress = null;
    S.status = { kind: "error", html: `Couldn’t post that. ${esc(err.message)}` };
    draw();
  }
}
