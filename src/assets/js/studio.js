// Studio — private dashboard. Vanilla JS, no framework.
// Data comes from /api/studio/* (Cloudflare Pages Functions). Sign-in is Cloudflare Access: it guards
// /studio and /api/studio at the edge, and the API re-checks the Access token on every call.
// With ?demo=1 it uses sample data from studio-mock.js and shows a "Preview data" banner.
import { mock } from "/assets/js/studio-mock.js";
import { mountComposer } from "/assets/js/studio-compose.js";

const app = document.getElementById("app");
const params = new URLSearchParams(location.search);
const DEMO = params.has("demo");
const IS_LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
const TZ = "America/Detroit";

const state = { user: null, view: "overview", tab: "all", open: new Set(), data: {}, errors: {}, loading: new Set() };
const VIEWS = [
  ["overview", "Overview"], ["compose", "Compose"], ["posts", "Posts"], ["messages", "Messages"], ["stats", "Stats"], ["health", "Health"],
];

// ---------- helpers ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtDate = (v) => new Date(v).toLocaleDateString("en-US", { timeZone: TZ, month: "short", day: "numeric", year: "numeric" });
const fmtShort = (v) => new Date(v).toLocaleDateString("en-US", { timeZone: TZ, month: "short", day: "numeric" });
const fmtDateTime = (v) => new Date(v).toLocaleString("en-US", { timeZone: TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const num = (n) => Number(n || 0).toLocaleString("en-US");
function ago(v) {
  const s = Math.max(0, (Date.now() - new Date(v).getTime()) / 1000);
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} hr ago`;
  { const d = Math.round(s / 86400); return d === 1 ? "yesterday" : `${d} days ago`; }
}
const LOGO = `<svg class="logo-mark" viewBox="0 0 100 100" width="36" height="36" aria-hidden="true" focusable="false"> <path fill="currentColor" d="M30.465222322054704 73.91015351069424Q26.98693405943198 78.80219747107293 26.85226294048037 81.77557004952665Q26.717591821528757 84.74894262798037 29.286998980978264 86.12903225806451Q31.856406140427772 87.50912188814867 36.25473132889201 87.75596072931276L35.76103995003507 90.0Q31.00374243951613 89.77559607293128 27.570365094670407 89.7194950911641Q24.136987749824687 89.66339410939692 21.085099820301547 89.66339410939692Q18.549324487201968 89.66339410939692 16.843846423562418 89.7194950911641Q15.138368359922866 89.77559607293128 13.343136943373077 90.0L13.83682832223002 87.75596072931276Q15.811566444600285 87.21739952226508 17.595573555838016 85.98318477165148Q19.379580667075743 84.74897002103786 21.533852888323988 82.29176482512273Q23.688125109572233 79.83455962920758 26.538030329593273 75.84019985974754L73.3487525201613 10.0Q74.74001851770687 10.134636877629731 76.27713884992988 10.134636877629731Q77.81425918215288 10.134636877629731 79.07088830206872 10.0L83.5589668434432 80.5750350631136Q83.89557273404628 84.61430575035064 85.63470316882889 86.12903225806451Q87.3738336036115 87.6437587657784 89.05686305662692 87.75596072931276L88.60805520248948 90.0Q85.75814998246844 89.77559607293128 81.11304073895512 89.7194950911641Q76.4679314954418 89.66339410939692 72.33893484835204 89.66339410939692Q67.289887578892 89.66339410939692 62.756966602384296 89.7194950911641Q58.224045625876585 89.77559607293128 55.50877728348527 90.0L55.95758513762272 87.75596072931276Q61.34327938727209 87.53155680224404 63.62097787736676 85.79242636746143Q65.89867636746143 84.05329593267882 65.60695400157783 78.33099579242636L62.84677474140954 26.67305838008415L66.72883667163394 22.678821879382895ZM40.92238505873072 57.68583450210379H73.68535841076438L72.78774270248948 59.92987377279103H38.90274971511221Z"/> <g class="logo-spark" transform="translate(70.81 4.82) scale(0.48)"><path fill="currentColor" d="M12 1.2 L13.15 10.85 L22.8 12 L13.15 13.15 L12 22.8 L10.85 13.15 L1.2 12 L10.85 10.85 Z"/></g> </svg>`;
const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning." : h < 18 ? "Good afternoon." : "Good evening."; };
const editUrl = (slug) => `/admin/#/collections/posts/entries/${encodeURIComponent(slug)}`;

// ---------- data ----------
async function api(path, opts = {}) {
  if (DEMO) return mock(path, opts);
  // Same-origin: the browser sends the Access session cookie; Access adds the signed JWT header.
  // An expired session comes back as a redirect to the Access login, which we treat as signed out.
  const res = await fetch(`/api/studio/${path}`, { ...opts, redirect: "manual", headers: { "content-type": "application/json" } });
  if (res.type === "opaqueredirect" || res.status === 401 || res.status === 403) { signedOut(); throw new Error("Signed out"); }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}
async function load(key, path = key) {
  state.loading.add(key);
  try { state.data[key] = await api(path); delete state.errors[key]; }
  catch (e) { state.errors[key] = e.message; }
  state.loading.delete(key);
  render();
}
function loadAll() { ["posts", "messages", "stats", "health"].forEach((k) => load(k)); }

// ---------- auth ----------
function signedOut() { state.user = null; state.composerMounted = false; state.data = {}; render(); }
async function boot() {
  if (DEMO) { state.user = { email: "preview@example.com" }; route(); loadAll(); return; }
  state.checking = true;
  render();
  try {
    const res = await fetch("/api/studio/me", { redirect: "manual" });
    if (res.ok) { state.user = await res.json(); }
    else if (res.status === 403) state.loginError = "This account isn’t allowed in the Studio. Sign out and use your own email.";
    else if (res.status === 503) state.loginError = "Sign-in isn’t set up yet (Cloudflare Access settings are missing).";
  } catch { /* offline or blocked: show the sign-in screen */ }
  state.checking = false;
  if (state.user) { route(); loadAll(); } else render();
}

// ---------- routing ----------
function route() {
  state.composerMounted = false;
  const v = location.hash.replace(/^#\/?/, "").split("?")[0] || "overview";
  state.view = VIEWS.some(([k]) => k === v) ? v : "overview";
  render();
  window.scrollTo(0, 0);
}
addEventListener("hashchange", () => { if (state.user) route(); });
const href = (v) => `#/${v}${DEMO ? "" : ""}`;

// ---------- render: pieces ----------
const unread = () => state.data.messages?.unread ?? 0;

function shell(inner) {
  const nav = VIEWS.map(([k, label]) => {
    const badge = k === "messages" && unread() ? `<span class="count">${unread()}</span>` : "";
    return `<a href="${href(k)}" ${state.view === k ? 'aria-current="page"' : ""}>${label}${badge}</a>`;
  }).join("");
  return `<div class="shell">
    <aside class="side">
      <a class="wordmark" href="#/overview" aria-label="Studio home">${LOGO}<b>AHNAF AKIL</b><span>STUDIO</span></a>
      <nav class="nav" aria-label="Studio">${nav}</nav>
      <div class="side-foot">
        <a href="/" target="_blank" rel="noopener">View site ↗</a>
        <a href="/admin/" target="_blank" rel="noopener">Writing (CMS) ↗</a>
        <span class="who">${esc(state.user?.email || "")}</span>
        <button class="link-btn" data-action="signout">Sign out</button>
      </div>
    </aside>
    <main class="main" id="main">${inner}</main>
  </div>`;
}
const banner = (html, kind = "") => `<div class="banner ${kind}" role="status">${html}</div>`;
const previewBanner = () => DEMO && state.view === "compose" ? banner("<strong>Preview mode.</strong> You can try everything here, but nothing is saved or published.", "preview") : DEMO ? banner("<strong>Preview data.</strong> These are sample numbers so you can see the layout. Real data appears once the site is live and you sign in.", "preview") : "";
const head = (title, sub, withBtn = true) => `<header class="head"><div><h1>${esc(title)}</h1><p>${esc(sub)}</p></div>${withBtn ? `<a class="btn" href="#/compose">Compose</a>` : ""}</header>`;
const empty = (title, text) => `<div class="empty"><strong>${esc(title)}</strong>${esc(text)}</div>`;
const loadingBox = (what) => `<div class="empty">Loading ${esc(what)}…</div>`;
const errorBox = (what, msg) => `<div class="empty"><strong>Couldn’t load ${esc(what)}</strong>${esc(msg)}</div>`;
const setupCard = (what) => `<div class="panel setup"><div class="panel-head"><h2>Connect Cloudflare to see ${esc(what)}</h2></div>
  <p class="hint">The Studio reads this from the Cloudflare API with a read-only token that only the server can see.</p>
  <ol><li>Cloudflare → My Profile → API Tokens → <b>Create token</b> → Custom: <i>Account · Cloudflare Pages · Read</i>. Copy it.</li>
  <li>Workers &amp; Pages → your project → Settings → Variables and Secrets: add <code>CF_API_TOKEN</code> (that token) and <code>CF_ACCOUNT_ID</code>.</li>
  <li>Redeploy the latest deployment.</li></ol></div>`;

function source(key, what, render) {
  if (state.errors[key]) return errorBox(what, state.errors[key]);
  if (!state.data[key]) return loadingBox(what);
  return render(state.data[key]);
}

function sparkline(series) {
  if (!series?.length) return "";
  const max = Math.max(1, ...series.map((d) => d.views));
  const w = 200, h = 28, step = w / (series.length - 1);
  const pts = series.map((d, i) => `${(i * step).toFixed(1)},${(h - 2 - (d.views / max) * (h - 6)).toFixed(1)}`).join(" ");
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Daily views, last 30 days"><polyline points="${pts}" fill="none" stroke="#3F3F44" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
}
const kpi = (label, value, sub = "", extra = "") => `<div class="kpi"><div class="label">${esc(label)}</div><div class="value">${value}</div>${sub ? `<div class="sub">${sub}</div>` : ""}${extra}</div>`;

function statusPill(p) {
  if (p.draft) return '<span class="pill draft">Draft</span>';
  if (p.sample) return '<span class="pill warn">Sample</span>';
  return '<span class="pill ok">Published</span>';
}
const tagsHtml = (tags) => tags?.length ? `<span class="tags">${tags.map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</span>` : "";

function postRow(p) {
  return `<li class="row">
    <div><a class="t" href="${editUrl(p.slug)}">${esc(p.title)}</a>
      <div class="m">${fmtDate(p.date)}${p.description ? ` · ${esc(p.description.length > 90 ? p.description.slice(0, 90) + "…" : p.description)}` : ""}</div></div>
    <div class="r">${tagsHtml(p.tags)}${statusPill(p)}<a href="${editUrl(p.slug)}">Edit</a>${p.draft ? "" : `<a href="${esc(p.url)}" target="_blank" rel="noopener">View ↗</a>`}</div>
  </li>`;
}
function messageRow(m, compact) {
  const open = state.open.has(m.id);
  const snip = (m.subject ? m.subject + " — " : "") + m.message.replace(/\s+/g, " ");
  return `<li class="msg ${m.read ? "" : "unread"}">
    <button class="msg-head" data-action="toggle" data-id="${esc(m.id)}" aria-expanded="${open}">
      <span class="dot" aria-hidden="true"></span>
      <span><span class="who">${esc(m.name || "Someone")}${m.read ? "" : '<span class="sr"> (unread)</span>'}</span><span class="snip">${esc(snip)}</span></span>
      <span class="when">${compact ? ago(m.date) : fmtDateTime(m.date)}</span>
    </button>
    ${open ? `<div class="msg-body">
      ${m.subject ? `<div class="subject">${esc(m.subject)}</div>` : ""}
      <p class="m" style="margin-bottom:10px">From ${esc(m.name)} · <a href="mailto:${esc(m.email)}">${esc(m.email)}</a> · ${fmtDateTime(m.date)}</p>
      <div class="text">${esc(m.message)}</div>
      <div class="actions"><a class="btn small" href="mailto:${esc(m.email)}?subject=${encodeURIComponent("Re: " + (m.subject || "your message"))}">Reply by email</a>
      <button class="btn small ghost" data-action="${m.read ? "unread" : "read"}" data-id="${esc(m.id)}">Mark as ${m.read ? "unread" : "read"}</button></div>
    </div>` : ""}
  </li>`;
}
function deployRow(d) {
  const kind = d.state === "ready" ? "ok" : d.state === "error" ? "bad" : "warn";
  const label = { ready: "Live", error: "Failed", building: "Building", enqueued: "Queued", new: "Queued" }[d.state] || d.state;
  return `<li class="row">
    <div><span class="t">${esc(d.message || "(no message)")}</span>
      <div class="m">${esc(d.branch)}${d.commit ? ` · ${esc(d.commit)}` : ""} · ${fmtDateTime(d.createdAt)}${d.seconds ? ` · ${d.seconds}s` : ""}${d.error ? ` · ${esc(d.error)}` : ""}</div></div>
    <div class="r"><span class="pill ${kind}">${esc(label)}</span><span>${ago(d.createdAt)}</span></div>
  </li>`;
}
function panel(title, link, body, hint = "") {
  return `<section class="panel"><div class="panel-head"><h2>${esc(title)}</h2>${link || ""}</div>${hint ? `<p class="hint">${esc(hint)}</p>` : ""}${body}</section>`;
}
function contextBanner() {
  const m = state.data.messages, h = state.data.health;
  if (h?.uptime?.last && !h.uptime.last.ok) return banner(`The last uptime check failed (${ago(h.uptime.last.t)}). <a href="#/health">See site health</a>`, "bad");
  if (h?.deploys?.[0]?.state === "error") return banner(`The latest deploy failed. <a href="#/health">See what happened</a>`, "bad");
  if (m?.unread) return banner(`You have ${m.unread} unread message${m.unread === 1 ? "" : "s"}. <a href="#/messages">Open messages</a>`);
  return DEMO ? "" : banner("All quiet. Nothing needs your attention.", "good");
}

// ---------- views ----------
const VIEW = {
  compose() {
    return `${head("Compose", "Post a thought, write a blog post, or share photos.", false)}${previewBanner()}<div id="composer"></div>`;
  },
  overview() {
    const { posts, messages, stats, health } = state.data;
    const pub = posts?.posts.filter((p) => !p.draft) || [], drafts = posts?.posts.filter((p) => p.draft) || [];
    const up = health?.uptime;
    const kpis = `<div class="kpis">
      ${kpi("Views, 30 days", stats ? num(stats.total30) : "—", stats ? `${num(stats.today)} today` : "", stats ? sparkline(stats.series) : "")}
      ${kpi("Unread messages", messages ? num(messages.unread) : "—", messages?.configured === false ? "Not connected yet" : messages ? `${num(messages.messages.length)} total` : "")}
      ${kpi("Published posts", posts ? num(pub.length) : "—", posts ? `${num(drafts.length)} in draft` : "")}
      ${kpi("Uptime, 30 days", up?.pct30 != null ? `${up.pct30}%` : "—", up?.last ? `Last check ${ago(up.last.t)}` : up ? "No checks yet" : "")}
    </div>`;
    const msgs = messages?.configured === false ? `<div class="empty"><strong>Messages aren’t connected</strong>Bind the D1 database (see README).</div>` :
      source("messages", "messages", (d) => d.messages.length ? `<ul class="rows">${d.messages.slice(0, 4).map((m) => messageRow(m, true)).join("")}</ul>` : empty("No messages yet.", "When someone uses the contact form, it appears here."));
    const latest = source("posts", "posts", (d) => d.posts.length ? `<ul class="rows">${d.posts.slice(0, 4).map(postRow).join("")}</ul>` : empty("No posts yet.", "Write your first one."));
    const top = source("stats", "stats", (d) => d.topPosts.length ? `<ul class="rows">${d.topPosts.slice(0, 5).map((p) => `<li class="row"><a class="t" href="${esc(p.path)}" target="_blank" rel="noopener">${esc(p.title || p.path)}</a><div class="r">${num(p.views)} views</div></li>`).join("")}</ul>` : empty("No views yet.", "Counts start as soon as people visit."));
    const dep = health?.configured === false ? `<div class="empty"><strong>Deploys aren’t connected</strong>Add the Cloudflare API token (see README).</div>` :
      source("health", "deploys", (d) => d.deploys?.length ? `<ul class="rows">${d.deploys.slice(0, 4).map(deployRow).join("")}</ul>` : empty("No deploys yet.", ""));
    return `${head(greeting(), "Your site at a glance: readers, messages, and whether everything is running.")}
      ${previewBanner()}${contextBanner()}${kpis}
      <div class="cols">
        ${panel("Recent messages", '<a href="#/messages">All messages →</a>', msgs)}
        ${panel("Latest posts", '<a href="#/posts">All posts →</a>', latest)}
      </div><div style="height:22px"></div>
      <div class="cols">
        ${panel("Top posts, 30 days", '<a href="#/stats">Stats →</a>', top)}
        ${panel("Recent deploys", '<a href="#/health">Health →</a>', dep)}
      </div>`;
  },

  posts() {
    const body = source("posts", "posts", ({ posts }) => {
      const tabs = [["all", "All", posts], ["published", "Published", posts.filter((p) => !p.draft)], ["drafts", "Drafts", posts.filter((p) => p.draft)]];
      const list = tabs.find(([k]) => k === state.tab)[2];
      return `<div class="tabs" role="tablist" aria-label="Filter posts">${tabs.map(([k, l, arr]) => `<button role="tab" data-action="tab" data-tab="${k}" aria-selected="${state.tab === k}">${l}<span class="n">${arr.length}</span></button>`).join("")}</div>
        <section class="panel">${list.length ? `<ul class="rows">${list.map(postRow).join("")}</ul>` : empty(state.tab === "drafts" ? "No drafts." : "Nothing here yet.", "Use Compose to write one.")}</section>
        <p class="note">Edit opens the post in the writing screen (CMS). The list updates after each site build.</p>`;
    });
    return `${head("Posts", "Everything you’ve written. Published posts are live; drafts are only visible here.")}${previewBanner()}${body}`;
  },

  messages() {
    const d = state.data.messages;
    let body;
    if (d?.configured === false) body = setupCard("contact messages");
    else body = source("messages", "messages", (x) => x.messages.length
      ? `<section class="panel"><div class="panel-head"><h2>${num(x.unread)} unread · ${num(x.messages.length)} total</h2>${x.unread ? '<button class="link-btn" data-action="readall">Mark all as read</button>' : ""}</div><ul class="rows">${x.messages.map((m) => messageRow(m, false)).join("")}</ul></section>`
      : empty("No messages yet.", "When someone uses the contact form, it appears here."));
    return `${head("Messages", "Notes sent through the contact form on ahnafakil.com.")}${previewBanner()}${body}`;
  },

  stats() {
    const body = source("stats", "stats", (s) => {
      const max = Math.max(1, ...s.series.map((d) => d.views));
      const bars = s.series.map((d) => `<div class="bar ${d.views ? "" : "zero"}" style="height:${d.views ? Math.max(3, (d.views / max) * 100) : 1.5}%" title="${fmtShort(d.date + "T12:00:00")}: ${d.views} views"></div>`).join("");
      const top = s.topPosts[0];
      const list = (arr, withMeter) => arr.length ? `<ul class="rows">${arr.map((p) => `<li class="row"><a class="t" href="${esc(p.path)}" target="_blank" rel="noopener">${esc(p.title || p.path)}</a><div class="r">${num(p.views)}</div>${withMeter ? `<div class="meter" aria-hidden="true"><i style="width:${Math.round((p.views / arr[0].views) * 100)}%"></i></div>` : ""}</li>`).join("")}</ul>` : empty("No views yet.", "");
      return `<div class="kpis">
          ${kpi("Views, 30 days", num(s.total30))}${kpi("Last 7 days", num(s.total7))}${kpi("Today", num(s.today))}
          ${kpi("Top post", top ? num(top.views) : "—", top ? esc(top.title || top.path) : "No post views yet")}
        </div>
        ${panel("Daily views", "", `<div class="bars" role="img" aria-label="Bar chart of daily page views for the last 30 days">${bars}</div><div class="axis"><span>${fmtShort(s.series[0].date + "T12:00:00")}</span><span>${fmtShort(s.series[s.series.length - 1].date + "T12:00:00")}</span></div>`)}
        <div class="cols">${panel("Top posts", "", list(s.topPosts, true))}${panel("Top pages", "", list(s.topPages, true))}</div>
        <p class="note">Privacy-friendly: no cookies, and no personal data stored. Each page view just adds 1 to a daily counter for that page. Visits from browsers with Do Not Track or Global Privacy Control on are not counted.</p>`;
    });
    return `${head("Stats", "Page views over the last 30 days.")}${previewBanner()}${body}`;
  },

  health() {
    const d = state.data.health;
    if (d?.configured === false) {
      return `${head("Health", "Deploys, SSL and uptime for ahnafakil.com.")}${previewBanner()}${setupCard("deploys and site status")}${d ? uptimePanel(d.uptime) : ""}`;
    }
    const body = source("health", "site health", (h) => {
      const dep = h.deploys[0], up = h.uptime;
      const live = h.site.state === "current" || h.site.state === "ready";
      const ssl = h.ssl;
      const days = ssl?.expiresAt ? Math.round((new Date(ssl.expiresAt) - Date.now()) / 86400000) : null;
      const kpis = `<div class="kpis">
        ${kpi("Site", live ? "Live" : esc(h.site.state), esc(h.site.customDomain || h.site.url))}
        ${kpi("Latest deploy", dep ? esc({ ready: "Live", error: "Failed", building: "Building" }[dep.state] || dep.state) : "—", dep ? ago(dep.createdAt) : "")}
        ${kpi("SSL", ssl?.state === "issued" ? "Issued" : ssl ? esc(ssl.state || "Pending") : "—", days != null ? `Renews by ${fmtDate(ssl.expiresAt)}` : h.site.forceSsl ? "HTTPS forced" : "")}
        ${kpi("Uptime, 30 days", up.pct30 != null ? `${up.pct30}%` : "—", up.last ? `Last check ${ago(up.last.t)}` : "No checks yet")}
      </div>`;
      const facts = `<dl class="facts">
        <dt>Address</dt><dd><a href="${esc(h.site.url)}" target="_blank" rel="noopener">${esc(h.site.url)}</a></dd>
        <dt>Custom domain</dt><dd>${esc(h.site.customDomain || "Not set yet")}</dd>
        ${h.site.domainAliases.length ? `<dt>Also serves</dt><dd>${h.site.domainAliases.map(esc).join(", ")}</dd>` : ""}
        <dt>HTTPS</dt><dd>${h.site.forceSsl ? "Forced" : "Optional"}${ssl?.domains?.length ? ` · covers ${ssl.domains.map(esc).join(", ")}` : ""}</dd>
        ${h.site.repo ? `<dt>Repository</dt><dd><a href="${esc(h.site.repo)}" target="_blank" rel="noopener">${esc(h.site.repo.replace("https://github.com/", ""))}</a></dd>` : ""}
      </dl>`;
      return `${kpis}${panel("Deploys", "", `<ul class="rows">${h.deploys.map(deployRow).join("")}</ul>`)}
        <div class="cols">${uptimePanel(up)}${panel("Domain & SSL", "", facts)}</div>`;
    });
    return `${head("Health", "Deploys, SSL and uptime for ahnafakil.com.")}${previewBanner()}${body}`;
  },
};

function uptimePanel(up) {
  if (!up) return "";
  const cells = Array.from({ length: 96 }, (_, i) => up.recent[up.recent.length - 96 + i]);
  const strip = cells.map((c) => c ? `<i class="${c.ok ? "" : "down"}" title="${fmtDateTime(c.t)} — ${c.ok ? c.ms + " ms" : "down (" + (c.status || "no response") + ")"}"></i>` : '<i class="none"></i>').join("");
  return panel("Uptime", "", `<p class="hint">A check runs every 15 minutes. The bar shows the last 24 hours, oldest on the left.</p>
    <div class="strip" role="img" aria-label="Last 24 hours of uptime checks">${strip}</div>
    <dl class="facts"><dt>Last 30 days</dt><dd>${up.pct30 != null ? up.pct30 + "%" : "No data yet"}</dd>
    <dt>Last 7 days</dt><dd>${up.pct7 != null ? up.pct7 + "%" : "No data yet"}</dd>
    <dt>Avg. response</dt><dd>${up.avgMs != null ? up.avgMs + " ms" : "—"}</dd>
    <dt>Failed checks</dt><dd>${num(up.failures)} of ${num(up.checks)}</dd>
    <dt>Last check</dt><dd>${up.last ? `${fmtDateTime(up.last.t)} — ${up.last.ok ? "up" : "down"}` : "None yet"}</dd></dl>`);
}

// ---------- render ----------
function loginScreen() {
  return `<main class="login">
    <div class="login-art"><div class="wm">${LOGO}<span>AHNAF AKIL</span></div><h2>The studio behind the writing.</h2><a href="/">← Back to the site</a></div>
    <div class="login-form"><div class="login-box">
      <div class="eyebrow">STUDIO</div><h1>Sign in</h1>
      <p>For the site owner only. Sign in with your email: Cloudflare sends you a one-time code (or use Google).</p>
      ${state.loginError ? `<p role="alert" style="color:var(--bad)">${esc(state.loginError)}</p>` : ""}
      ${state.checking ? `<p class="hint">Checking your sign-in…</p>` : `<button class="btn" data-action="signin">Sign in</button>`}
      ${(IS_LOCAL || DEMO) ? `<a class="alt" href="/studio/?demo=1">Preview with sample data</a>` : ""}
    </div></div></main>`;
}
let lastKey = "";
function render() {
  if (!state.user) { app.innerHTML = loginScreen(); document.title = "Sign in — Studio"; return; }
  const title = VIEWS.find(([k]) => k === state.view)[1];
  document.title = `${title} — Studio`;
  // The composer keeps what you're typing, so background data loads must not redraw it.
  if (state.view === "compose" && state.composerMounted) return;
  const scroll = window.scrollY;
  app.innerHTML = shell(VIEW[state.view]());
  if (state.view === "compose") { mountComposer(document.getElementById("composer"), { api }); state.composerMounted = true; }
  window.scrollTo(0, scroll);
}

// ---------- events ----------
app.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const { action, id, tab } = el.dataset;
  // Reloading /studio/ lets Cloudflare Access show its login page; its logout URL ends the session.
  if (action === "signin") location.href = "/studio/";
  if (action === "signout") location.href = DEMO ? "/studio/" : "/cdn-cgi/access/logout";
  if (action === "tab") { state.tab = tab; render(); }
  if (action === "toggle") {
    const m = state.data.messages?.messages.find((x) => x.id === id);
    if (state.open.has(id)) state.open.delete(id); else { state.open.add(id); if (m && !m.read) setRead([id], true); }
    render();
  }
  if (action === "read" || action === "unread") setRead([id], action === "read");
  if (action === "readall") setRead(state.data.messages.messages.filter((m) => !m.read).map((m) => m.id), true);
});
async function setRead(ids, read) {
  const d = state.data.messages;
  d.messages.forEach((m) => { if (ids.includes(m.id)) m.read = read; });
  d.unread = d.messages.filter((m) => !m.read).length;
  render();
  try { await api("messages/read", { method: "POST", body: JSON.stringify({ ids, read }) }); }
  catch (err) { state.errors.messages = "Couldn’t save that change: " + err.message; }
}

boot();
