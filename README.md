# ahnafakil.com

Personal site centered on a blog. Built with [Eleventy](https://www.11ty.dev/) (Markdown → static HTML), hosted on Netlify, written through [Decap CMS](https://decapcms.org/) at `/admin/`.

## Build & run

```bash
npm install
npm run build      # outputs the finished site to _site/
npm start          # local dev server with live reload (also shows draft posts)
```

Netlify runs `npm run build` and publishes `_site/` (see `netlify.toml`).

## What's where

```
src/
  index.njk              Home: hero, latest posts, About, Contact
  about/index.njk        About page
  contact/index.njk      Contact page (Netlify Form)  + contact/thanks.njk
  blog/index.njk         /blog/ — all posts
  blog/tags.njk          /blog/tags/<tag>/ — one page per tag
  thoughts.njk           /thoughts/ — X-style feed of short posts
  thoughts/*.md          One thought per file (body = the text; optional quote: true + attribution)
  thoughts/thoughts.11tydata.js  Each file becomes /thoughts/<slug>/ (permalink page)
  photos.njk             /photos/ — masonry gallery + lightbox (assets/js/lightbox.js)
  work.njk               /work/ — project cards (from src/projects/*.md)
  projects/*.md          One project per file (title, period, stack, optional link)
  photos/*.md            One photo post per file (images list + optional caption); originals in photos/images/
  _data/photos.js        Builds resized WebP copies (400/800/1600 px) of every photo with @11ty/eleventy-img
  posts/*.md             The blog posts (one Markdown file each)
  posts/posts.11tydata.js  Post layout, URLs, social-preview + schema.org data
  feed.njk               /feed.xml (RSS)    sitemap.njk → /sitemap.xml    robots.njk → /robots.txt
  404.njk                Not-found page
  _includes/layouts/     base.njk (head/meta/nav/footer) and post.njk
  _includes/             post-item.njk (list card), headshot.njk (responsive photo)
  _data/site.js          Site-wide settings: URL, email, links
  assets/css/main.css    All styling (no JavaScript is needed to view the site)
  assets/img/            Headshot (WebP + JPEG), og-default.jpg (1200×630), uploads/ (CMS images)
  static/                favicon.ico/.svg (the “A” monogram), apple-touch-icon, manifest icons (copied to site root)
  assets/img/logo-mark.svg  CurrentColor monogram; logo-cms.png is the CMS header logo
  _includes/logo-mark.njk The same monogram, inlined in the header, footer and Studio
  admin/                 Decap CMS (index.html + config.yml)
  studio/index.njk       /studio/ — private owner dashboard shell (noindex)
  assets/js/studio-compose.js  The composer: Thought / Blog post / Photo
  assets/js/studio.js    Dashboard UI;  studio-mock.js = sample data for "Preview data" mode
  assets/css/studio.css  Dashboard styles
netlify/
  functions/studio.mjs   Private API (/api/studio/*): posts, messages, stats, health — requires Identity login
  functions/hit.mjs      Page-view counter (/api/hit) → Netlify Blobs
  functions/uptime-check.mjs  Scheduled every 15 min → Netlify Blobs
  lib/                   auth (Identity check), Netlify API client, helpers; publish.mjs (composer → repo files) + github.mjs (one-commit publish)
  data/posts.json        Post list incl. drafts, regenerated on every build (no post bodies)
tools/                   make-icons.sh (favicons/OG), check-site.py (link/meta checker), mock-netlify-server.mjs (offline test double)
eleventy.config.js       Build config, filters, draft handling
netlify.toml             Build command, headers, redirects
```

## Writing a post

1. Go to `https://ahnafakil.com/admin/` and log in.
2. **Blog posts → New post.** Fill in title, publish date, short description, optional cover image and tags, then the body (Markdown editor with a toolbar).
3. **Publish.** The CMS saves the post as `src/posts/<slug>.md` in GitHub; Netlify rebuilds in about a minute. The post then shows on `/blog/`, the home page, `/feed.xml` and `sitemap.xml`.

Tick **Draft** to keep a post off the site. You can also write a `.md` file by hand with this front matter:

```md
---
title: "My post"
date: 2026-12-10T09:00:00-05:00
description: "One or two sentences."
cover: /assets/img/uploads/my-photo.jpg   # optional
tags: [travel]                            # optional
draft: false
---
Post text in Markdown…
```

**Remove the sample post** (`src/posts/sample-post-placeholder.md`) once the first real post is up. It is clearly labelled as a sample on the site.

Tip: upload cover images at about 1600 px wide as JPG/WebP (a few hundred KB) so pages stay fast.

## Going live (checklist)

Nothing has been pushed or deployed from this folder. To launch:

1. **Push the code** to the GitHub repo (`ahnafakil/Ahnaf-Akil`, `main`). Old files (projects, resume, `post.html`, `CNAME`) are removed by this rebuild. `CNAME` is only for GitHub Pages; turn GitHub Pages off so it doesn't compete for the domain.
2. **Netlify site:** Add new site → Import from GitHub → pick the repo. Build settings come from `netlify.toml` (`npm run build`, publish `_site`).
3. **Domain:** Site configuration → Domain management → Add custom domain `ahnafakil.com`. The domain's nameservers already point at Netlify DNS, whose zone is currently empty, so Netlify creates the records for you when you attach the domain. If it asks you to add them manually, they are:
   - `ahnafakil.com` → `A` `75.2.60.5` (Netlify load balancer; confirm in the domain panel)
   - `www.ahnafakil.com` → `CNAME` `<your-site-name>.netlify.app`
   Then set `ahnafakil.com` as primary (www redirects to it) and turn on HTTPS (Let's Encrypt, automatic).
4. **CMS login (Identity + Git Gateway):** Decap's `git-gateway` backend needs Netlify Identity.
   - Site configuration → Identity → **Enable Identity**. Set registration to **Invite only**.
   - Identity → Services → **Enable Git Gateway** (connect GitHub when asked).
   - Identity → **Invite users** → invite `aakil18@aol.com`, open the email link, set a password. The link lands on `/#invite_token=…` and the site forwards it to `/admin/`.
   - Netlify lists Git Gateway as *deprecated for new setups* (it still works). If it ever misbehaves, switch `admin/config.yml` to the commented `github` backend, which needs a GitHub OAuth app linked in Netlify (Site configuration → Access & security → OAuth) and writers with push access to the repo.
5. **Contact form:** Netlify detects the form (`name="contact"`, `data-netlify="true"`, honeypot field) on the first deploy. Then: Forms → contact → **Form notifications → Add notification → Email** → `aakil18@aol.com`. Without that, messages are only saved in the Netlify dashboard. Send one test message after deploy.
6. **Studio (private dashboard at `/studio/`):**
   - Needs step 4 (Identity, invite-only) done; sign in at `/studio/` with the same login as the CMS.
   - In Netlify: User settings → Applications → **Personal access tokens → New access token**. Netlify tokens are account-wide, so treat it like a password.
   - Site configuration → Environment variables → add `NETLIFY_API_TOKEN` (that token; scope: Functions/Runtime) and `NETLIFY_SITE_ID` (Site configuration → General → **Project ID**). Optional: `STUDIO_ALLOWED_EMAILS`, `UPTIME_URL`.
   - Redeploy once so the functions pick up the variables. Netlify Blobs needs no setup. The scheduled `uptime-check` starts running every 15 minutes after the first production deploy (Logs → Functions to confirm).
   - Until the variables are added, Messages and Health show a short "Connect Netlify" card; Posts and Stats still work.
7. **Optional:** set the env var `SITE_URL` in Netlify if the production URL ever differs from `https://ahnafakil.com` (used for canonical links, sitemap and RSS). Submit `https://ahnafakil.com/sitemap.xml` in Google Search Console.

## Studio (private dashboard)

`/studio/` is an owner-only dashboard: **Overview**, **Compose** (post a Thought, Blog post or Photo), **Posts** (published/drafts), **Messages** (contact form), **Stats** (page views) and **Health** (deploys, SSL, uptime). `/studio/` and `/admin/` link to each other.

- **Sign-in:** Netlify Identity (same invite-only login as the CMS). Every call to `/api/studio/*` is checked server-side; the browser's Identity token is verified with the site's Identity service, so a request without a valid login gets `401`. Optional extra lock: set `STUDIO_ALLOWED_EMAILS` (comma-separated) to allow only specific addresses.
- **Netlify API access stays on the server:** `NETLIFY_API_TOKEN` is only read inside Netlify Functions and is never sent to the browser.
- **Visitor stats:** public pages send a tiny beacon (`/api/hit`) that adds 1 to a daily counter per page in Netlify Blobs. No cookies, no IP/user-agent stored, skipped for Do Not Track / Global Privacy Control, only counts our own page paths. (Counts are approximate; they ignore bots and privacy-opt-outs.)
- **Uptime:** `uptime-check` runs every 15 min, requests `https://ahnafakil.com` (override with `UPTIME_URL`), and stores up/down + response time in Blobs for 35 days. Scheduled functions only run on the published production deploy.
- **Messages:** read from the Netlify Forms API (form `contact`). Read/unread is stored in Blobs (the Forms API has no read flag); nothing is deleted from Netlify. IP addresses are not passed to the browser.
- **Posts list:** generated at build time from `src/posts/*.md` (including drafts), so it updates after each deploy.

### Compose: Thoughts, blog posts and photos

**Compose** has three modes; **Thought** is the default, so a short untitled note lands in `/thoughts/`. A blog post needs a title (the form points you to Thought otherwise).

- **Thought** → `src/thoughts/<date>-<time>-<words>.md` (text, optional "style as a quote" + attribution) → page at `/thoughts/<time>-<words>/`.
- **Blog post** → `src/posts/<date>-<title>.md` (title, summary, tags, Markdown body, optional draft). For cover images use the full CMS.
- **Photo** → one or more images + caption → `src/photos/images/…jpg` + `src/photos/<date>-<time>.md`. The browser resizes each picture to ≤2000 px JPEG and drops EXIF/location data before upload (about 4 MB per post max). The build then makes 400/800/1600 px WebP copies; the originals in `src/photos/images/` are never published.
- **How it saves:** `POST /api/studio/publish` (Identity-checked) commits the files to GitHub in **one commit** using the Git Data API, so a 6-photo post triggers a single Netlify deploy; the new content is live about a minute later. Needs these env vars in Netlify (server only): `GITHUB_TOKEN` (fine-grained token, *Contents: Read and write* on this repo only), `GITHUB_REPO` (`owner/name`), optional `GITHUB_BRANCH` (default `main`). Until they are set, Compose shows a setup card and the Post button is disabled.
- The same three kinds of content are also editable in the CMS (`/admin/`): **Blog posts**, **Thoughts**, **Photos**.

### Preview the Studio locally

- Static preview with sample data: serve `_site/` and open `/studio/?demo=1` (a yellow "Preview data" banner shows; nothing real is shown). The sign-in screen has a "Preview with sample data" link on localhost.
- Functions locally: `npx netlify-cli dev` (needs `npm run build` first). To exercise the Studio API without a deployed site, run `node tools/mock-netlify-server.mjs` and start dev with `IDENTITY_URL=http://localhost:9100/identity NETLIFY_API_BASE=http://localhost:9100/api/v1 NETLIFY_API_TOKEN=t NETLIFY_SITE_ID=S`, then call `/api/studio/...` with `Authorization: Bearer testtoken`. (These two override variables are for local testing only; leave them unset in Netlify.)

## Design notes

- Palette: Charcoal Silk `#3F3F44` and Vanilla Bean `#F5F1E8`. Vanilla is the page background; charcoal is text, buttons, the active nav pill, the footer and other dark sections. Borders, muted text, cards and hover states are tints and shades of those two only (no third brand hue). Studio keeps muted green / red / gold only for status (live, failed, preview).
- Fonts: Playfair Display (headings — a sturdy didone at 500/600 and 600 italic, chosen over Bodoni Moda so hairlines stay readable on screen) + Jost (body and UI at 400/500/600). Body is 18px on desktop and 17px on mobile, with line-height 1.65. Nav, buttons, meta, tags and footer text are at least 15px and weight 500. Body text is charcoal `#2F2F33`; muted text is no lighter than `#4A4A4E`.
- A small four-point sparkle (inline SVG) sits next to the site wordmark, the home-page headline, and the Studio wordmark.
- All text/background pairs are WCAG AA (≥ 4.5:1); the exact ratios are in the comments at the top of `main.css`. axe-core reports no violations on any page.
- No JavaScript is needed for any content. The only inline script forwards Netlify Identity invite links to `/admin/`.
- Headshot: `akil-400/640/960.webp` (14–58 KB) with a 51 KB JPEG fallback, served via `<picture srcset>`.

## Supabase

This repo does not use Supabase (no client code, keys or config anywhere, including git history). If a Supabase project exists, it is not wired into this code.
