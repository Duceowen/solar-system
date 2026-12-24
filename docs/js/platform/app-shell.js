// Platform layer: the classroom app (the .exe and the website), Dec 2026.
// Loaded instead of js/platform/wallpaper-engine.js. It gives the same
// wallpaper what Wallpaper Engine otherwise provides:
//   - a settings panel built from the settings schema (SETTINGS in
//     js/ui/settings.js; the options and ranges from data/settings-meta.json,
//     made from project.json by the build), saved in localStorage;
//   - pausing while the page is hidden (js/data/live-pause.js already reads
//     document.hidden: no drawing and no network);
//   - fullscreen (button and F11; Esc leaves) for classroom projectors;
//   - a clear message when WebGL is not available;
//   - Performance mode switched on when the first 20 s draw under 20 fps;
//   - Credits (CREDITS.md) with the app version, and in the .exe a quiet
//     "new version" notice (GitHub's public releases API, once a day).
// Sources whose terms are unclear for a public site or app stay off here
// (they stay on in the Wallpaper Engine version): see APP_OFF_HOSTS.
let APP_OFF_HOSTS = ["astro.arcgis.com", "get.geojs.io", "api.zippopotam.us"];
let AppShell = {
  apply: null,
  meta: {},
  values: {},
  KEY: "rte.app.settings",
  // Settings that only make sense for a wallpaper spanning several screens.
  SKIP: /* @__PURE__ */ new Set(["settingspage", "split", "screenlayout", "splittour", "rightmargin"]),
  version: window.APP_VERSION || "",
  // The .exe sets these (build-app.js): the public repo its releases are on.
  updateRepo: window.APP_UPDATE_REPO || "",
  isOffHost(url) {
    try {
      const h = new URL(url, location.href).hostname;
      return APP_OFF_HOSTS.includes(h);
    } catch (_) {
      return false;
    }
  }
};
// No WebGL: say so plainly instead of a black screen.
{
  let gl = null;
  try {
    const c = document.createElement("canvas");
    gl = c.getContext("webgl2") || c.getContext("webgl");
  } catch (_) {}
  if (!gl) {
    const box = document.createElement("div");
    box.style.cssText = "position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#000;color:#ddd;font:18px/1.5 system-ui,sans-serif;text-align:center;padding:40px;z-index:99";
    box.innerHTML = "<div><b>This computer's browser can't show 3D graphics (WebGL is off or not supported).</b><br>Try another browser (Chrome or Edge), update the graphics driver, or ask your school's IT team to turn on hardware acceleration.</div>";
    document.addEventListener("DOMContentLoaded", () => document.body.appendChild(box));
    if (document.body) document.body.appendChild(box);
  }
}
// Off hosts: answered as if offline, so every layer falls back as it does
// without a connection. The Mars close-up layer that uses one is removed.
{
  const net = window.fetch;
  window.fetch = function (input, init) {
    const url = typeof input === "string" ? input : input && input.url;
    if (url && AppShell.isOffHost(url)) return Promise.reject(new TypeError("Not used in this version: " + new URL(url).hostname));
    return net.call(this, input, init);
  };
  for (const b of Object.values(PLANET_BODIES)) {
    for (const v of b.views || []) if (v.layer && v.layer.tpl && AppShell.isOffHost(v.layer.tpl)) v.layer = null;
  }
}
let Platform = {
  name: "app",
  init(apply) {
    AppShell.apply = apply;
    // No Wallpaper Engine FPS limit here: up to 60 a second.
    state.fps = 60;
    try {
      AppShell.values = JSON.parse(localStorage.getItem(AppShell.KEY) || "{}") || {};
    } catch (_) {
      AppShell.values = {};
    }
    const saved = {};
    for (const [k, v] of Object.entries(AppShell.values)) saved[k] = { value: v };
    if (Object.keys(saved).length) setTimeout(() => apply(saved));
    AppShell.loadMeta().then(() => AppShell.build());
    AppShell.touch();
    AppShell.autoPerformance();
    AppShell.checkUpdate();
  }
};
AppShell.loadMeta = async function () {
  for (const url of ["data/settings-meta.json", "project.json"]) {
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) continue;
      const j = await r.json();
      this.meta = j.general && j.general.properties ? j.general.properties : j;
      return;
    } catch (_) {}
  }
};
AppShell.set = function (key, value) {
  this.values[key] = value;
  try {
    localStorage.setItem(this.KEY, JSON.stringify(this.values));
  } catch (_) {}
  if (this.apply) this.apply({ [key]: { value } });
};
AppShell.current = function (s) {
  if (s.key in this.values) return this.values[s.key];
  return s.def;
};
AppShell.css = `
#appbar{position:fixed;right:14px;bottom:14px;display:flex;gap:8px;z-index:40}
#appbar button,.as-panel button{font:13px system-ui,sans-serif;color:#dde;background:rgba(20,24,32,.78);border:1px solid rgba(255,255,255,.18);border-radius:8px;padding:7px 11px;cursor:pointer}
#appbar button:hover,.as-panel button:hover{background:rgba(40,48,64,.9)}
.as-panel{position:fixed;right:14px;bottom:58px;width:min(380px,calc(100vw - 28px));max-height:calc(100vh - 90px);overflow:auto;background:rgba(12,15,22,.94);color:#dde;font:13px/1.4 system-ui,sans-serif;border:1px solid rgba(255,255,255,.15);border-radius:10px;padding:12px 14px;z-index:41}
.as-panel[hidden]{display:none}
.as-panel h2{font-size:15px;margin:0 0 8px}
.as-panel details{margin:6px 0;border-top:1px solid rgba(255,255,255,.1);padding-top:6px}
.as-panel summary{cursor:pointer;font-weight:600;margin-bottom:4px}
.as-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:5px 0}
.as-row label{flex:1}
.as-row input[type=range]{width:130px}
.as-row select,.as-row input[type=text]{max-width:170px;background:#1b2130;color:#dde;border:1px solid #3a4356;border-radius:5px;padding:3px}
.as-desc{color:#9aa3b5;font-size:12px;margin:-2px 0 6px}
.as-note{color:#e8c36a;font-size:12px;margin:-2px 0 6px}
.as-credits{white-space:pre-wrap;font:12px/1.45 system-ui,sans-serif;color:#c8cfdc}
#as-update{position:fixed;left:50%;transform:translateX(-50%);bottom:14px;background:rgba(20,24,32,.9);color:#dde;font:13px system-ui,sans-serif;border:1px solid rgba(255,255,255,.2);border-radius:8px;padding:6px 8px 6px 12px;z-index:42;display:flex;gap:8px;align-items:center}
#as-update button{font:12px system-ui,sans-serif;background:#2b3550;color:#fff;border:0;border-radius:6px;padding:4px 9px;cursor:pointer}
/* The bottom caption goes above the buttons where the two would meet. */
@media (max-width:1200px){ .flag{bottom:58px} }
@media (max-width:600px){
  #events{left:14px;right:auto;top:14px;max-width:calc(100vw - 210px);text-align:left;font-size:11px}
  #events .row:nth-of-type(n+5){display:none}
  #appbar{left:14px;right:14px;justify-content:flex-end}
  #appbar button{padding:7px 9px}
}
`;
AppShell.build = function () {
  if (document.getElementById("appbar")) return;
  const st = document.createElement("style");
  st.textContent = this.css;
  document.head.appendChild(st);
  const bar = document.createElement("div");
  bar.id = "appbar";
  const btn = (text, title, fn) => {
    const b = document.createElement("button");
    b.textContent = text;
    b.title = title;
    b.addEventListener("click", fn);
    bar.appendChild(b);
    return b;
  };
  const panel = document.createElement("div");
  panel.className = "as-panel";
  panel.hidden = true;
  const credits = document.createElement("div");
  credits.className = "as-panel";
  credits.hidden = true;
  btn("\u2699 Settings", "Settings", () => {
    credits.hidden = true;
    panel.hidden = !panel.hidden;
  });
  btn("Credits", "Where the data and pictures come from", () => {
    panel.hidden = true;
    credits.hidden = !credits.hidden;
    if (!credits.hidden) this.fillCredits(credits);
  });
  btn("\u26F6 Fullscreen", "Fullscreen (F11). Esc leaves.", () => this.toggleFullscreen());
  document.body.append(bar, panel, credits);
  // Settings, by group; the first group (with Performance mode) open.
  panel.innerHTML = "<h2>Settings</h2>";
  SETTINGS_GROUPS.forEach((g, gi) => {
    const rows = SETTINGS.filter((s) => s.group === g && !s.hidden && !this.SKIP.has(s.key));
    if (!rows.length) return;
    const d = document.createElement("details");
    d.open = gi === 0;
    d.innerHTML = `<summary>${g}</summary>`;
    for (const s of rows) d.appendChild(this.control(s));
    panel.appendChild(d);
  });
  // Clicks in the panels are not clicks on the view.
  for (const el of [bar, panel, credits]) for (const t of ["pointerdown", "wheel", "click"]) el.addEventListener(t, (e) => e.stopPropagation());
  window.addEventListener("keydown", (e) => {
    if (e.key === "F11") {
      e.preventDefault();
      this.toggleFullscreen();
    } else if (e.key === "Escape" && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
  });
};
AppShell.control = function (s) {
  const m = this.meta[s.key] || {};
  const wrap = document.createElement("div");
  const row = document.createElement("div");
  row.className = "as-row";
  const id = "as-" + s.key;
  const lab = document.createElement("label");
  lab.htmlFor = id;
  lab.textContent = s.label;
  row.appendChild(lab);
  const cur = this.current(s);
  let input;
  if (s.type === "bool") {
    input = document.createElement("input");
    input.type = "checkbox";
    input.checked = !!cur;
    input.addEventListener("change", () => {
      this.set(s.key, input.checked);
      if (s.key === "performancemode") this.notePerf(null);
    });
  } else if (s.type === "combo") {
    input = document.createElement("select");
    for (const o of m.options || []) {
      const op = document.createElement("option");
      op.value = o.value;
      op.textContent = o.label;
      input.appendChild(op);
    }
    input.value = String(cur);
    input.addEventListener("change", () => this.set(s.key, Number(input.value)));
  } else if (s.type === "slider") {
    input = document.createElement("input");
    input.type = "range";
    input.min = m.min ?? 0;
    input.max = m.max ?? 1;
    input.step = m.step ?? (m.precision ? Math.pow(10, -m.precision) : 0.01);
    input.value = cur;
    input.addEventListener("input", () => this.set(s.key, Number(input.value)));
  } else {
    input = document.createElement("input");
    input.type = "text";
    input.value = cur || "";
    input.addEventListener("change", () => this.set(s.key, input.value));
  }
  input.id = id;
  row.appendChild(input);
  wrap.appendChild(row);
  if (s.desc) {
    const d = document.createElement("div");
    d.className = "as-desc";
    d.textContent = s.desc;
    wrap.appendChild(d);
  }
  if (s.key === "performancemode") {
    const n = document.createElement("div");
    n.className = "as-note";
    n.id = "as-perfnote";
    n.hidden = true;
    wrap.appendChild(n);
    this.notePerf(this.values.__perfAuto ? this.perfText : null);
  }
  return wrap;
};
AppShell.perfText = "Turned on by itself: this computer drew under 20 frames a second at the start.";
AppShell.notePerf = function (text) {
  if (!text && this.values.__perfAuto) {
    // The user chose themselves: no more automatic switching, no note.
    this.values.__perfAuto = false;
    this.values.__perfChecked = true;
    try {
      localStorage.setItem(this.KEY, JSON.stringify(this.values));
    } catch (_) {}
  }
  setTimeout(() => {
    const n = document.getElementById("as-perfnote");
    if (!n) return;
    n.textContent = text || "";
    n.hidden = !text;
  });
};
// First run: draw at full speed for 20 s at the default view and count. Under
// 20 frames a second, Performance mode goes on (once; the user can turn it off).
AppShell.autoPerformance = function () {
  if (this.values.__perfChecked || "performancemode" in this.values) return;
  const SEC = 20;
  requestRate(60, "first-run check", SEC * 1e3);
  const t0 = performance.now();
  let moved = false;
  const off = () => (moved = true);
  window.addEventListener("pointerdown", off, { once: true, capture: true });
  // Hidden or minimized for any part of it (the browser then slows or stops
  // drawing), it says nothing about the computer: no decision this time.
  let hidden = document.hidden;
  const vis = () => (hidden = hidden || document.hidden);
  document.addEventListener("visibilitychange", vis);
  const f0 = FrameRate.stats.drawn;
  setTimeout(() => {
    window.removeEventListener("pointerdown", off, { capture: true });
    document.removeEventListener("visibilitychange", vis);
    vis();
    // Hidden, or the view was moved: try at the next start.
    if (moved || hidden || state.focus !== 0) return;
    const fps = (FrameRate.stats.drawn - f0) / ((performance.now() - t0) / 1e3);
    this.lastCheckFps = fps;
    this.values.__perfChecked = true;
    if (fps < 20) {
      this.values.__perfAuto = true;
      this.set("performancemode", true);
      this.notePerf(this.perfText);
      const cb = document.getElementById("as-performancemode");
      if (cb) cb.checked = true;
    } else {
      try {
        localStorage.setItem(this.KEY, JSON.stringify(this.values));
      } catch (_) {}
    }
  }, SEC * 1e3);
};
AppShell.toggleFullscreen = function () {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else document.documentElement.requestFullscreen().catch(() => {});
};
AppShell.fillCredits = async function (el) {
  if (el.dataset.done) return;
  let text = "";
  try {
    const r = await fetch("CREDITS.md", { cache: "no-store" });
    if (r.ok) text = await r.text();
  } catch (_) {}
  el.innerHTML = "";
  const h = document.createElement("h2");
  h.textContent = "Credits" + (this.version ? ` \u00B7 version ${this.version}` : "");
  const p = document.createElement("div");
  p.className = "as-credits";
  // CREDITS.md is the licence record: kept in English (js/core/i18n.js).
  p.setAttribute("data-noi18n", "");
  // Plain text: headings and table pipes tidied, nothing interpreted as HTML.
  p.textContent = (text || "CREDITS.md is missing.").replace(/^#+\s*/gm, "").replace(/^\|?\s*-{3,}.*$/gm, "").replace(/\s*\|\s*/g, " \u00B7 ").replace(/`/g, "");
  el.append(h, p);
  el.dataset.done = "1";
};
// Touchscreens (classroom boards, tablets, phones): one finger turns the
// view as the mouse does; two fingers pinch to zoom toward the view's
// centre. The wallpaper never gets touch, so this lives here. While two
// fingers are down their moves stop at the window (capture phase), so the
// view's own drag doesn't also turn it.
AppShell.touch = function () {
  // Presses land on the view's hit layer (#hits), above the canvas.
  const cv = renderer.domElement, layer = document.getElementById("hits");
  cv.style.touchAction = "none";
  if (layer) layer.style.touchAction = "none";
  const onView = (el) => el === cv || (layer && layer.contains(el));
  const pts = new Map();
  let d0 = 0, alt0 = 0;
  const rig = () => panes[0].rig;
  const span = () => {
    const [a, b] = [...pts.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  window.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch" || !onView(e.target)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size < 2) return;
    const r = rig();
    r.dragging = false;
    r.vel = null;
    r.coast = null;
    d0 = span();
    alt0 = r.zoom ? r.zoom.alt : r.alt;
    e.stopPropagation();
  }, true);
  window.addEventListener("pointermove", (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pts.size < 2) return;
    e.stopPropagation();
    if (d0 > 0 && alt0 > 0) rig().zoomTo(alt0 * Math.pow(d0 / Math.max(1, span()), 1.5));
  }, true);
  const up = (e) => {
    if (!pts.delete(e.pointerId)) return;
    if (pts.size < 2) d0 = 0;
    // The finger still down carries on turning from where it is, not
    // from where it was before the pinch.
    if (pts.size === 1) {
      const r = rig(), [q] = pts.values();
      r.dragging = true;
      r.last.x = q.x;
      r.last.y = q.y;
    }
  };
  for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, up, true);
};
// "A new version is available": the .exe only (APP_UPDATE_REPO set by the
// build). GitHub's public API, no sign-in, at start and at most once a day;
// any failure (offline, blocked, rate limit) says nothing. Never downloads.
AppShell.newer = function (a, b) {
  const p = (v) => String(v || "").replace(/^v/i, "").split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
};
AppShell.checkUpdate = async function (opts = {}) {
  const repo = opts.repo || this.updateRepo;
  if (!repo || !this.version) return null;
  const KEY = "rte.app.update";
  let mem = {};
  try {
    mem = JSON.parse(localStorage.getItem(KEY) || "{}") || {};
  } catch (_) {}
  if (!opts.force && Date.now() - (mem.checked || 0) < 864e5) return null;
  try {
    const r = await fetch(opts.api || `https://api.github.com/repos/${repo}/releases/latest`, { cache: "no-store", headers: { Accept: "application/vnd.github+json" } });
    if (!r.ok) return null;
    const j = await r.json();
    mem.checked = Date.now();
    localStorage.setItem(KEY, JSON.stringify(mem));
    const tag = j && j.tag_name;
    const page = String(j && j.html_url || "");
    // Only that repository's own release page.
    if (!tag || !page.startsWith(`https://github.com/${repo}/releases/`)) return null;
    if (!this.newer(tag, this.version) || mem.dismissed === tag) return { tag, shown: false };
    this.showUpdate(tag, page, mem, KEY);
    return { tag, shown: true };
  } catch (_) {
    return null;
  }
};
AppShell.showUpdate = function (tag, page, mem, KEY) {
  if (document.getElementById("as-update")) return;
  const box = document.createElement("div");
  box.id = "as-update";
  const t = document.createElement("span");
  t.textContent = "A new version is available";
  const get = document.createElement("button");
  get.textContent = "Get it";
  get.title = page;
  get.addEventListener("click", () => window.open(page, "_blank", "noopener"));
  const x = document.createElement("button");
  x.textContent = "\u2715";
  x.title = "Dismiss";
  x.addEventListener("click", () => {
    mem.dismissed = tag;
    try {
      localStorage.setItem(KEY, JSON.stringify(mem));
    } catch (_) {}
    box.remove();
  });
  box.append(t, get, x);
  for (const ev of ["pointerdown", "wheel", "click"]) box.addEventListener(ev, (e) => e.stopPropagation());
  document.body.appendChild(box);
};
