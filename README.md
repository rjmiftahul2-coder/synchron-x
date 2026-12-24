# Synchron X — Personal APK Platform

A plain HTML, CSS and JavaScript APK download website. No build step, no
framework, no login, no database, no cookies, no analytics, no ads and no
tracking. App listings live in `apps.json`; the real download link, version,
file size, release date, changelog, SHA-256 digest and download count are
read live from the GitHub Releases API.

Screens: Home (`#/`), App detail (`#/app/proxybrowser`), How to Install
(`#/install`) and About (`#/about`). Hash URLs mean every app has its own
shareable link and the browser back button works.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | The four screens |
| `styles.css` | All styling (local file, system fonts, no CDN) |
| `app.js` | Routing, search, rendering, GitHub Releases API |
| `apps.json` | **Your details and app listings — edit this one** |
| `assets/proxybrowser.svg` | ProxyBrowser icon (replace with your own if you like) |
| `vercel.json` | Security headers for Vercel (optional but recommended) |
| `README.md` | This file |

## 1. Fill in your details first

Open `apps.json` and fill in the `site` block:

```json
"site": {
  "platformName": "Your Platform Name",
  "developerName": "Your Name or Handle",
  "developerBio": "One or two sentences about you and your apps.",
  "email": "you@example.com",
  "githubRepo": "your-username/your-repo",
  "githubUrl": "https://github.com/your-username",
  "socialLabel": "Telegram",
  "socialUrl": "https://t.me/your-handle"
}
```

- `githubRepo` is `owner/repo` for the **public** GitHub repo that holds your
  APK releases. It is used for every app unless an app sets its own
  `githubRepo`. Until you fill this in, download buttons show a
  "not set up yet" message instead of a fake link.
- Leave `email` or `socialUrl` as `""` to hide that contact button.
- `githubUrl` is your GitHub profile link for the About page. Once
  `githubRepo` is set, the GitHub button points at the repo instead.
- `socialLabel` can be `"Telegram"`, `"X"`, or anything else.

## 2. Run it locally

Do **not** double-click `index.html` — browsers block loading `apps.json`
from disk. Serve the folder instead:

```bash
cd apk-platform-website
python3 -m http.server 8000
# open http://localhost:8000
```

(Any static server works, e.g. `npx serve .`.)

## 3. Deploy on Vercel

### Option A — Vercel dashboard (easiest)

1. Push this folder to a GitHub repository (it can be the same public repo
   that holds your APK releases, or a separate one).
