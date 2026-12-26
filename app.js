"use strict";

/* Personal APK Platform
   Plain HTML/CSS/JS. App data lives in apps.json; release data (version,
   size, date, changelog, SHA-256, download count) comes live from the
   GitHub Releases API. All text from apps.json and GitHub is inserted with
   textContent (never innerHTML), so markup in that data cannot run. */

const CACHE_TTL_MS = 5 * 60 * 1000; // cache GitHub results briefly, in memory only
const MAX_RELEASE_PAGES = 10; // 100 releases per page
const MAX_CHANGELOG_ENTRIES = 10;

const state = {
  site: {},
  apps: [],
  currentDetailId: null,
  detailRequestToken: 0,
};
const releaseCache = new Map(); // "repo|pattern" -> { expiresAt, promise }

/* ---------------- Pure helpers (also unit-testable) ---------------- */

function normalizeRepo(value) {
  if (typeof value !== "string") return "";
  let repo = value.trim();
  repo = repo.replace(/^https?:\/\/(www\.)?github\.com\//i, "");
  repo = repo.replace(/\.git$/i, "").replace(/\/+$/, "");
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(repo)) return "";
  if (repo.includes("..")) return "";
  return repo;
}

function releasesPageUrl(repo) {
  return repo ? "https://github.com/" + repo + "/releases" : "";
}

