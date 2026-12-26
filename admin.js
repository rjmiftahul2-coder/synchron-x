"use strict";
/* Synchron X Admin (simple) — one token login, minimal fields.
   Listing -> apps.json commit. APK -> GitHub Release asset.
   Token stays in this browser (localStorage) and is sent only to GitHub. */

const OWNER = "rjmiftahul2-coder";
const REPO = "synchron-x";
const BRANCH = "main";
const SITE_REPO = OWNER + "/" + REPO;

const $ = (id) => document.getElementById(id);
const state = { token: "", site: {}, apps: [], selected: -1, busy: false };

function status(message, kind) {
  const el = $("status");
  el.textContent = message;
  el.className = "status" + (kind ? " " + kind : "");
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
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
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
  try { data = text ? JSON.parse(text) : null; } catch { /* ignore */ }
  if (!res.ok) {
    const err = new Error("GitHub error " + res.status + ": " + ((data && data.message) || text || res.statusText));
    err.status = res.status;
    throw err;
  }
  return data;
}

/* ---------- Login ---------- */

async function connect() {
  state.token = $("cfg-token").value.trim();
  if (!state.token) throw new Error("Paste your GitHub token first.");
  const me = await gh("/user");
  const repoInfo = await gh("/repos/" + SITE_REPO);
  if (!repoInfo.permissions || !repoInfo.permissions.push) {
    throw new Error("This token cannot write to " + SITE_REPO + ". Create a token with Contents: Read and write for this repository, then login again.");
  }
  localStorage.setItem("sx-admin-token", state.token);
  await loadApps();
  $("connect-card").hidden = true;
  $("workspace").hidden = false;
  $("logout-btn").hidden = false;
  const badge = $("conn-status");
  badge.textContent = "Logged in: " + me.login;
  badge.classList.add("ok");
  status("Logged in. Your apps are loaded.", "ok");
}

function logout() {
  localStorage.removeItem("sx-admin-token");
  sessionStorage.removeItem("sx-admin");
  state.token = "";
  $("cfg-token").value = "";
  $("connect-card").hidden = false;
  $("workspace").hidden = true;
  $("logout-btn").hidden = true;
  const badge = $("conn-status");
  badge.textContent = "Not connected";
  badge.classList.remove("ok");
  status("Logged out. Token removed from this device.");
}

/* ---------- Apps ---------- */

async function loadApps() {
  const data = await gh("/repos/" + SITE_REPO + "/contents/apps.json?ref=" + BRANCH);
  const parsed = JSON.parse(b64decodeUtf8(data.content));
  state.site = parsed.site || {};
  state.apps = Array.isArray(parsed.apps) ? parsed.apps : [];
  state.selected = state.apps.length ? 0 : -1;
  renderList();
  fillForm();
}

async function saveAppsToGitHub(message) {
  const current = await gh("/repos/" + SITE_REPO + "/contents/apps.json?ref=" + BRANCH);
  const payload = JSON.stringify({ site: state.site, apps: state.apps }, null, 2) + "\n";
  await gh("/repos/" + SITE_REPO + "/contents/apps.json", {
    method: "PUT",
    body: { message, content: b64encodeUtf8(payload), sha: current.sha, branch: BRANCH },
  });
}

