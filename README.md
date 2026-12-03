# ahnafakil.com

Personal site centered on a blog. Built with [Eleventy](https://www.11ty.dev/) (Markdown → static HTML), hosted on **Cloudflare Pages** (free plan) with Pages Functions, a D1 database and one small Worker, written through [Decap CMS](https://decapcms.org/) at `/admin/` or the private Studio at `/studio/`.

## Build & run

```bash
npm install
npm run build      # outputs the finished site to _site/
npm start          # local dev server with live reload (also shows draft posts)
```

Cloudflare Pages runs `npm run build` and publishes `_site/`. The `functions/` folder is deployed with it (see `wrangler.toml`).

## What's where

```
src/
  index.njk              Home: hero, latest posts, About, Contact
  about/index.njk        About page
  contact/index.njk      Contact page (form posts to /api/contact) + contact/thanks.njk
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
  static/                favicon.ico/.svg (the circular AA seal), apple-touch-icon, manifest icons (copied to site root)
  assets/img/logo-mark.svg  CurrentColor circular AA seal; logo-cms.png is the CMS header logo
  _includes/logo-mark.njk The same seal, inlined in the header, footer and Studio
  admin/                 Decap CMS (index.html + config.yml)
  studio/index.njk       /studio/ — private owner dashboard shell (noindex)
  assets/js/studio-compose.js  The composer: Thought / Blog post / Photo
  assets/js/studio.js    Dashboard UI;  studio-mock.js = sample data for "Preview data" mode
  assets/css/studio.css  Dashboard styles
  _headers, _redirects   Cloudflare Pages headers + old-URL redirects (copied to _site/)
functions/               Cloudflare Pages Functions (file path = URL)
  api/hit.js             POST /api/hit: page-view counter → D1 `pageviews`
  api/contact.js         POST /api/contact: contact form → D1 `messages` + email via the jobs Worker
  api/studio/[[path]].js /api/studio/*: private Studio API (Cloudflare Access JWT checked on every call)
  api/auth.js, callback.js  GitHub OAuth for Decap CMS (/admin/)
lib/                     Shared code: access.mjs (Access JWT check), cfapi.mjs (Pages API, read-only),
                         github.mjs (one-commit publish), publish.mjs (composer → repo files), util.mjs
  data/posts.json        Post list incl. drafts, regenerated on every build (no post bodies)
migrations/              D1 schema (pageviews, messages, contact_rate, uptime, meta)
workers/jobs/            Separate Worker "ahnafakil-jobs": 15-min uptime cron, SSL expiry check, contact email
wrangler.toml            Pages project config (D1 + MAILER service binding + plain vars)
tools/                   make-icons.sh, check-site.py (link/meta checker), mock-services.mjs (offline
                         stand-ins for Access, GitHub, Cloudflare API, crt.sh), e2e.mjs (end-to-end test)
eleventy.config.js       Build config, filters, draft handling
```

## Writing a post

1. Go to `https://ahnafakil.com/admin/` and log in.
2. **Blog posts → New post.** Fill in title, publish date, short description, optional cover image and tags, then the body (Markdown editor with a toolbar).
3. **Publish.** The CMS saves the post as `src/posts/<slug>.md` in GitHub; Cloudflare Pages rebuilds in about a minute. The post then shows on `/blog/`, the home page, `/feed.xml` and `sitemap.xml`.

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

## Going live on Cloudflare (checklist)

Nothing has been pushed or deployed from this folder. Everything below fits Cloudflare's free plans (Pages, Workers, D1, Zero Trust up to 50 users, Email Routing). Do the steps in this order:

1. **Add the site to Cloudflare and change nameservers.** dash.cloudflare.com → Add a domain → `ahnafakil.com` → Free plan. Cloudflare imports the DNS records it finds; check them, then change the nameservers at the registrar to the two Cloudflare gives you. An apex custom domain on Pages needs Cloudflare nameservers. Wait until the zone shows **Active**.
2. **Pages project + auto-deploy (done from the CLI, project `ahnafakil`).** Wrangler can't create a Git-connected project, so `.github/workflows/deploy.yml` builds Eleventy and runs `wrangler pages deploy` on every push to `main`. In the repo → Settings → Secrets and variables → Actions add `CLOUDFLARE_API_TOKEN` (custom token, permission **Account · Cloudflare Pages · Edit**) and `CLOUDFLARE_ACCOUNT_ID`. Live at https://ahnafakil.pages.dev. Once the zone is Active: Pages project → Custom domains → add `ahnafakil.com` and `www.ahnafakil.com`, then Rules → Redirect Rules → "Redirect from WWW to root" (`_redirects` can't redirect between hostnames).
3. **Create D1 and run the migrations.** On your computer: `npx wrangler login`, `npx wrangler d1 create ahnafakil`. (Already done: database id `335c96e1-f2c6-4bf3-a584-44ab3eae492a` is in both `wrangler.toml` files and the migration is applied.) Then run `npx wrangler d1 migrations apply ahnafakil --remote`. Pages reads the D1 binding from `wrangler.toml` (or add it under Settings → Bindings → D1, name `DB`).
4. **Zero Trust Free + Access app.** Zero Trust → choose a team name (Free plan; a card may be asked for but isn't charged). Settings → Authentication: keep **One-time PIN** and/or add **Google**. Access → Applications → Add → Self-hosted, name "Studio", session 24 h. Add these destinations on `ahnafakil.com`: paths `studio`, `studio/*`, `admin`, `admin/*`, `api/studio/*`. Policy: Allow, Include → Emails → `ahnaf2518akil@gmail.com`. Copy the **Application Audience (AUD) tag** → `CF_ACCESS_AUD`, and the team domain (`<team>.cloudflareaccess.com`) → `CF_ACCESS_TEAM_DOMAIN`.
5. **Email Routing + verify the Gmail destination.** Zone → Email → Email Routing → enable (adds MX/SPF records) → Destination addresses → add `ahnaf2518akil@gmail.com` and click the link in the verification email. Workers can only send to verified destinations. Contact emails come from `contact@ahnafakil.com` (change `NOTIFY_FROM` in `workers/jobs/wrangler.toml` for another address on the domain).
6. **GitHub OAuth app (for `/admin/`).** github.com → Settings → Developer settings → OAuth Apps → New. Homepage `https://ahnafakil.com`, callback `https://ahnafakil.com/api/callback`. Copy the Client ID and generate a secret → `GITHUB_OAUTH_CLIENT_ID` / `GITHUB_OAUTH_CLIENT_SECRET`.
7. **Fine-grained `GITHUB_TOKEN` (for Studio → Compose).** github.com → Settings → Developer settings → Fine-grained tokens → only `ahnafakil/Ahnaf-Akil`, permission **Contents: Read and write**, nothing else. Set an expiry and a reminder to renew it.
8. **Deploy the uptime Worker.** `cd workers/jobs && npx wrangler deploy`. This creates `ahnafakil-jobs` with the `*/15 * * * *` cron, the D1 binding and the `send_email` binding locked to `ahnaf2518akil@gmail.com`. It has no public URL; Pages reaches it through the `MAILER` service binding. Deploy it **before** Pages redeploys, so the binding resolves.
9. **Set every env var** (Pages → Settings → Variables and Secrets, Production; mark secrets as *Secret*), then **Retry deployment** so the Functions pick them up. See the table below. Cloudflare API token for Health: My Profile → API Tokens → Create → Custom → Account · **Cloudflare Pages · Read** only.
10. **Disable GitHub Pages.** Repo → Settings → Pages → Source: None. Delete the old `CNAME` file if it is still there, so GitHub stops claiming the domain.

After launch: send a test message from `/contact/`, post a test Thought from `/studio/`, and check that Health shows uptime rows after 15 minutes. Submit `https://ahnafakil.com/sitemap.xml` in Google Search Console. Set `SITE_URL` (build var) only if the production URL ever differs from `https://ahnafakil.com`.

### Environment variables and bindings

| Where | Name | Kind | Value / purpose |
|---|---|---|---|
| Pages | `DB` | D1 binding | database `ahnafakil` (page views, messages, rate limits, uptime, SSL) |
| Pages | `MAILER` | Service binding | Worker `ahnafakil-jobs` (Pages Functions can't hold `send_email` themselves) |
| Pages | `CF_ACCESS_TEAM_DOMAIN` | secret | `<team>.cloudflareaccess.com` |
| Pages | `CF_ACCESS_AUD` | secret | Access application AUD tag |
| Pages | `STUDIO_ALLOWED_EMAILS` | var | `ahnaf2518akil@gmail.com` (comma-separated; second lock after Access) |
| Pages | `GITHUB_TOKEN` | secret | fine-grained token, Contents R/W on this repo only |
| Pages | `GITHUB_REPO` / `GITHUB_BRANCH` | var | `ahnafakil/Ahnaf-Akil` / `main` |
| Pages | `GITHUB_OAUTH_CLIENT_ID` / `GITHUB_OAUTH_CLIENT_SECRET` | secret | Decap CMS login |
| Pages | `CF_API_TOKEN` | secret | Account · Cloudflare Pages · Read (Health → deploys) |
| Pages | `CF_ACCOUNT_ID` | secret | account ID (dashboard sidebar) |
| Pages | `CF_PAGES_PROJECT` | var | `ahnafakil` |
| Pages | `RATE_SALT` | secret | any long random string (hashes visitor IPs for the contact rate limit) |
| Pages (build) | `NODE_VERSION`, optional `SITE_URL` | build var | `20`; site URL override |
| jobs Worker | `DB` | D1 binding | same database |
| jobs Worker | `EMAIL` | send_email binding | `destination_address = ahnaf2518akil@gmail.com` (verified in step 5) |
| jobs Worker | `UPTIME_URL`, `NOTIFY_TO`, `NOTIFY_FROM` | var | `https://ahnafakil.com/`, the Gmail address, `contact@ahnafakil.com` |
| jobs Worker | optional `SSL_DOMAIN` | var | domain for the SSL expiry check (default: host of `UPTIME_URL`) |

The vars are already in the two `wrangler.toml` files; only the secrets need typing in. The local-test overrides (`CF_ACCESS_CERTS_URL`, `GITHUB_API_BASE`, `GITHUB_OAUTH_BASE`, `CF_API_BASE`, `SSL_CHECK_URL`) must stay unset in production.

### Free-plan limits that matter

- **Pages builds: 500/month.** Every Compose post is exactly one commit, so one build. Decap CMS also makes one commit per save.
- **Workers CPU: 10 ms per request.** Photo posts upload each photo in its own request (`publish/image`, ≤ 2 MB per photo; the browser shrinks them to about 1 MB). The final `publish` call only sends the blob IDs. Measured locally in Node: about 3 ms CPU for a 1 MB photo upload, about 4.5 ms for 1.4 MB, and about 1 ms for the publish call. One 5.3 MB request carrying every photo measured 8–35 ms, which is why uploads are split.
- **Workers: 100k requests/day**, **D1: 5 M rows read / 100k rows written per day**. The hit counter writes one row per page view; the contact form is capped at 100 messages/day and 5 per visitor per hour.
- **Email:** Workers can only send to verified Email Routing destinations, which is why contact emails only go to the Gmail address.

## Studio (private dashboard)

`/studio/` is an owner-only dashboard: **Overview**, **Compose** (post a Thought, Blog post or Photo), **Posts** (published/drafts), **Messages** (contact form), **Stats** (page views) and **Health** (deploys, SSL, uptime). `/studio/` and `/admin/` link to each other.

- **Sign-in: Cloudflare Access.** `/studio*`, `/admin*` and `/api/studio/*` sit behind an Access app. Cloudflare emails a one-time code to `ahnaf2518akil@gmail.com` (or you use Google). Every `/api/studio/*` call also checks the `Cf-Access-Jwt-Assertion` header itself: RS256 signature against the team's JWKS, issuer, audience (`CF_ACCESS_AUD`), expiry, and the email against `STUDIO_ALLOWED_EMAILS`. Missing or invalid → `401`, wrong email → `403`. "Sign out" goes to `/cdn-cgi/access/logout`.
- **Secrets stay on the server:** `GITHUB_TOKEN`, `CF_API_TOKEN` etc. are only read inside Functions and never sent to the browser.
- **Visitor stats:** public pages send a tiny beacon (`POST /api/hit`) that adds 1 to a daily per-page counter in D1. No cookies, no IP/user-agent stored, skipped for Do Not Track / Global Privacy Control and bots, only counts our own page paths (max 200 paths/day).
- **Uptime + SSL:** the `ahnafakil-jobs` Worker runs every 15 min, requests `UPTIME_URL` and stores up/down + response time in D1 for 35 days. Every 12 h it also looks up the current certificate's expiry (Certificate Transparency via crt.sh) and stores it.
- **Messages:** the contact form posts to `/api/contact` (honeypot kept, rate-limited), which saves to D1 and asks the jobs Worker to email `ahnaf2518akil@gmail.com` (Reply-To = the visitor). Read/unread is a D1 column. Visitor IPs are never stored (only a salted daily hash for the rate limit, deleted after a day).
- **Health:** deploys come from the Cloudflare Pages API (read-only token); uptime and SSL come from D1.
- **Posts list:** generated at build time from `src/posts/*.md` (including drafts), so it updates after each deploy.

### Compose: Thoughts, blog posts and photos

**Compose** has three modes; **Thought** is the default, so a short untitled note lands in `/thoughts/`. A blog post needs a title (the form points you to Thought otherwise).

- **Thought** → `src/thoughts/<date>-<time>-<words>.md` (text, optional "style as a quote" + attribution) → page at `/thoughts/<time>-<words>/`.
- **Blog post** → `src/posts/<date>-<title>.md` (title, summary, tags, Markdown body, optional draft). For cover images use the full CMS.
- **Photo** → one or more images + caption → `src/photos/images/…jpg` + `src/photos/<date>-<time>.md`. The browser resizes each picture to ≤2000 px JPEG and drops EXIF/location data, then uploads the photos one at a time (≤ 2 MB each, 4 MB per post). The build then makes 400/800/1600 px WebP copies; the originals in `src/photos/images/` are never published.
- **How it saves:** each photo goes to `POST /api/studio/publish/image`, which stores it as a GitHub blob (no commit yet). Then `POST /api/studio/publish` commits all files in **one commit** using the Git Data API, so a 6-photo post triggers a single Pages build; the new content is live about a minute later. Needs `GITHUB_TOKEN` (fine-grained, *Contents: Read and write* on this repo only), `GITHUB_REPO`, optional `GITHUB_BRANCH` (default `main`). Until they are set, Compose shows a setup card and the Post button is disabled.
- The same three kinds of content are also editable in the CMS (`/admin/`): **Blog posts**, **Thoughts**, **Photos**.

### Run and test locally

- Static preview with sample data: serve `_site/` and open `/studio/?demo=1` (a yellow "Preview data" banner shows; nothing real is shown).
- Full local stack: `cp .dev.vars.example .dev.vars`, `npm run db:migrate:local`, then in three terminals `npm run mock`, `npm run dev:jobs` and `npm run dev` → http://localhost:8788. Locally there is no Access in front, so call `/api/studio/*` with a `cf-access-jwt-assertion` header minted by `curl 'http://localhost:9100/__mock/token?email=ahnaf2518akil@gmail.com&aud=test-aud&iss=https://test.cloudflareaccess.com'`. Trigger the cron with `curl 'http://localhost:8789/__scheduled?cron=*/15+*+*+*+*'`. Emails are simulated (wrangler logs them).
- **End-to-end test:** `npm run build && npm run test:e2e`. It starts all three processes on a fresh local D1 and checks the hit counter, contact form (D1 + email + honeypot + rate limit), Access JWT rejection/acceptance, Studio data routes, one-commit publishing of a thought, post and photo against the GitHub stand-in, the 4 MB photo limit, the uptime cron + Health, and the Decap OAuth flow. Logs: `/tmp/ahnafakil-e2e/`.
- Links/meta: `python3 tools/check-site.py http://localhost:8788`.

## Design notes

- Palette: Charcoal Silk `#3F3F44` and Vanilla Bean `#F5F1E8`. Vanilla is the page background; charcoal is text, buttons, the active nav pill, the footer and other dark sections. Borders, muted text, cards and hover states are tints and shades of those two only (no third brand hue). Studio keeps muted green / red / gold only for status (live, failed, preview).
- Fonts: Playfair Display (headings — a sturdy didone at 500/600 and 600 italic, chosen over Bodoni Moda so hairlines stay readable on screen) + Jost (body and UI at 400/500/600). Body is 18px on desktop and 17px on mobile, with line-height 1.65. Nav, buttons, meta, tags and footer text are at least 15px and weight 500. Body text is charcoal `#2F2F33`; muted text is no lighter than `#4A4A4E`.
- A small four-point sparkle (inline SVG) sits next to the site wordmark, the home-page headline, and the Studio wordmark.
- All text/background pairs are WCAG AA (≥ 4.5:1); the exact ratios are in the comments at the top of `main.css`. axe-core reports no violations on any page.
- No JavaScript is needed for any content. The only script on public pages is the page-view beacon.
- Headshot: `akil-400/640/960.webp` (14–58 KB) with a 51 KB JPEG fallback, served via `<picture srcset>`.

## Supabase

This repo does not use Supabase (no client code, keys or config anywhere, including git history). If a Supabase project exists, it is not wired into this code.
