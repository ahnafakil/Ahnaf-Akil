// Sample data for "Preview data" mode (/studio/?demo=1). Nothing here is real.
const H = 3600e3, D = 24 * H;
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const dayKey = (t) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Detroit" }).format(new Date(t));

const posts = [
  { slug: "sample-post-placeholder", title: "Sample post: how a post looks on this site", date: ago(0.5 * D), description: "A placeholder post so you can see the blog layout. Not a real article.", tags: ["sample"], draft: false, sample: true, url: "/blog/sample-post-placeholder/" },
  { slug: "example-published-post", title: "Example: a published post", date: ago(6 * D), description: "Preview data. Real posts you publish in the CMS appear here.", tags: ["example", "travel"], draft: false, sample: false, url: "/blog/example-published-post/" },
  { slug: "example-another-post", title: "Example: another published post", date: ago(19 * D), description: "Preview data.", tags: ["example"], draft: false, sample: false, url: "/blog/example-another-post/" },
  { slug: "example-draft-in-progress", title: "Example: a draft in progress", date: ago(2 * D), description: "Preview data. Drafts are only visible here and in the CMS.", tags: ["example"], draft: true, sample: false, url: "/blog/example-draft-in-progress/" },
];

const messages = [
  { id: "m1", date: ago(3 * H), name: "Sample Visitor", email: "visitor@example.com", subject: "Preview message", message: "This is sample text so you can see how messages look.\n\nReal messages from your contact form will show up here.", read: false },
  { id: "m2", date: ago(1.2 * D), name: "Example Person", email: "person@example.com", subject: "Another sample", message: "A second sample message. Nothing here is real.", read: false },
  { id: "m3", date: ago(4 * D), name: "Demo Reader", email: "reader@example.com", subject: "A read message", message: "Opening a message marks it as read.", read: true },
];

// Plausible-looking daily views for 30 days
const series = Array.from({ length: 30 }, (_, i) => {
  const t = Date.now() - (29 - i) * D;
  const views = Math.round(14 + 10 * Math.sin(i / 3.1) + (i * 1.7) + ((i * 7) % 9));
  return { date: dayKey(t), views };
});
const total30 = series.reduce((a, d) => a + d.views, 0);
const topPosts = [
  { path: "/blog/example-published-post/", title: "Example: a published post", views: Math.round(total30 * 0.22) },
  { path: "/blog/sample-post-placeholder/", title: "Sample post: how a post looks on this site", views: Math.round(total30 * 0.12) },
  { path: "/blog/example-another-post/", title: "Example: another published post", views: Math.round(total30 * 0.08) },
];
const topPages = [
  { path: "/", title: null, views: Math.round(total30 * 0.34) },
  topPosts[0],
  { path: "/about/", title: null, views: Math.round(total30 * 0.12) },
  { path: "/blog/", title: null, views: Math.round(total30 * 0.11) },
  topPosts[1],
  { path: "/contact/", title: null, views: Math.round(total30 * 0.05) },
];

const recent = Array.from({ length: 96 }, (_, i) => ({ t: ago((95 - i) * 15 * 60e3), ok: i !== 41, status: i === 41 ? 503 : 200, ms: 180 + ((i * 37) % 160) }));
const health = {
  configured: true,
  site: { name: "ahnafakil", url: "https://ahnafakil.com", state: "current", customDomain: "ahnafakil.com", domainAliases: ["www.ahnafakil.com"], forceSsl: true, repo: "https://github.com/ahnafakil/Ahnaf-Akil", publishedAt: ago(5 * H) },
  ssl: { state: "issued", domains: ["ahnafakil.com", "www.ahnafakil.com"], expiresAt: new Date(Date.now() + 61 * D).toISOString() },
  deploys: [
    { id: "d1", state: "ready", createdAt: ago(5 * H), seconds: 41, message: "Publish: Example: a published post", branch: "main", commit: "a1b2c3d", context: "production" },
    { id: "d2", state: "ready", createdAt: ago(2 * D), seconds: 38, message: "Update about page", branch: "main", commit: "9f8e7d6", context: "production" },
    { id: "d3", state: "error", createdAt: ago(2.1 * D), seconds: 12, message: "Fix typo in config", branch: "main", commit: "5c4b3a2", context: "production", error: "Build script returned non-zero exit code: 2" },
    { id: "d4", state: "ready", createdAt: ago(6 * D), seconds: 44, message: "Add contact form", branch: "main", commit: "1d2e3f4", context: "production" },
    { id: "d5", state: "ready", createdAt: ago(9 * D), seconds: 39, message: "Initial launch", branch: "main", commit: "0a9b8c7", context: "production" },
  ],
  uptime: {
    checks: 2880, pct30: 99.93, pct7: 99.88, avgMs: 236, failures: 2,
    last: { ...recent[95], t: ago(6 * 60e3) }, recent,
  },
};

export function mock(path, opts = {}) {
  const wait = (v) => new Promise((r) => setTimeout(() => r(structuredClone(v)), 120));
  if (path === "posts") return wait({ posts });
  if (path === "messages") return wait({ configured: true, messages, unread: messages.filter((m) => !m.read).length });
  if (path === "messages/read") {
    const { ids, read } = JSON.parse(opts.body);
    messages.forEach((m) => { if (ids.includes(m.id)) m.read = read !== false; });
    return wait({ ok: true });
  }
  if (path === "stats") return wait({ series, total30, total7: series.slice(-7).reduce((a, d) => a + d.views, 0), today: series[29].views, topPosts, topPages });
  if (path === "health") return wait(health);
  if (path === "compose") return wait({ configured: true });
  if (path === "publish/image") return wait({ sha: "0".repeat(40), ext: "jpg", size: Math.round(String(opts.body || "").length * 0.75) });
  if (path === "publish") {
    const b = JSON.parse(opts.body);
    return wait({ ok: true, demo: true, kind: b.mode, draft: Boolean(b.draft), url: { thought: "/thoughts/", post: "/blog/", photo: "/photos/" }[b.mode] });
  }
  return Promise.reject(new Error("not found"));
}
