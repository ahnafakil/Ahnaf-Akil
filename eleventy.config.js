// Eleventy config — Markdown posts in src/posts become pages at /blog/<slug>/
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import matter from "gray-matter";

const TZ = "America/Detroit";

// Drafts (draft: true in front matter) are shown while running `npm start`
// (so you can preview them) but left out of the real build.
const showDrafts = ["serve", "watch"].includes(process.env.ELEVENTY_RUN_MODE || "");

const toDate = (v) => (v instanceof Date ? v : new Date(v));

export default function (eleventyConfig) {
  // Files copied as-is
  eleventyConfig.addPassthroughCopy({ "src/assets": "assets" });
  eleventyConfig.addPassthroughCopy({ "src/admin/config.yml": "admin/config.yml" });
  eleventyConfig.addPassthroughCopy({ "src/static": "/" }); // favicons, manifest, robots.txt
  eleventyConfig.addPassthroughCopy({ "src/_headers": "_headers", "src/_redirects": "_redirects" }); // Cloudflare Pages config
  eleventyConfig.addWatchTarget("src/assets/css/");

  // Skip drafts entirely (no page, not in lists, feed or sitemap) unless running `npm start`
  eleventyConfig.addPreprocessor("drafts", "*", (data) => {
    if (data.draft && !showDrafts) return false;
  });

  // Studio needs to know about drafts too, but drafts are never built into pages.
  // Before each build, write a small list of every post (no bodies) for the private Studio API.
  eleventyConfig.on("eleventy.before", () => {
    const dir = "src/posts";
    const list = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".md"))
      .map((f) => {
        const { data } = matter(fs.readFileSync(path.join(dir, f), "utf8"));
        const slug = f.replace(/\.md$/, "");
        return {
          slug,
          title: data.title || slug,
          date: new Date(data.date || fs.statSync(path.join(dir, f)).mtime).toISOString(),
          description: data.description || "",
          tags: data.tags || [],
          draft: Boolean(data.draft),
          sample: Boolean(data.sample),
          url: `/blog/${slug}/`,
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date));
    fs.mkdirSync("lib/data", { recursive: true });
    fs.writeFileSync("lib/data/posts.json", JSON.stringify(list, null, 2)); // bundled into functions/api/studio
  });

  // ---- Collections ----
  eleventyConfig.addCollection("posts", (api) =>
    api
      .getFilteredByGlob("src/posts/*.md")
      .filter((p) => showDrafts || !p.data.draft)
      .sort((a, b) => b.date - a.date)
  );

  eleventyConfig.addCollection("thoughts", (api) =>
    api
      .getFilteredByGlob("src/thoughts/*.md")
      .filter((p) => showDrafts || !p.data.draft)
      .sort((a, b) => b.date - a.date)
  );

  eleventyConfig.addCollection("projects", (api) =>
    api
      .getFilteredByGlob("src/projects/*.md")
      .filter((p) => showDrafts || !p.data.draft)
      .sort((a, b) => (a.data.order || 99) - (b.data.order || 99))
  );

  eleventyConfig.addCollection("tagList", (api) => {
    const counts = new Map();
    api
      .getFilteredByGlob("src/posts/*.md")
      .filter((p) => showDrafts || !p.data.draft)
      .forEach((p) => (p.data.tags || []).forEach((t) => counts.set(t, (counts.get(t) || 0) + 1)));
    return [...counts.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  });

  // ---- Filters ----
  eleventyConfig.addFilter("dateDisplay", (v) =>
    toDate(v).toLocaleDateString("en-US", { timeZone: TZ, year: "numeric", month: "long", day: "numeric" })
  );
  eleventyConfig.addFilter("dateIso", (v) => toDate(v).toISOString());
  eleventyConfig.addFilter("dateYmd", (v) => toDate(v).toISOString().slice(0, 10));
  eleventyConfig.addFilter("dateRfc822", (v) => toDate(v).toUTCString());
  eleventyConfig.addFilter("absoluteUrl", (path, base) => new URL(path, base).href);
  eleventyConfig.addFilter("limit", (arr, n) => (arr || []).slice(0, n));
  eleventyConfig.addFilter("pad3", (n) => String(n ?? "").padStart(3, "0"));
  eleventyConfig.addFilter("featured", (arr) => (arr || []).filter((p) => p.data && p.data.featured));
  eleventyConfig.addFilter("slugTag", (s) =>
    String(s).toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
  );
  eleventyConfig.addFilter("readingTime", (content) => {
    const words = String(content || "").replace(/<[^>]*>/g, " ").split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.round(words / 220));
  });
  // Make root-relative links/images absolute so they work inside feed readers
  eleventyConfig.addFilter("absolutizeHtml", (html, base) =>
    String(html || "").replace(/(href|src)="\/(?!\/)/g, `$1="${base.replace(/\/$/, "")}/`)
  );
  // Content hash for fingerprint-free CSS/JS so caches don't serve a stale sheet.
  eleventyConfig.addFilter("assetQuery", (url) => {
    const rel = String(url).replace(/^\//, "").split("?")[0];
    const file = path.join("src", rel);
    const hash = crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex").slice(0, 8);
    return `${url}?v=${hash}`;
  });
  // Escape for use inside XML (RSS)
  eleventyConfig.addFilter("xmlEscape", (s) =>
    String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
  );
  eleventyConfig.addFilter("cdata", (s) => `<![CDATA[${String(s ?? "").replace(/]]>/g, "]]]]><![CDATA[>")}]]>`);

  return {
    dir: { input: "src", output: "_site", includes: "_includes", data: "_data" },
    templateFormats: ["njk", "md", "html"],
    markdownTemplateEngine: false,
    htmlTemplateEngine: "njk",
  };
}
