"use strict";
/* Synchron X Admin — talks directly to the GitHub API from the browser.
   The token never leaves this device except to api.github.com /
   uploads.github.com. Listing data lives in apps.json in the website repo;
   APKs live in GitHub Releases, which the public site already reads. */

const $ = (id) => document.getElementById(id);
const state = {
  owner: "", repo: "", branch: "main", token: "",
  site: {}, apps: [], appsSha: null, selected: -1, busy: false,
};

function log(message, kind) {
  const li = document.createElement("li");
  li.textContent = message;
  if (kind) li.className = kind;
  $("log").prepend(li);
}
function setBusy(busy) {
  state.busy = busy;
  document.querySelectorAll("button").forEach((b) => { b.disabled = busy; });
}
function slugify(name) {
  return name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "app";
}
function b64encodeUtf8(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
}
function b64decodeUtf8(b64) {
  const bin = atob(b64.replace(/\s/g, ""));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
async function fileToB64(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

async function gh(path, options) {
  const opts = options || {};
  const res = await fetch("https://api.github.com" + path, {
    method: opts.method || "GET",
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": "Bearer " + state.token,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(opts.body ? { "Content-Type": "application/json" } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* keep null */ }
  if (!res.ok) {
    const msg = (data && data.message) || text || res.statusText;
    const err = new Error("GitHub API " + res.status + ": " + msg);
    err.status = res.status;
    throw err;
  }
  return data;
}
const repoPath = (ownerRepo) => "/repos/" + ownerRepo;
const siteRepo = () => state.owner + "/" + state.repo;

/* ---------------- Connect & load ---------------- */

async function connect() {
  state.owner = $("cfg-owner").value.trim();
  state.repo = $("cfg-repo").value.trim();
  state.branch = $("cfg-branch").value.trim() || "main";
  state.token = $("cfg-token").value.trim();
  if (!state.owner || !state.repo) throw new Error("Owner and repository are required.");
  if (!state.token) throw new Error("Paste your GitHub token first.");
  const me = await gh("/user");
  log("Connected to GitHub as " + me.login + ".", "ok");
  if ($("cfg-remember").checked) {
    localStorage.setItem("sx-admin", JSON.stringify({
      owner: state.owner, repo: state.repo, branch: state.branch, token: state.token,
    }));
  } else {
    sessionStorage.setItem("sx-admin", JSON.stringify({
      owner: state.owner, repo: state.repo, branch: state.branch, token: state.token,
    }));
    localStorage.removeItem("sx-admin");
  }
  await loadApps();
  $("workspace").hidden = false;
  $("logout-btn").hidden = false;
  const badge = $("conn-status");
  badge.textContent = "Connected: " + me.login;
  badge.classList.add("ok");
}

async function loadApps() {
  const data = await gh(repoPath(siteRepo()) + "/contents/apps.json?ref=" + encodeURIComponent(state.branch));
  state.appsSha = data.sha;
  const parsed = JSON.parse(b64decodeUtf8(data.content));
  state.site = parsed.site || {};
  state.apps = Array.isArray(parsed.apps) ? parsed.apps : [];
  state.selected = state.apps.length ? 0 : -1;
  renderAppList();
  fillForm();
  renderReleaseApps();
  log("Loaded " + state.apps.length + " app(s) from apps.json.", "ok");
}

function disconnect() {
  localStorage.removeItem("sx-admin");
  sessionStorage.removeItem("sx-admin");
  state.token = "";
  $("cfg-token").value = "";
  $("workspace").hidden = true;
  $("logout-btn").hidden = true;
  const badge = $("conn-status");
  badge.textContent = "Not connected";
  badge.classList.remove("ok");
  log("Disconnected. Token removed from this browser.");
}

/* ---------------- App list & form ---------------- */

function renderAppList() {
  const list = $("app-list");
  list.textContent = "";
  state.apps.forEach((app, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "app-item" + (i === state.selected ? " active" : "");
    const strong = document.createElement("strong");
    strong.textContent = app.name || app.id;
    const span = document.createElement("span");
    span.textContent = app.id + (app.featured ? " · featured" : "");
    btn.append(strong, span);
    btn.addEventListener("click", () => { saveFormToState(false); state.selected = i; renderAppList(); fillForm(); });
    list.appendChild(btn);
  });
  if (!state.apps.length) {
    const p = document.createElement("p");
    p.className = "muted small";
    p.textContent = "No apps yet. Add your first one.";
    list.appendChild(p);
  }
}

function fillForm() {
  const app = state.apps[state.selected] || {};
  $("f-name").value = app.name || "";
  $("f-id").value = app.id || "";
  $("f-category").value = app.category || "";
  $("f-android").value = app.androidRequirement || "";
  $("f-short").value = app.shortDescription || "";
  $("f-full").value = app.fullDescription || "";
  $("f-features").value = (app.features || []).join("\n");
  $("f-icon").value = app.icon || "";
  $("f-screenshots").value = (app.screenshots || []).join("\n");
  $("f-repo").value = app.githubRepo || "";
  $("f-pattern").value = app.apkFileNamePattern || "*.apk";
  $("f-featured").checked = Boolean(app.featured);
  $("r-app").value = String(state.selected);
  syncReleaseTitle();
}

function readForm() {
  const name = $("f-name").value.trim();
  const id = ($("f-id").value.trim() || slugify(name));
  if (!name) throw new Error("App name is required.");
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error("App ID may only contain letters, numbers, - and _.");
  const clash = state.apps.findIndex((a, i) => a.id === id && i !== state.selected);
  if (clash >= 0) throw new Error("Another app already uses ID “" + id + "”.");
  return {
    id, name,
    category: $("f-category").value.trim(),
    shortDescription: $("f-short").value.trim(),
    fullDescription: $("f-full").value.trim(),
    icon: $("f-icon").value.trim(),
    screenshots: $("f-screenshots").value.split("\n").map((s) => s.trim()).filter(Boolean),
    githubRepo: $("f-repo").value.trim(),
    apkFileNamePattern: $("f-pattern").value.trim() || "*.apk",
    androidRequirement: $("f-android").value.trim(),
    featured: $("f-featured").checked,
    features: $("f-features").value.split("\n").map((s) => s.trim()).filter(Boolean),
  };
}

function saveFormToState(announce) {
  if (state.selected < 0) return null;
  const app = readForm();
  if (app.featured) state.apps.forEach((a, i) => { if (i !== state.selected) a.featured = false; });
  state.apps[state.selected] = app;
  renderAppList();
  renderReleaseApps();
  if (announce) log("Saved “" + app.name + "” to the list (not published yet).", "ok");
  return app;
}

function addApp() {
  saveFormToState(false);
  state.apps.push({
    id: "new-app-" + (state.apps.length + 1), name: "New App", category: "",
    shortDescription: "", fullDescription: "", icon: "", screenshots: [],
    githubRepo: "", apkFileNamePattern: "*.apk", androidRequirement: "Android 8.0+",
    featured: false, features: [],
  });
  state.selected = state.apps.length - 1;
  renderAppList(); fillForm(); renderReleaseApps();
  $("f-name").focus(); $("f-name").select();
}

/* ---------------- Publish listing & uploads ---------------- */

async function putFile(ownerRepo, path, base64Content, message) {
  let sha = null;
  try {
    const existing = await gh(repoPath(ownerRepo) + "/contents/" + path + "?ref=" + encodeURIComponent(state.branch));
    sha = existing.sha;
  } catch (e) { if (e.status !== 404) throw e; }
  const body = { message, content: base64Content, branch: state.branch };
  if (sha) body.sha = sha;
  return gh(repoPath(ownerRepo) + "/contents/" + path, { method: "PUT", body });
}

async function publishListing() {
  saveFormToState(false);
  if (!state.apps.length) throw new Error("Add at least one app before publishing.");
  // Refresh the sha so a change made elsewhere is not silently overwritten.
  const current = await gh(repoPath(siteRepo()) + "/contents/apps.json?ref=" + encodeURIComponent(state.branch));
  const payload = JSON.stringify({ site: state.site, apps: state.apps }, null, 2) + "\n";
  const res = await gh(repoPath(siteRepo()) + "/contents/apps.json", {
    method: "PUT",
    body: {
      message: "Update app listings via Synchron X Admin",
      content: b64encodeUtf8(payload),
      sha: current.sha,
      branch: state.branch,
    },
  });
  state.appsSha = res.content.sha;
  log("Listing published. Commit " + res.commit.sha.slice(0, 7) + " — the site redeploys in about a minute.", "ok");
  return res;
}

async function uploadIcon(file) {
  const app = readForm();
  const ext = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "");
  const path = "assets/" + app.id + "." + ext;
  await putFile(siteRepo(), path, await fileToB64(file), "Add icon for " + app.name);
  $("f-icon").value = path;
  saveFormToState(false);
  log("Icon uploaded to " + path + ". Publish the listing to make it live.", "ok");
}

async function uploadScreenshots(files) {
  const app = readForm();
  const urls = $("f-screenshots").value.split("\n").map((s) => s.trim()).filter(Boolean);
  for (const file of files) {
    const safe = file.name.replace(/[^A-Za-z0-9._-]/g, "-");
    const path = "assets/screenshots/" + app.id + "/" + safe;
    await putFile(siteRepo(), path, await fileToB64(file), "Add screenshot for " + app.name);
    urls.push(path);
    log("Screenshot uploaded: " + path, "ok");
  }
  $("f-screenshots").value = urls.join("\n");
  saveFormToState(false);
}

/* ---------------- Release + APK ---------------- */

function renderReleaseApps() {
  const select = $("r-app");
  const keep = select.value;
  select.textContent = "";
  state.apps.forEach((app, i) => {
    const opt = document.createElement("option");
    opt.value = String(i);
    opt.textContent = app.name || app.id;
    select.appendChild(opt);
  });
  select.value = keep !== "" && state.apps[Number(keep)] ? keep : String(Math.max(state.selected, 0));
  syncReleaseTitle();
}
function releaseApp() {
  const app = state.apps[Number($("r-app").value)];
  if (!app) throw new Error("Choose an app for the release.");
  return app;
}
function syncReleaseTitle() {
  const app = state.apps[Number($("r-app").value)];
  const tag = $("r-tag").value.trim();
  if (app && !$("r-title").dataset.touched) {
    $("r-title").value = (app.name || app.id) + (tag ? " " + tag : "");
  }
}

async function getOrCreateRelease(ownerRepo, tag, title, notes, prerelease) {
  try {
    const existing = await gh(repoPath(ownerRepo) + "/releases/tags/" + encodeURIComponent(tag));
    log("Release " + tag + " already exists — reusing it.");
    return gh(repoPath(ownerRepo) + "/releases/" + existing.id, {
      method: "PATCH",
      body: { name: title, body: notes, prerelease, draft: false },
    });
  } catch (e) {
    if (e.status !== 404) throw e;
  }
  const created = await gh(repoPath(ownerRepo) + "/releases", {
    method: "POST",
    body: {
      tag_name: tag,
      target_commitish: state.branch,
      name: title,
      body: notes,
      draft: false,
      prerelease,
      generate_release_notes: !notes,
    },
  });
  log("Release " + tag + " created.", "ok");
  return created;
}

function uploadAsset(ownerRepo, releaseId, file) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const url = "https://uploads.github.com/repos/" + ownerRepo + "/releases/" + releaseId +
      "/assets?name=" + encodeURIComponent(file.name);
    xhr.open("POST", url);
    xhr.setRequestHeader("Accept", "application/vnd.github+json");
    xhr.setRequestHeader("Authorization", "Bearer " + state.token);
    xhr.setRequestHeader("Content-Type", "application/vnd.android.package-archive");
    $("upload-progress").hidden = false;
    $("upload-label").hidden = false;
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        const pct = Math.round((ev.loaded / ev.total) * 100);
        $("upload-bar").style.width = pct + "%";
        $("upload-label").textContent = "Uploading " + file.name + " — " + pct + "%";
      }
    };
    xhr.onload = () => {
      let data = null;
      try { data = JSON.parse(xhr.responseText); } catch { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error("APK upload failed (" + xhr.status + "): " + ((data && data.message) || xhr.responseText)));
    };
    xhr.onerror = () => reject(new Error("APK upload failed: network error."));
    xhr.send(file);
  });
}