function renderList() {
  const list = $("app-list");
  list.textContent = "";
  if (!state.apps.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "No apps yet. Add your first app below.";
    list.appendChild(p);
    return;
  }
  state.apps.forEach((app, i) => {
    const row = document.createElement("div");
    row.className = "app-row" + (i === state.selected ? " active" : "");
    const info = document.createElement("div");
    info.className = "app-info";
    const strong = document.createElement("strong");
    strong.textContent = app.name || app.id;
    const span = document.createElement("span");
    span.textContent = app.featured ? "Featured" : "Listed";
    info.append(strong, span);

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-secondary";
    editBtn.textContent = "Edit";
    editBtn.addEventListener("click", () => {
      state.selected = i;
      renderList();
      fillForm();
      $("f-name").focus();
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-danger";
    delBtn.textContent = "Delete";
    let armed = false;
    let timer = null;
    delBtn.addEventListener("click", () => {
      if (!armed) {
        armed = true;
        delBtn.textContent = "Sure? Tap again";
        delBtn.classList.add("armed");
        timer = setTimeout(() => {
          armed = false;
          delBtn.textContent = "Delete";
          delBtn.classList.remove("armed");
        }, 4000);
        return;
      }
      clearTimeout(timer);
      run(() => deleteApp(i));
    });

    row.append(info, editBtn, delBtn);
    list.appendChild(row);
  });
}

async function deleteApp(index) {
  const app = state.apps[index];
  if (!app) return;
  const name = app.name || app.id;
  state.apps.splice(index, 1);
  state.selected = state.apps.length ? Math.min(index, state.apps.length - 1) : -1;
  renderList();
  fillForm();
  status("Deleting “" + name + "” from the website…");
  try {
    await saveAppsToGitHub("Remove " + name + " listing via Synchron X Admin");
    await loadApps(); // confirm from GitHub that it is really gone
    if (state.apps.some((a) => a.id === app.id)) {
      throw new Error("Delete did not save on GitHub. Check the token has Contents: Read and write.");
    }
  } catch (e) {
    await loadApps(); // restore the real list if the delete did not go through
    throw e;
  }
  status("✅ “" + name + "” deleted from the website. (Its GitHub releases were kept.)", "ok");
}

function fillForm() {
  const app = state.apps[state.selected];
  $("form-title").textContent = app ? "Edit: " + (app.name || app.id) : "Add app";
  $("f-name").value = app ? (app.name || "") : "";
  $("f-desc").value = app ? (app.shortDescription || app.fullDescription || "") : "";
  $("f-featured").checked = app ? Boolean(app.featured) : state.apps.length === 0;
  $("f-apk").value = "";
  $("f-version").value = "";
  $("f-notes").value = "";
  $("f-icon-file").value = "";
}

function addApp() {
  state.selected = -1;
  renderList();
  fillForm();
  $("f-name").focus();
}

/* ---------- Publish (listing + release + APK) ---------- */

async function putBinaryFile(path, file, message) {
  let sha = null;
  try {
    const existing = await gh("/repos/" + SITE_REPO + "/contents/" + path + "?ref=" + BRANCH);
    sha = existing.sha;
  } catch (e) { if (e.status !== 404) throw e; }
  const body = { message, content: await fileToB64(file), branch: BRANCH };
  if (sha) body.sha = sha;
  await gh("/repos/" + SITE_REPO + "/contents/" + path, { method: "PUT", body });
}

async function nextVersion(ownerRepo) {
  const releases = await gh("/repos/" + ownerRepo + "/releases?per_page=100");
  let best = [0, 0, 0];
  releases.forEach((r) => {
    const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(r.tag_name || "");
    if (!m) return;
    const v = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (v[0] > best[0] || (v[0] === best[0] && (v[1] > best[1] || (v[1] === best[1] && v[2] > best[2])))) best = v;
  });
  if (best[0] === 0 && best[1] === 0 && best[2] === 0) return "v1.0.0";
  return "v" + best[0] + "." + best[1] + "." + (best[2] + 1);
}

function uploadAsset(ownerRepo, releaseId, file) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "https://uploads.github.com/repos/" + ownerRepo + "/releases/" + releaseId +
      "/assets?name=" + encodeURIComponent(file.name));
    xhr.setRequestHeader("Accept", "application/vnd.github+json");
    xhr.setRequestHeader("Authorization", "Bearer " + state.token);
    xhr.setRequestHeader("Content-Type", "application/vnd.android.package-archive");
    $("upload-progress").hidden = false;
    $("upload-label").hidden = false;
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        const pct = Math.round((ev.loaded / ev.total) * 100);
        $("upload-bar").style.width = pct + "%";
        $("upload-label").textContent = "Uploading APK — " + pct + "%";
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

async function publish() {
  const name = $("f-name").value.trim();
  if (!name) throw new Error("Write the app name first.");
  const desc = $("f-desc").value.trim();
  const apk = $("f-apk").files[0] || null;
  if (apk && !/\.apk$/i.test(apk.name)) throw new Error("That file is not an .apk.");

  const existing = state.selected >= 0 ? state.apps[state.selected] : null;
  const id = existing ? existing.id : slugify(name);
  if (!existing && state.apps.some((a) => a.id === id)) {
    throw new Error("An app with this name already exists. Tap Edit on it instead.");
  }
  const app = Object.assign({}, existing || {}, {
    id,
    name,
    category: (existing && existing.category) || "Android App",
    shortDescription: desc,
    fullDescription: desc || (existing && existing.fullDescription) || "",
    icon: (existing && existing.icon) || "",
    screenshots: (existing && existing.screenshots) || [],
    githubRepo: (existing && existing.githubRepo) || "",
    apkFileNamePattern: (existing && existing.apkFileNamePattern) || "*.apk",
    androidRequirement: (existing && existing.androidRequirement) || "Android 8.0+",
    featured: $("f-featured").checked,
    features: (existing && existing.features) || [],
  });
  if (app.featured) state.apps.forEach((a) => { a.featured = false; });
  if (existing) state.apps[state.selected] = app;
  else { state.apps.push(app); state.selected = state.apps.length - 1; }

  const iconFile = $("f-icon-file").files[0] || null;
  if (iconFile) {
    const ext = (iconFile.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "");
    app.icon = "assets/" + id + "." + ext;
    status("Uploading icon…");
    await putBinaryFile(app.icon, iconFile, "Add icon for " + name);
  }

  status("Saving listing on the website…");
  await saveAppsToGitHub((existing ? "Update " : "Add ") + name + " listing via Synchron X Admin");
  renderList();

  if (!apk) {
    status("✅ “" + name + "” listing saved on the website.", "ok");
    return;
  }

  const ownerRepo = app.githubRepo || SITE_REPO;
  let tag = $("f-version").value.trim();
  if (tag && !/^v/i.test(tag)) tag = "v" + tag;
  if (!tag) tag = await nextVersion(ownerRepo);
  const notes = $("f-notes").value.trim();
  status("Creating GitHub Release " + tag + "…");
  let release;
  try {
    release = await gh("/repos/" + ownerRepo + "/releases/tags/" + encodeURIComponent(tag));
    release = await gh("/repos/" + ownerRepo + "/releases/" + release.id, {
      method: "PATCH",
      body: { name: name + " " + tag, body: notes, draft: false, prerelease: false },
    });
  } catch (e) {
    if (e.status !== 404) throw e;
    release = await gh("/repos/" + ownerRepo + "/releases", {
      method: "POST",
      body: {
        tag_name: tag, target_commitish: BRANCH, name: name + " " + tag,
        body: notes, draft: false, prerelease: false, generate_release_notes: !notes,
      },
    });
  }
  const clash = (release.assets || []).find((a) => a.name === apk.name);
  if (clash) await gh("/repos/" + ownerRepo + "/releases/assets/" + clash.id, { method: "DELETE" });
  const asset = await uploadAsset(ownerRepo, release.id, apk);
  $("upload-label").textContent = "Upload complete.";
  const result = $("result");
  result.hidden = false;
  result.textContent = "";
  const strong = document.createElement("strong");
  strong.textContent = "✅ " + name + " " + tag + " is live! ";
  const a = document.createElement("a");
  a.href = asset.browser_download_url;
  a.textContent = "Direct APK download link";
  const span = document.createElement("span");
  span.textContent = " — the website Download button now uses this automatically.";
  result.append(strong, a, span);
  status("✅ Done. Listing, release and APK are live.", "ok");
}

/* ---------- Wiring ---------- */

async function run(fn) {
  if (state.busy) return;
  setBusy(true);
  try { await fn(); }
  catch (e) { status(e.message || String(e), "err"); }
  finally { setBusy(false); }
}

document.addEventListener("DOMContentLoaded", () => {
  $("connect-btn").addEventListener("click", () => run(connect));
  $("cfg-token").addEventListener("keydown", (ev) => { if (ev.key === "Enter") run(connect); });
  $("logout-btn").addEventListener("click", logout);
  $("add-app-btn").addEventListener("click", addApp);
  $("publish-btn").addEventListener("click", () => run(publish));
  const saved = localStorage.getItem("sx-admin-token");
  if (saved) {
    $("cfg-token").value = saved;
    run(connect);
  }
});
