// Builds the /photos/ gallery data: reads src/photos/*.md and creates resized WebP versions
// of every image (400 / 800 / 1600 px wide) with @11ty/eleventy-img. Originals are never served.
import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import Image from "@11ty/eleventy-img";

const DIR = "src/photos";
const showDrafts = ["serve", "watch"].includes(process.env.ELEVENTY_RUN_MODE || "");

export default async function () {
  const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith(".md")) : [];
  const tiles = [];
  for (const f of files) {
    const { data } = matter(fs.readFileSync(path.join(DIR, f), "utf8"));
    if (data.draft && !showDrafts) continue;
    const date = new Date(data.date || fs.statSync(path.join(DIR, f)).mtime);
    for (const [i, img] of (data.images || []).entries()) {
      if (!img?.image) continue;
      const local = path.join("src", img.image.replace(/^\//, ""));
      if (!fs.existsSync(local)) { console.warn(`[photos] missing image ${local}`); continue; }
      const meta = await Image(local, {
        widths: [400, 800, 1600],
        formats: ["webp"],
        outputDir: "_site/assets/img/photos/",
        urlPath: "/assets/img/photos/",
        filenameFormat: (hash, src, width, format) => `${path.basename(src, path.extname(src))}-${hash}-${width}.${format}`,
        cacheOptions: { directory: ".cache/eleventy-img" },
      });
      const webp = meta.webp;
      const small = webp[0], mid = webp[1] || webp[0], big = webp[webp.length - 1];
      tiles.push({
        id: `${f.replace(/\.md$/, "")}-${i}`,
        date: date.toISOString(),
        caption: data.caption || "",
        alt: img.alt || data.caption || "Photo",
        sample: Boolean(data.sample),
        src: mid.url,
        srcset: webp.map((w) => `${w.url} ${w.width}w`).join(", "),
        width: mid.width,
        height: mid.height,
        full: big.url,
        fullWidth: big.width,
        fullHeight: big.height,
        thumb: small.url,
      });
    }
  }
  tiles.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  return { tiles, count: tiles.length };
}