function globToRegExp(pattern) {
  const source = String(pattern || "*.apk")
    .split("")
    .map((ch) => {
      if (ch === "*") return ".*";
      if (ch === "?") return ".";
      return ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("");
  return new RegExp("^" + source + "$", "i");
}

function pickAsset(release, pattern) {
  const assets = Array.isArray(release && release.assets) ? release.assets : [];
  const matcher = globToRegExp(pattern);
  const matches = assets.filter(
    (asset) => asset && typeof asset.name === "string" && matcher.test(asset.name)
  );
  const rank = (name) => {
    const n = name.toLowerCase();
    if (n.includes("universal")) return 0;
    if (/(split|config\.|dpi|arm64|armeabi|x86)/.test(n)) return 2;
    return 1;
  };
  matches.sort(
    (a, b) =>
      rank(a.name) - rank(b.name) ||
      a.name.length - b.name.length ||
      a.name.localeCompare(b.name)
  );
  return matches[0] || null;
}

function summarizeReleases(releases, pattern) {
  const published = (Array.isArray(releases) ? releases : [])
    .filter((release) => release && !release.draft && !release.prerelease)
    .map((release) => ({ release, asset: pickAsset(release, pattern) }))
    .filter((entry) => entry.asset && safeGithubUrl(entry.asset.browser_download_url))
    .sort((a, b) => String(b.release.published_at || "").localeCompare(String(a.release.published_at || "")));

  if (published.length === 0) return null;

  const latest = published[0];
  const totalDownloads = published.reduce(
    (sum, entry) => sum + (Number.isFinite(entry.asset.download_count) ? entry.asset.download_count : 0),
    0
  );

  return {
    version: String(latest.release.tag_name || latest.release.name || ""),
    sizeBytes: Number.isFinite(latest.asset.size) ? latest.asset.size : null,
    publishedAt: latest.release.published_at || latest.asset.updated_at || "",
    fileName: String(latest.asset.name || ""),
    downloadUrl: safeGithubUrl(latest.asset.browser_download_url),
    releaseUrl: safeGithubUrl(latest.release.html_url),
    sha256: parseSha256(latest.asset.digest),
    totalDownloads,
    changelog: published.slice(0, MAX_CHANGELOG_ENTRIES).map((entry) => ({
      version: String(entry.release.tag_name || entry.release.name || ""),
      publishedAt: entry.release.published_at || "",
      body: cleanReleaseNotes(entry.release.body),
    })),
  };
}

function cleanReleaseNotes(body) {
  if (typeof body !== "string") return "";
  const cleaned = body
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) =>
      line
        .replace(/^#{1,6}\s+/, "")
        .replace(/^\s*[-*+]\s+/, "• ")
        .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/__([^_]+)__/g, "$1")
        .replace(/`([^`]+)`/g, "$1")
        .trimEnd()
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned.length > 3000 ? cleaned.slice(0, 3000).trimEnd() + "\n…" : cleaned;
}

function parseSha256(digest) {
  if (typeof digest !== "string") return "";
  const hex = digest.trim().replace(/^sha256:/i, "");
  return /^[a-f0-9]{64}$/i.test(hex) ? hex.toLowerCase() : "";
}

function safeGithubUrl(value) {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "github.com" ? url.href : "";
  } catch {
    return "";
  }
}

function safeHttpsUrl(value) {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

function safeImageSrc(value) {
  if (typeof value !== "string") return "";
  const src = value.trim();
  if (!src) return "";
  if (/^https:\/\//i.test(src)) return safeHttpsUrl(src);
  // Local relative path only: no scheme, no protocol-relative URL, no ".." hops.
  if (/^[A-Za-z0-9._~/-]+$/.test(src) && !src.startsWith("/") && !src.split("/").includes("..")) {
    return src;
  }
  return "";
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return bytes + " B";
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = units[0];
  for (let i = 1; i < units.length && value >= 1024; i += 1) {
    value /= 1024;
    unit = units[i];
  }
  return (value >= 100 ? value.toFixed(0) : value.toFixed(1)) + " " + unit;
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(date);
}

function formatCount(value) {
  return new Intl.NumberFormat(undefined).format(value);
}

/* ---------------- GitHub Releases API ---------------- */

async function fetchAllReleases(repo) {
  const releases = [];
  for (let page = 1; page <= MAX_RELEASE_PAGES; page += 1) {
    const url =
      "https://api.github.com/repos/" + repo + "/releases?per_page=100&page=" + page;
    const response = await fetch(url, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!response.ok) {
      const error = new Error("GitHub API returned " + response.status);
      error.status = response.status;
      throw error;
    }
    const batch = await response.json();
    if (!Array.isArray(batch)) throw new Error("Unexpected GitHub API response");
    releases.push(...batch);
    if (batch.length < 100) break;
  }
  return releases;
}

function appRepo(app) {
  return normalizeRepo(app.githubRepo) || normalizeRepo(state.site.githubRepo);
}

/* Returns one of:
   { status: "ok", repo, summary }
   { status: "empty", repo }        repo set, but no published APK release
   { status: "error", repo }        API failed -> link to releases page, hide count
   { status: "unconfigured", repo: "" } */
function getReleaseInfo(app) {
  const repo = appRepo(app);
  if (!repo) return Promise.resolve({ status: "unconfigured", repo: "" });

  const pattern = app.apkFileNamePattern || "*.apk";
  const key = repo + "|" + pattern;
  const cached = releaseCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.promise;

  const promise = fetchAllReleases(repo)
    .then((releases) => {
      const summary = summarizeReleases(releases, pattern);
      return summary ? { status: "ok", repo, summary } : { status: "empty", repo };
    })
    .catch((error) => {
      releaseCache.delete(key); // let the next visit retry
      // 404 = the repo does not exist (yet). Linking to its releases page
      // would send visitors to a GitHub 404, so report it separately.
      if (error && error.status === 404) return { status: "notfound", repo };
      return { status: "error", repo };
    });

  releaseCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, promise });
  return promise;
}

/* ---------------- DOM helpers ---------------- */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function svgIcon(paths, viewBox) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", viewBox || "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  paths.forEach((d) => {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  });
  return svg;
}

const DOWNLOAD_ICON = ["M4 16v1a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-1", "m7 10 5 5 5-5", "M12 15V3"];
const GLOBE_ICON = [
  "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z",
  "M2 12h20",
  "M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z",
];

function appIconNode(app) {
  const wrap = el("div", "app-icon");
  const src = safeImageSrc(app.icon);
  if (src) {
    const img = document.createElement("img");
    img.src = src;
    img.alt = "";
    img.loading = "lazy";
    img.addEventListener("error", () => {
      img.remove();
      wrap.appendChild(svgIcon(GLOBE_ICON));
    });
    wrap.appendChild(img);
  } else {
    wrap.appendChild(svgIcon(GLOBE_ICON));
  }
  return wrap;
}

let toastTimer = null;
function showToast(title, subtitle) {
  const toast = document.getElementById("toast");
  document.getElementById("toast-title").textContent = title;
  document.getElementById("toast-subtitle").textContent = subtitle || "";
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 3000);
}

/* Point a download anchor at the right place for each release state.
   Returns a short note to show near the button ("" when none is needed). */
function applyDownloadState(anchor, labelNode, app, info) {
  anchor.removeAttribute("aria-disabled");
  anchor.removeAttribute("download");
  anchor.removeAttribute("target");

  if (info.status === "ok" && info.summary.downloadUrl) {
    anchor.href = info.summary.downloadUrl;
    anchor.rel = "noopener";
    labelNode.textContent = "Download APK";
    anchor.onclick = () =>
      showToast("Download started", info.summary.fileName || app.name);
    return "";
  }

  if (info.status === "unconfigured" || info.status === "notfound") {
    anchor.href = "#/about";
    labelNode.textContent = "Download APK";
    anchor.setAttribute("aria-disabled", "true");
    anchor.onclick = (event) => {
      event.preventDefault();
      showToast("Downloads are not set up yet", "Add your GitHub repo in apps.json.");
    };
    return info.status === "notfound"
      ? "Downloads are not live yet — the GitHub repo " + info.repo + " does not exist yet. Create it (public) and publish a release with the APK attached."
      : "Downloads are not set up yet — add your GitHub repo in apps.json (see README).";
  }

  // API failed, or no published APK release yet: send people to GitHub.
  anchor.href = releasesPageUrl(info.repo);
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  labelNode.textContent = "Get it on GitHub";
  anchor.onclick = () =>
    showToast("Opening GitHub Releases", "Download the latest APK there.");
  return info.status === "error"
    ? "Could not load release details from GitHub right now, so this opens the releases page instead."
    : "No published APK release found yet — this opens the GitHub releases page.";
}

/* ---------------- Site chrome (name, about, contact) ---------------- */

function platformName() {
  return String(state.site.platformName || "").trim() || "Personal APK Platform";
}
function developerName() {
  return String(state.site.developerName || "").trim() || "Independent Developer";
}

function applySite() {
  document.getElementById("platform-name").textContent = platformName();
  document.getElementById("footer-year").textContent = String(new Date().getFullYear());
  document.getElementById("footer-copy").textContent =
    "© " + new Date().getFullYear() + " " + platformName() + ". Built by " + developerName() + ".";
  document.getElementById("about-name").textContent = developerName();
  const bio = String(state.site.developerBio || "").trim();
  if (bio) document.getElementById("about-bio").textContent = bio;

  const links = document.getElementById("contact-links");
  links.textContent = "";
  const email = String(state.site.email || "").trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    const a = el("a", "btn btn-primary", email);
    a.href = "mailto:" + email;
    links.appendChild(a);
  }
  const repo = normalizeRepo(state.site.githubRepo);
  const githubUrl =
    safeGithubUrl(state.site.githubUrl) ||
    (repo ? "https://github.com/" + repo : "");
  if (githubUrl) {
    const a = el("a", "btn btn-secondary", "GitHub");
    a.href = githubUrl;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    links.appendChild(a);
  }
  const socialUrl = safeHttpsUrl(state.site.socialUrl);
  if (socialUrl) {
    const label = String(state.site.socialLabel || "Telegram / X").trim() || "Telegram / X";
    const a = el("a", "btn btn-secondary", label);
    a.href = socialUrl;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    links.appendChild(a);
  }
  document.getElementById("contact-card").hidden = links.childElementCount === 0;
}

/* ---------------- Home ---------------- */

function downloadButton(app, primary) {
  const anchor = el("a", primary ? "btn btn-primary" : "btn btn-secondary");
  anchor.appendChild(svgIcon(DOWNLOAD_ICON));
  const label = el("span", "", "Download APK");
  anchor.appendChild(label);
  anchor.href = releasesPageUrl(appRepo(app)) || "#/about";
  anchor.setAttribute("aria-disabled", "true");
  anchor.onclick = (event) => event.preventDefault();
  getReleaseInfo(app).then((info) => {
    if (anchor.isConnected) applyDownloadState(anchor, label, app, info);
  });
  return anchor;
}

function versionPill(app) {
  const pill = el("span", "pill", "Checking latest release…");
  getReleaseInfo(app).then((info) => {
    if (!pill.isConnected) return;
    if (info.status === "ok" && info.summary.version) {
      pill.textContent = info.summary.version;
    } else if (info.status === "empty") {
      pill.textContent = "No release yet";
    } else if (info.status === "error") {
      pill.textContent = "Release info unavailable";
    } else {
      pill.textContent = "Coming soon";
    }
  });
  return pill;
}

function renderFeatured(app) {
  const section = document.getElementById("featured-section");
  const host = document.getElementById("featured-app");
  host.textContent = "";
  if (!app) {
    section.hidden = true;
    return;
  }
  section.hidden = false;

  const card = el("article", "card featured-card");
  const main = el("div", "featured-main");
  const icon = appIconNode(app);
  icon.classList.add("app-icon-large");
  main.appendChild(icon);

  const text = el("div", "featured-text");
  const pills = el("div", "pill-row");
  pills.appendChild(el("span", "pill pill-accent", "Featured"));
  pills.appendChild(versionPill(app));
  text.appendChild(pills);
  text.appendChild(el("h3", "", app.name));
  text.appendChild(el("p", "muted body-copy", app.shortDescription));
  main.appendChild(text);
  card.appendChild(main);

  const actions = el("div", "featured-actions");
  const details = el("a", "btn btn-secondary", "View Details");
  details.href = "#/app/" + encodeURIComponent(app.id);
  actions.appendChild(details);
  actions.appendChild(downloadButton(app, true));
  card.appendChild(actions);
  host.appendChild(card);
}

function renderApps(list, searching) {
  const grid = document.getElementById("apps-grid");
  const noResults = document.getElementById("no-results");
  const featured = searching ? null : state.apps.find((app) => app.featured) || state.apps[0];
  // The featured app already has its own spotlight card; listing it again
  // under All Apps just duplicates it (very visible with a single app).
  const gridList = featured ? list.filter((app) => app.id !== featured.id) : list;
  document.getElementById("apps-count").textContent =
    gridList.length + (gridList.length === 1 ? " app" : " apps");
  document.getElementById("all-apps-section").hidden =
    !searching && gridList.length === 0;

  renderFeatured(featured);
  list = gridList;

  grid.textContent = "";
  noResults.hidden = list.length !== 0;

  list.forEach((app) => {
    const card = el("article", "app-card");
    const top = el("div", "app-card-top");
    const head = el("div", "app-card-head");
    head.appendChild(appIconNode(app));
    head.appendChild(versionPill(app));
    top.appendChild(head);

    const titleWrap = el("div");
    const heading = el("h3");
    const link = el("a", "", app.name);
    link.href = "#/app/" + encodeURIComponent(app.id);
    heading.appendChild(link);
    titleWrap.appendChild(heading);
    titleWrap.appendChild(el("p", "muted body-copy", app.shortDescription));
    top.appendChild(titleWrap);
    card.appendChild(top);
    card.appendChild(downloadButton(app, false));
    grid.appendChild(card);
  });
}

function currentFilter() {
  return document.getElementById("search-input").value.trim().toLowerCase();
}

function applySearch() {
  const query = currentFilter();
  const list = state.apps.filter(
    (app) =>
      !query ||
      app.name.toLowerCase().includes(query) ||
      app.shortDescription.toLowerCase().includes(query) ||
      app.category.toLowerCase().includes(query)
  );
  renderApps(list, Boolean(query));
}

/* ---------------- App detail ---------------- */

function renderDetail(app) {
  state.currentDetailId = app.id;
  const token = ++state.detailRequestToken;

  const iconHost = document.getElementById("detail-icon");
  iconHost.textContent = "";
  const icon = appIconNode(app);
  icon.classList.add("app-icon-large");
  // Reuse the header slot's sizing: move the built icon's children over.
  iconHost.appendChild(icon);
  iconHost.classList.remove("app-icon", "app-icon-large");

  document.getElementById("detail-category").textContent = app.category || "Android App";
  document.getElementById("detail-name").textContent = app.name;
  document.getElementById("detail-developer").textContent = developerName();
  document.getElementById("detail-description").textContent =
    app.fullDescription || app.shortDescription || "";
  const featureList = document.getElementById("detail-features");
  featureList.textContent = "";
  (app.features || []).forEach((feature) => {
    featureList.appendChild(el("li", "", feature));
  });
  featureList.hidden = !(app.features && app.features.length);
  document.getElementById("detail-android").textContent = app.androidRequirement || "—";
  document.getElementById("detail-version").textContent = "—";
  document.getElementById("detail-size").textContent = "—";
  document.getElementById("detail-updated").textContent = "—";
  document.getElementById("detail-meta").hidden = true;
  document.getElementById("changelog-section").hidden = true;
  const note = document.getElementById("detail-release-note");
  note.hidden = true;
  note.textContent = "";

  const screenshots = (app.screenshots || []).map(safeImageSrc).filter(Boolean);
  const shotsHost = document.getElementById("detail-screenshots");
  shotsHost.textContent = "";
  screenshots.forEach((src, index) => {
    const img = document.createElement("img");
    img.src = src;
    img.alt = app.name + " screenshot " + (index + 1);
    img.loading = "lazy";
    shotsHost.appendChild(img);
  });
  document.getElementById("screenshots-section").hidden = screenshots.length === 0;

  const anchor = document.getElementById("detail-download");
  const label = document.getElementById("detail-download-label");
  label.textContent = "Download APK";
  anchor.href = releasesPageUrl(appRepo(app)) || "#/about";
  anchor.setAttribute("aria-disabled", "true");
  anchor.onclick = (event) => event.preventDefault();
  const retry = document.getElementById("detail-retry");
  retry.hidden = true;
  retry.onclick = () => {
    releaseCache.delete(appRepo(app) + "|" + (app.apkFileNamePattern || "*.apk"));
    renderDetail(app);
  };

  getReleaseInfo(app).then((info) => {
    if (token !== state.detailRequestToken || state.currentDetailId !== app.id) return;

    const message = applyDownloadState(anchor, label, app, info);
    if (message) {
      note.textContent = message;
      note.hidden = false;
    }
    document.getElementById("detail-retry").hidden = info.status !== "error";
    if (info.status !== "ok") return; // count + changelog stay hidden on failure

    const summary = info.summary;
    document.getElementById("detail-version").textContent = summary.version || "—";
    document.getElementById("detail-size").textContent = formatBytes(summary.sizeBytes);
    document.getElementById("detail-updated").textContent = formatDate(summary.publishedAt);

    const meta = document.getElementById("detail-meta");
    const downloadsRow = document.getElementById("detail-downloads-row");
    document.getElementById("detail-downloads").textContent = formatCount(summary.totalDownloads);
    downloadsRow.hidden = false;

    const shaRow = document.getElementById("detail-sha-row");
    if (summary.sha256) {
      document.getElementById("detail-sha").textContent = summary.sha256;
      shaRow.hidden = false;
      document.getElementById("copy-sha").onclick = async () => {
        try {
          await navigator.clipboard.writeText(summary.sha256);
          showToast("SHA-256 copied", summary.fileName || app.name);
        } catch {
          showToast("Copy failed", "Select the hash and copy it manually.");
        }
      };
    } else {
      shaRow.hidden = true;
    }

    const releaseRow = document.getElementById("detail-release-row");
    if (summary.releaseUrl) {
      document.getElementById("detail-release-link").href = summary.releaseUrl;
      releaseRow.hidden = false;
    } else {
      releaseRow.hidden = true;
    }
    meta.hidden = false;

    const changelogHost = document.getElementById("detail-changelog");
    changelogHost.textContent = "";
    summary.changelog.forEach((entry) => {
      const item = el("div", "changelog-entry");
      const head = el("div", "changelog-head");
      head.appendChild(el("span", "changelog-version", entry.version || "Release"));
      if (entry.publishedAt) {
        head.appendChild(el("span", "changelog-date", "· " + formatDate(entry.publishedAt)));
      }
      item.appendChild(head);
      item.appendChild(
        el("p", "changelog-body", entry.body || "No release notes for this version.")
      );
      changelogHost.appendChild(item);
    });
    document.getElementById("changelog-section").hidden = summary.changelog.length === 0;
  });
}

/* ---------------- Routing (hash URLs, back button works) ---------------- */

function parseRoute() {
  const hash = window.location.hash || "#/";
  const path = hash.replace(/^#\/?/, "").replace(/\/$/, "");
  if (path === "" || path === "home") return { view: "home" };
  if (path === "install") return { view: "install" };
  if (path === "about") return { view: "about" };
  const match = path.match(/^app\/([A-Za-z0-9_-]+)$/);
  if (match) return { view: "detail", appId: decodeURIComponent(match[1]) };
  return { view: "not-found" };
}

function showView(view) {
  ["home", "detail", "install", "about", "not-found"].forEach((name) => {
    document.getElementById("view-" + name).hidden = name !== view;
  });
  const activeNav = view === "detail" ? "home" : view;
  document.querySelectorAll("[data-nav]").forEach((link) => {
    const isActive = link.dataset.nav === activeNav;
    link.classList.toggle("active", isActive);
    if (isActive) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}

function route() {
  const { view, appId } = parseRoute();
  if (view === "detail") {
    const app = state.apps.find((candidate) => candidate.id === appId);
    if (!app) {
      showView("not-found");
      document.title = "Not found — " + platformName();
    } else {
      renderDetail(app);
      showView("detail");
      document.title = app.name + " — " + platformName();
    }
  } else {
    state.currentDetailId = null;
    showView(view);
    document.title =
      view === "install"
        ? "How to Install — " + platformName()
        : view === "about"
          ? "About — " + platformName()
          : platformName();
  }
  window.scrollTo({ top: 0 });
}

/* ---------------- Load apps.json ---------------- */

function sanitizeApp(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id || "").trim();
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return null;
  return {
    id,
    name: String(raw.name || id),
    category: String(raw.category || ""),
    shortDescription: String(raw.shortDescription || ""),
    fullDescription: String(raw.fullDescription || ""),
    icon: String(raw.icon || ""),
    screenshots: Array.isArray(raw.screenshots) ? raw.screenshots.map(String) : [],
    githubRepo: String(raw.githubRepo || ""),
    apkFileNamePattern: String(raw.apkFileNamePattern || "*.apk"),
    androidRequirement: String(raw.androidRequirement || ""),
    featured: Boolean(raw.featured),
    features: Array.isArray(raw.features) ? raw.features.map(String).filter(Boolean) : [],
  };
}

async function init() {
  document.getElementById("search-input").addEventListener("input", applySearch);
  document.getElementById("clear-search").addEventListener("click", () => {
    const input = document.getElementById("search-input");
    input.value = "";
    applySearch();
    input.focus();
  });
  window.addEventListener("hashchange", route);

  try {
    const response = await fetch("apps.json", { cache: "no-store" });
    if (!response.ok) throw new Error("apps.json returned " + response.status);
    const data = await response.json();
    state.site = data && typeof data.site === "object" && data.site ? data.site : {};
    const seen = new Set();
    state.apps = (Array.isArray(data && data.apps) ? data.apps : [])
      .map(sanitizeApp)
      .filter((app) => app && !seen.has(app.id) && seen.add(app.id));
  } catch {
    const error = document.getElementById("load-error");
    error.textContent =
      "Could not load apps.json. If you opened this file directly from disk, serve the folder instead (see README) — browsers block local JSON fetches.";
    error.hidden = false;
  }

  applySite();
  applySearch();
  route();
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    normalizeRepo,
    globToRegExp,
    pickAsset,
    summarizeReleases,
    parseSha256,
    cleanReleaseNotes,
    safeGithubUrl,
    safeImageSrc,
    formatBytes,
  };
}
