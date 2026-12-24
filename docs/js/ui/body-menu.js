  // saturn-src/96-body-menu.js
// Body picker, grouped (Dec 2026 polish). The same button and list (.zmenu in
// the zoom control), now built from the data tables on every change:
//   Recent (the last 5 places), Sun, Planets (each opens to its moons: tier 1
//   first, the rest under "More moons"), Dwarf planets, Comets and asteroids
//   (only those placed now), Spacecraft, Happening now (getTourTarget ids
//   that resolve right now). Empty groups are left out.
// A name flies there; the arrow beside a planet opens its moons. A body added
// to a table (with a focus number, as the tables give them) shows up in its
// group by its parent / class / craft fields, with no change here.
// Typing: Wallpaper Engine gives web wallpapers the mouse but (as far as the
// wallpaper can tell) not the keyboard, so the search box only appears once
// a real key press has reached the page.

// Live items: [id, label]. Shown only while getTourTarget(id) resolves.
let MENU_NOW = [
  ["sun:flare:latest", "Latest solar flare"],
  ["cme:current", "Solar storm leaving the Sun"],
  ["earth:lightning", "Lightning right now"],
  ["comet:brightest", "Brightest comet now"],
  ["flyby:next", "Next asteroid flyby"],
  ["shower:current", "Meteor shower now"],
  ["dsn:voyager1", "Radio contact with Voyager 1"]
];
let MENU_GROUPS = [
  ["sun", "Sun"],
  ["planets", "Planets"],
  ["dwarfs", "Dwarf planets"],
  ["small", "Comets and asteroids"],
  ["craft", "Spacecraft"],
  ["now", "Happening now"]
];
let MENU_PLANETS = ["mercury", "venus", "earth", "mars", "jupiter", "saturn", "uranus", "neptune"];

// A focus number's key in the tables.
let menuKey = function menuKey(f) {
  return f === 0 ? "earth" : f === 1 ? "moon" : f === 2 ? "sun" : FOCUS_PLANETS[f];
};
// What the tables say about a focus number: group, parent, tier.
let menuInfo = function menuInfo(f) {
  const key = menuKey(f);
  if (key === "sun") return { key, group: "sun" };
  if (MENU_PLANETS.includes(key)) return { key, group: "planets" };
  if (key === "moon") return { key, group: "planets", parent: "earth", tier: 1 };
  const pb = typeof planetBodies !== "undefined" && planetBodies[key];
  const cfg = pb && pb.cfg || {};
  const sc = typeof Spacecraft !== "undefined" && Spacecraft.list && Spacecraft.list.find((c) => c.cfg.focus === f);
  const row = sc && sc.cfg || {};
  // (The class is in the small bodies' own table, data/dwarf_planets.json.)
  const tab = typeof sbTable === "function" && (sbTable().bodies || []).find((b) => b.key === key);
  const cls = String(row.class || tab && tab.class || "");
  const parent = cfg.parent || row.parent;
  if (parent && !/dwarf planet/.test(cls)) {
    const pf = (typeof planetBodies !== "undefined" && planetBodies[parent]) || MENU_PLANETS.includes(parent);
    if (pf) return { key, group: MENU_PLANETS.includes(parent) ? "planets" : "dwarfs", parent, tier: cfg.tier || row.tier || 1 };
  }
  if (key === "pluto" || /dwarf planet/.test(cls)) return { key, group: "dwarfs" };
  if (cfg.craft || (row.group || "craft") === "craft" && sc) return { key, group: "craft" };
  if (sc && row.group === "sb") return { key, group: "small" };
  if (key === "roadster") return { key, group: "craft" };
  return { key, group: cfg.smallBody ? "small" : "planets" };
};

