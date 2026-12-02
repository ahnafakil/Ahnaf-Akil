import fs from "node:fs";
import matter from "gray-matter";

// Every Markdown file in src/thoughts becomes /thoughts/<slug>/.
const plain = (md) => String(md || "").replace(/[*_`>#]/g, "").replace(/\s+/g, " ").trim();
const snippet = (md, n = 110) => { const t = plain(md); return t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t; };

export default {
  layout: "layouts/thought.njk",
  eleventyExcludeFromCollections: false,
  eleventyComputed: {
    permalink: (data) => `/thoughts/${data.page.fileSlug}/`,
    ogType: () => "article",
    title: (data) => `Thought: “${snippet(matter(fs.readFileSync(data.page.inputPath, "utf8")).content, 60)}”`,
    description: (data) => snippet(matter(fs.readFileSync(data.page.inputPath, "utf8")).content, 160),
  },
};