async function publishRelease() {
  saveFormToState(false);
  const app = releaseApp();
  const tag = $("r-tag").value.trim();
  const file = $("r-apk").files[0];
  if (!/^v?\d+(\.\d+){0,3}([-.+][A-Za-z0-9.-]+)?$/.test(tag)) {
    throw new Error("Version tag looks wrong — use something like v1.0.0.");
  }
  if (!file) throw new Error("Choose the APK file to upload.");
  if (!/\.apk$/i.test(file.name)) throw new Error("That file is not an .apk.");
  const ownerRepo = (app.githubRepo || siteRepo()).trim();
  if (!/^[^/\s]+\/[^/\s]+$/.test(ownerRepo)) throw new Error("Release repository must look like owner/repo.");
  const title = $("r-title").value.trim() || (app.name + " " + tag);
  const notes = $("r-notes").value.trim();
  const release = await getOrCreateRelease(ownerRepo, tag, title, notes, $("r-prerelease").checked);
  const clash = (release.assets || []).find((a) => a.name === file.name);
  if (clash) {
    log("Replacing existing " + file.name + " in this release…");
    await gh(repoPath(ownerRepo) + "/releases/assets/" + clash.id, { method: "DELETE" });
  }
  const asset = await uploadAsset(ownerRepo, release.id, file);
  $("upload-label").textContent = "Upload complete.";
  const result = $("release-result");
  result.hidden = false;
  result.textContent = "";
  const strong = document.createElement("strong");
  strong.textContent = "✅ " + app.name + " " + tag + " is live. ";
  const a = document.createElement("a");
  a.href = asset.browser_download_url;
  a.textContent = "Direct APK download link";
  const span = document.createElement("span");
  span.textContent = " — the website Download button now points here automatically.";
  result.append(strong, a, span);
  log("APK uploaded: " + asset.browser_download_url, "ok");
  return asset;
}