let BodyMenu = {
  // One section open at a time, and one planet's moons: { g, p, m }.
  open: { g: null, p: null, m: null },
  recent: [],
  typing: false,
  query: "",
  _now: [],
  _nowAt: 0,
  init(zc) {
    this.zc = zc;
    try {
      const r = JSON.parse(localStorage.getItem("rte.recent") || "[]");
      if (Array.isArray(r)) this.recent = r.filter((x) => Number.isFinite(x) || typeof x === "string").slice(0, 5);
    } catch (_) {}
    // A real key press: typing reaches the wallpaper, so the search box can show.
    window.addEventListener("keydown", (ev) => {
      if (!ev.isTrusted || this.typing) return;
      this.typing = true;
      this.dirty = true;
    });
    const st = document.createElement("style");
    st.textContent = `
.zmenu.bm{overflow-y:auto;overscroll-behavior:contain;gap:0;min-width:200px;scrollbar-width:thin}
.zmenu.bm .bm-head{position:sticky;top:-6px;z-index:1;display:flex;align-items:center;gap:6px;width:100%;padding:7px 10px;margin-top:2px;border-radius:8px;background:rgba(16,22,34,.96);font:600 11px/14px "Segoe UI",system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:rgba(190,215,255,.85)}
.zmenu.bm .bm-head::after{content:"\\25B8";margin-left:auto;font-size:10px;transition:transform .12s}
.zmenu.bm .bm-head.open::after{transform:rotate(90deg)}
.zmenu.bm .bm-row{display:flex;align-items:center}
.zmenu.bm .bm-row button[data-focus],.zmenu.bm .bm-row button[data-target]{flex:1}
.zmenu.bm .bm-arrow{flex:0 0 auto;width:28px;padding:6px 0;text-align:center;color:rgba(232,236,242,.7)}
.zmenu.bm .bm-arrow.open{transform:rotate(90deg)}
.zmenu.bm .bm-more{padding:4px 12px 4px 26px;font-size:11px;color:rgba(190,215,255,.7)}
.zmenu.bm .bm-recent{display:flex;flex-wrap:wrap;gap:4px;padding:4px 6px 6px}
.zmenu.bm .bm-recent button{padding:3px 9px;border:1px solid rgba(232,236,242,.25);border-radius:11px;font-size:12px}
.zmenu.bm .bm-search{margin:2px 4px 6px;padding:5px 9px;border:1px solid rgba(232,236,242,.3);border-radius:8px;background:rgba(0,0,0,.35);color:#fff;font:13px/16px "Segoe UI",system-ui,sans-serif}
.zmenu.bm button.sub2{padding:4px 12px 4px 40px;font-size:12px;color:rgba(232,236,242,.72)}`;
    document.head.appendChild(st);
  },
  noteVisit(x) {
    // Picked a place by hand: a live item's info panel closes.
    if (typeof x !== "string") TourCheck.closePanel();
    this.recent = [x, ...this.recent.filter((r) => r !== x)].slice(0, 5);
    try {
      localStorage.setItem("rte.recent", JSON.stringify(this.recent));
    } catch (_) {}
    this.dirty = true;
  },
  // Live items that resolve now (checked at most every 10 s).
  nowItems() {
    const t = performance.now();
    if (t - this._nowAt > 1e4 && typeof getTourTarget === "function") {
      this._nowAt = t;
      this._now = MENU_NOW.filter(([id]) => {
        try {
          return !!getTourTarget(id);
        } catch (_) {
          return false;
        }
      });
    }
    return this._now;
  },
  // The menu's contents for this state; a signature so it is rebuilt only on change.
  signature(list, cur) {
    return [cur, list.join(","), JSON.stringify(this.open), this.recent.join(","), this.nowItems().map((n) => n[0]).join(","), this.typing, this.query].join("|");
  },
  build(menu, list, cur) {
    menu.classList.add("bm");
    const L = (f) => FOCUS_LABELS[f] || menuKey(f);
    const q = this.query.trim().toLowerCase();
    const btn = (f, cls) => {
      const b = document.createElement("button");
      b.dataset.focus = f;
      b.textContent = L(f);
      b.className = `${cls || ""}${f === cur ? " cur" : ""}`.trim();
      return b;
    };
    const head = (key, label) => {
      const h = document.createElement("button");
      h.className = "bm-head";
      h.dataset.toggle = key;
      h.textContent = label;
      return h;
    };
    const out = [];
    if (this.typing) {
      const s = document.createElement("input");
      s.className = "bm-search";
      s.type = "search";
      s.placeholder = "Search";
      s.value = this.query;
      s.addEventListener("input", () => {
        this.query = s.value;
        this.dirty = true;
        this._refocus = true;
      });
      out.push(s);
    }
    // Search: a flat list of matches.
    if (q) {
      for (const f of list) if (L(f).toLowerCase().includes(q)) out.push(btn(f));
      return out;
    }
    const info = new Map(list.map((f) => [f, menuInfo(f)]));
    // Recent.
    const rec = this.recent.filter((x) => (typeof x === "string" ? MENU_NOW.some((n) => n[0] === x) && this._now.some((n) => n[0] === x) : list.includes(x)));
    if (rec.length) {
      const box = document.createElement("div");
      box.className = "bm-recent";
      for (const x of rec) {
        if (typeof x === "string") {
          const b = document.createElement("button");
          b.dataset.target = x;
          b.textContent = (MENU_NOW.find((n) => n[0] === x) || [x, x])[1];
          box.appendChild(b);
        } else box.appendChild(btn(x));
      }
      out.push(box);
    }
    // The group of the place in view opens too.
    const curInfo = info.get(cur);
    const curGroup = curInfo && curInfo.group;
    // Somewhere new: its section opens and the one before it closes.
    if (this._cur !== cur) {
      this._cur = cur;
      const kid = curInfo && curInfo.parent;
      this.open = { g: curGroup || null, p: kid || (curInfo && this.open.p === curInfo.key ? curInfo.key : null), m: kid && (curInfo.tier || 1) > 1 ? kid : null };
    }
    for (const [g, label] of MENU_GROUPS) {
      const rows = [];
      if (g === "now") {
        for (const [id, text] of this.nowItems()) {
          const b = document.createElement("button");
          b.dataset.target = id;
          b.textContent = text;
          rows.push(b);
        }
      } else {
        const tops = list.filter((f) => info.get(f).group === g && !info.get(f).parent);
        for (const f of tops) {
          const key = info.get(f).key;
          const kids = list.filter((k) => info.get(k).parent === key);
          const row = document.createElement("div");
          row.className = "bm-row";
          row.appendChild(btn(f));
          if (kids.length) {
            const a = document.createElement("button");
            a.className = "bm-arrow" + (this.open.p === key ? " open" : "");
            a.dataset.toggle = "p:" + key;
            a.title = "Moons";
            a.textContent = "\u25B8";
            row.appendChild(a);
          }
          rows.push(row);
          const show = this.open.p === key;
          if (!kids.length || !show) continue;
          const t1 = kids.filter((k) => (info.get(k).tier || 1) <= 1);
          const more = kids.filter((k) => (info.get(k).tier || 1) > 1);
          for (const k of t1) rows.push(btn(k, "sub"));
          if (more.length) {
            const m = document.createElement("button");
            m.className = "bm-more";
            m.dataset.toggle = "m:" + key;
            const openMore = this.open.m === key;
            m.textContent = (openMore ? "\u25BE " : "\u25B8 ") + `More moons (${more.length})`;
            rows.push(m);
            if (openMore) for (const k of more) rows.push(btn(k, "sub2"));
          }
        }
      }
      if (!rows.length) continue;
      const isOpen = this.open.g === g;
      const h = head(g, label);
      if (isOpen) h.classList.add("open");
      out.push(h);
      if (isOpen) out.push(...rows);
    }
    return out;
  },
  // Clicks that only open or close something: true when handled here.
  click(ev) {
    const t = ev.target.closest("[data-toggle]");
    if (!t) return false;
    // Opening one closes the one that was open.
    const k = t.dataset.toggle, o = this.open;
    if (k.startsWith("p:")) {
      o.p = o.p === k.slice(2) ? null : k.slice(2);
      o.m = null;
    } else if (k.startsWith("m:")) o.m = o.m === k.slice(2) ? null : k.slice(2);
    else {
      o.g = o.g === k ? null : k;
      o.p = o.m = null;
    }
    this.dirty = true;
    return true;
  },
  // The list's height: at most 70% of the window, and on screen.
  fit(menu) {
    const r = menu.parentElement.getBoundingClientRect();
    const room = window.innerHeight - Math.max(0, r.top) - 12;
    menu.style.maxHeight = Math.max(160, Math.min(window.innerHeight * 0.7, room)) + "px";
  }
};

// Fly to a getTourTarget id and hold its view (the menu's live items).
let targetShot = function targetShot(id) {
  let last = null;
  return () => {
    const t = getTourTarget(id) || last;
    if (!t) return null;
    last = t;
    const d = Math.max(t.viewDistance || 0, (t.safeRadius || 0) * 1.3);
    return { pos: t.pos.clone().addScaledVector(t.viewDir, d), look: t.pos.clone() };
  };
};
let goToTarget = function goToTarget(rig, settings, id) {
  const t = typeof getTourTarget === "function" ? getTourTarget(id) : null;
  if (!t) return false;
  settings.focus = TourCheck.focusFor(t);
  rig.startShot(targetShot(id), 5, true);
  TourCheck.openPanel(id, t);
  return true;
};