2. Go to [vercel.com](https://vercel.com) → **Add New → Project** → import
   that repository.
3. Framework Preset: **Other**. Leave Build Command and Output Directory
   empty — there is no build step.
4. Click **Deploy**. Every later `git push` redeploys automatically.

If this site lives in a subfolder of a bigger repo, set **Root Directory**
to that subfolder in the import screen (or later in Project → Settings →
General).

### Option B — Vercel CLI

```bash
npm install -g vercel
cd apk-platform-website
vercel          # first run: link/create the project
vercel --prod   # deploy to production
```

### Option C — Drag and drop

Zip the **contents** of this folder and drop the zip onto
[vercel.com/new](https://vercel.com/new). (You will need to re-upload for
every change, so Option A is better long-term.)

## 4. Publish an APK release

The website never stores APKs itself — GitHub Releases does.

1. Build your signed release APK.
2. On GitHub, open your repo → **Releases** → **Draft a new release**.
3. **Choose a tag**, e.g. `v1.0.0` (create it on publish). The tag is shown
   on the site as the version, so keep it clean: `v1.0.0`, `v1.1.0`, …
4. **Release title**: anything, e.g. `ProxyBrowser v1.0.0`.
5. **Description**: write your changelog here. It appears word-for-word in
   the app's Changelog section, so plain lines or a simple list read best.
6. **Attach the `.apk` file** by dragging it into the release.
7. Leave **"Set as a pre-release" unchecked** (the site skips drafts and
   prereleases), then **Publish release**.

That is it — the site picks it up automatically. There is nothing to edit
in `apps.json` for a new version: version, size, date, changelog, SHA-256
digest and download count all come from GitHub. Results are cached in the
browser tab for 5 minutes, so give it a moment (or hard-refresh) after
publishing.

Notes:

- The **download count** is the sum of that app's APK downloads across all
  of its published releases.
- The **SHA-256** shown is the digest GitHub computes for the uploaded
  asset, so users can verify the file they downloaded.
- If the GitHub API cannot be reached, the site hides the download count
  and the download button links to your GitHub releases page instead.
- The API is used without a token (no secrets in the browser). GitHub
  allows 60 unauthenticated requests per hour per visitor IP; normal
  browsing uses one request per app per 5 minutes thanks to caching.

## 5. Add a new app

Add another object to the `apps` array in `apps.json`:

```json
{
  "id": "my-new-app",
  "name": "My New App",
  "category": "Tools",
  "shortDescription": "One or two lines shown on the home page card.",
  "fullDescription": "The full text for the app page.\n\nBlank lines make new paragraphs.",
  "icon": "assets/my-new-app.png",
  "screenshots": ["assets/my-new-app-1.png", "assets/my-new-app-2.png"],
  "githubRepo": "",
  "apkFileNamePattern": "MyNewApp*.apk",
  "androidRequirement": "Android 8.0+",
  "featured": false
}
```

Field guide:

- `id` — used in the URL (`#/app/my-new-app`). Lowercase letters, numbers,
  `-` and `_` only, and unique per app.
- `icon` / `screenshots` — paths to files in this project (put them in
  `assets/`) or full `https://` URLs. Use `"screenshots": []` to hide the
  screenshots section. Portrait screenshots look best.
- `githubRepo` — leave `""` to use the site-wide repo from step 1, or set
  `"owner/repo"` if this app's releases live in a different repo.
- `apkFileNamePattern` — which release asset counts as this app's APK.
  `*` matches anything, `?` matches one character. `"*.apk"` (the default)
  is fine when a repo holds one app. If several apps share one repo, give
  each a distinct pattern (e.g. `"ProxyBrowser*.apk"`,
  `"MyNewApp*.apk"`) and name your release files to match. If a release has
  several matching files, the first alphabetically is the download and its
  count is used.
- `androidRequirement` — shown as-is, e.g. `"Android 8.0+"`.
- `featured` — set `true` on one app to spotlight it on the home page.

Then publish that app's first release as in step 4.

## Privacy

We do not collect user data. Vercel and GitHub may keep their own server
logs.

There is no login, signup, database, cookies, analytics, ads or tracking in
this site. The only network requests are for the site's own files and the
GitHub Releases API (`api.github.com`); downloads are served by GitHub.

## Safety details

- All text from `apps.json` and from GitHub (release notes included) is
  inserted as plain text, never as HTML, so markup in that data cannot run
  on the page. Release-note links are shown as text, not clickable links.
- Download and release links are only accepted if they are `https://` URLs
  on `github.com`; icon/screenshot paths must be local relative paths or
  `https://` URLs.
- `vercel.json` adds a Content-Security-Policy and related headers. If you
  ever add an external script or font, you must update that policy too.

## Troubleshooting

- **"Could not load apps.json"** — you opened the file from disk; serve the
  folder (step 2) or deploy it (step 3).
- **Download button says "Get it on GitHub"** — the API could not be
  reached, or no published (non-draft, non-prerelease) release has an asset
  matching `apkFileNamePattern`. Check the release is published and the APK
  file name matches the pattern.
- **New release not showing** — wait out the 5-minute in-tab cache or
  hard-refresh.
- **Wrong version/size** — the site shows the newest published release with
  a matching APK, ordered by publish date. Check for an accidental newer
  release in the repo.