/* ---------------- Wiring ---------------- */

async function run(fn) {
  if (state.busy) return;
  setBusy(true);
  try { await fn(); }
  catch (e) { log(e.message || String(e), "err"); }
  finally { setBusy(false); }
}

document.addEventListener("DOMContentLoaded", () => {
  const saved = localStorage.getItem("sx-admin") || sessionStorage.getItem("sx-admin");
  if (saved) {
    try {
      const cfg = JSON.parse(saved);
      $("cfg-owner").value = cfg.owner || $("cfg-owner").value;
      $("cfg-repo").value = cfg.repo || $("cfg-repo").value;
      $("cfg-branch").value = cfg.branch || "main";
      $("cfg-token").value = cfg.token || "";
      $("cfg-remember").checked = Boolean(localStorage.getItem("sx-admin"));
      if (cfg.token) run(connect);
    } catch { /* ignore broken saved config */ }
  }
  $("connect-btn").addEventListener("click", () => run(connect));
  $("logout-btn").addEventListener("click", disconnect);
  $("add-app-btn").addEventListener("click", () => { try { addApp(); } catch (e) { log(e.message, "err"); } });
  $("app-form").addEventListener("submit", (ev) => { ev.preventDefault(); try { saveFormToState(true); } catch (e) { log(e.message, "err"); } });
  $("f-name").addEventListener("input", () => {
    const app = state.apps[state.selected];
    if (app && (!$("f-id").value || $("f-id").value === slugify(app.name || ""))) {
      $("f-id").value = slugify($("f-name").value);
    }
  });
  $("duplicate-app-btn").addEventListener("click", () => {
    try {
      const app = saveFormToState(false);
      if (!app) return;
      const copy = JSON.parse(JSON.stringify(app));
      copy.id = app.id + "-copy";
      copy.name = app.name + " Copy";
      copy.featured = false;
      state.apps.push(copy);
      state.selected = state.apps.length - 1;
      renderAppList(); fillForm(); renderReleaseApps();
    } catch (e) { log(e.message, "err"); }
  });
  $("delete-app-btn").addEventListener("click", () => {
    if (state.selected < 0) return;
    const app = state.apps[state.selected];
    if (!confirm("Remove “" + (app.name || app.id) + "” from the listing? (Publish afterwards to make it live. Releases are not deleted.)")) return;
    state.apps.splice(state.selected, 1);
    state.selected = Math.min(state.selected, state.apps.length - 1);
    renderAppList(); fillForm(); renderReleaseApps();
    log("Listing removed locally. Publish to make it live.");
  });
  $("f-icon-file").addEventListener("change", (ev) => {
    if (ev.target.files[0]) run(() => uploadIcon(ev.target.files[0]));
  });
  $("f-shot-files").addEventListener("change", (ev) => {
    if (ev.target.files.length) run(() => uploadScreenshots(Array.from(ev.target.files)));
  });
  $("publish-btn").addEventListener("click", () => run(publishListing));
  $("release-btn").addEventListener("click", () => run(publishRelease));
  $("one-click-btn").addEventListener("click", () => run(async () => {
    await publishListing();
    await publishRelease();
    log("All done — listing, release and APK are live. 🎉", "ok");
  }));
  $("r-app").addEventListener("change", () => { $("r-title").dataset.touched = ""; syncReleaseTitle(); });
  $("r-tag").addEventListener("input", syncReleaseTitle);
  $("r-title").addEventListener("input", () => { $("r-title").dataset.touched = "1"; });
  log("Admin ready. Connect GitHub to begin.");
});
