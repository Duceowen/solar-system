  // Pioneer training: the Moon and Mars explorer (part of Learning mode).
  // Pins on real places; a click flies there and opens a panel with five short
  // bites (what it is, a fact, a danger, what we learned, the people), one at a
  // time. Missions send you to find a place on the globe. A logbook keeps the
  // stars (one per place and per mission) in localStorage.
  // Words and places: data/pioneer.json, written by
  // solar-wallpaper-builds/learn-src (facts and sources there and CREDITS.md).
  // Opens by itself with the Learning mode setting on, or by the Explore button.
  let Pioneer = {
    BITES: ["What is it?", "Cool fact", "Danger!", "What we learned", "Pioneers"],
    RANKS: [[0, "Cadet"], [4, "Scout"], [10, "Explorer"], [20, "Pathfinder"], [33, "Pioneer"]],
    FOCUS: { moon: 1, mars: 5 },
    KEY: "rte.pioneer",
    data: null,
    open: false,
    world: "moon",
    place: null, // the place open in the panel
    bite: 0,
    mission: null,
    said: null, // the last answer's result: "win" or "miss"
    tab: "places",
    log: { seen: {}, done: {} },
    pins: [],
    init(rig2, st) {
      this.rig = rig2;
      this.st = st;
      this.ui = document.getElementById("pioneer");
      this.layer = document.getElementById("pins");
      this.btn = document.querySelector(".zlearn");
      if (!this.ui || !this.layer || !this.btn) return;
      try {
        const l = JSON.parse(localStorage.getItem(this.KEY) || "{}") || {};
        this.log = { seen: Object.assign({}, l.seen), done: Object.assign({}, l.done) };
      } catch (_) {
      }
      const stop = (ev) => ev.stopPropagation();
      this.btn.addEventListener("pointerdown", stop);
      this.btn.addEventListener("click", (ev) => {
        stop(ev);
        if (this.on) this.close();
        else this.start();
      });
      this.ui.addEventListener("pointerdown", stop);
      this.ui.addEventListener("click", (ev) => {
        const b = ev.target.closest("button[data-act]");
        if (b) this.act(b.dataset.act, b.dataset.v);
      });
      this.layer.addEventListener("click", (ev) => {
        const b = ev.target.closest("button[data-place]");
        if (b) this.go(b.dataset.place);
      });
    },
    load() {
      if (this.data) return true;
      const d = loadJsonSync("data/pioneer.json?v=146");
      if (!d || !d.moon) return false;
      this.data = d;
      return true;
    },
    save() {
      try {
        localStorage.setItem(this.KEY, JSON.stringify(this.log));
      } catch (_) {
      }
    },
    start() {
      if (!this.load()) return;
      this.open = true;
      const b = this.rig.body;
      this.toWorld(b === "mars" ? "mars" : "moon");
    },
    close() {
      this.open = false;
      this.shut = true; // stays closed until Learning mode is switched on again
      this.rig.trip = null;
      this.rig.holdUntil = 0;
      this.place = this.mission = this.said = null;
      this.render();
    },
    toWorld(w) {
      this.world = w;
      this.place = this.mission = this.said = null;
      this.rig.interrupt();
      this.st.focus = this.FOCUS[w];
      this.render();
    },
    places() {
      return this.data[this.world].places;
    },
    find(id) {
      return this.places().find((p) => p.id === id);
    },
    seenAll(id) {
      return (this.log.seen[id] | 0) === 31;
    },
    stars() {
      let n = 0;
      for (const w of ["moon", "mars"]) {
        for (const p of this.data[w].places) if (this.seenAll(p.id)) n++;
        for (const m of this.data[w].missions) if (this.log.done[w + "." + m.id]) n++;
      }
      return n;
    },
    total() {
      return ["moon", "mars"].reduce((n, w) => n + this.data[w].places.length + this.data[w].missions.length, 0);
    },
    mark() {
      if (!this.place || this.mission) return;
      const id = this.place.id, was = this.log.seen[id] | 0;
      const now = was | 1 << this.bite;
      if (now === was) return;
      this.log.seen[id] = now;
      this.save();
    },
    // Fly to a place. On a mission its card stays shut, so it is not a give-away.
    go(id) {
      const p = this.find(id);
      if (!p) return;
      this.rig.interrupt();
      this.place = p;
      this.bite = 0;
      if (this.said === "miss") this.said = null;
      this.mark();
      this.rig.flyTo(p.lat, p.lon, p.alt);
      this.render();
    },
    act(a, v) {
      if (a === "close") return this.close();
      if (a === "world") return this.toWorld(v);
      if (a === "tab") this.tab = v;
      else if (a === "go") return this.go(v);
      else if (a === "bite") {
        this.bite = +v;
        this.mark();
      } else if (a === "list") {
        this.place = this.mission = this.said = null;
      } else if (a === "mission") {
        this.mission = this.data[this.world].missions.find((m) => m.id === v) || null;
        this.place = this.said = null;
      } else if (a === "pick" && this.mission && this.place) {
        this.said = this.mission.ok.includes(this.place.id) ? "win" : "miss";
        if (this.said === "win") {
          this.log.done[this.world + "." + this.mission.id] = 1;
          this.save();
        }
      } else if (a === "clear") this.asking = true;
      else if (a === "clear-no") this.asking = false;
      else if (a === "clear-yes") {
        this.asking = false;
        this.log = { seen: {}, done: {} };
        this.save();
      }
      this.render();
    },
    // ---- the panel -------------------------------------------------------------
    el(tag, cls, text, into) {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      if (into) into.appendChild(e);
      return e;
    },
    button(into, cls, text, act, v) {
      const b = this.el("button", cls, text, into);
      b.dataset.act = act;
      if (v != null) b.dataset.v = v;
      return b;
    },
    render() {
      const ui = this.ui;
      if (!ui) return;
      ui.replaceChildren();
      if (!this.open) return;
      const h = this.el("h3", "", null, ui);
      this.el("span", "", "Pioneer training", h);
      const x = this.button(ui, "pi-x", "×", "close");
      x.title = "Close";
      const tabs = this.el("div", "pi-tabs", null, ui);
      for (const [w, n] of [["moon", "Moon"], ["mars", "Mars"]]) this.button(tabs, w === this.world ? "on" : "", n, "world", w);
      if (this.mission) this.renderMission(ui);
      else if (this.place) this.renderPlace(ui);
      else this.renderList(ui);
      this.pinKey = "";
    },
    renderPlace(ui) {
      const p = this.place, i = this.bite, bits = this.log.seen[p.id] | 0;
      this.el("h4", "pi-name", p.name, ui);
      this.el("p", "pi-kind", p.kind, ui);
      const c = this.el("div", "pi-card pi-b" + i, null, ui);
      this.el("b", "", this.BITES[i], c);
      this.el("p", "", p.b[i], c);
      const dots = this.el("div", "pi-dots", null, ui);
      this.BITES.forEach((n, k) => {
        const b = this.button(dots, "pi-dot pi-b" + k + (k === i ? " on" : "") + (bits >> k & 1 ? " seen" : ""), "", "bite", k);
        b.title = n;
      });
      if (this.seenAll(p.id)) this.el("p", "pi-star", "Place explored!", ui);
      const row = this.el("div", "pi-row", null, ui);
      this.button(row, "", "Places", "list");
      if (i < 4) this.button(row, "main", "Next", "bite", i + 1);
      else {
        // Onward: the next place not yet explored, in list order.
        const L = this.places(), at = L.indexOf(p);
        const nx = [...L.slice(at + 1), ...L.slice(0, at)].find((q) => !this.seenAll(q.id));
        if (nx) this.button(row, "main", nx.name, "go", nx.id);
      }
      this.live = this.el("p", "pi-live", "", ui);
      this.radio = this.el("p", "pi-live", "", ui);
      this.el("p", "pn-credit", (I18N.exact && I18N.exact.get("Source: {s}") || "Source: {s}").replace("{s}", () => p.src), ui).setAttribute("data-noi18n", "");
      this.liveKey = "";
    },
    renderMission(ui) {
      const m = this.mission, p = this.place;
      this.el("h4", "pi-name", m.title, ui);
      const win = this.said === "win";
      const c = this.el("div", "pi-card " + (win ? "pi-b3" : "pi-b1"), null, ui);
      this.el("b", "", win ? "Mission complete!" : "Your mission", c);
      this.el("p", "", win ? m.win : m.ask, c);
      if (this.said === "miss") {
        const d = this.el("div", "pi-card pi-b2", null, ui);
        this.el("b", "", "Not here. Here is a clue:", d);
        this.el("p", "", m.hint, d);
      }
      if (!win) {
        if (p) this.el("p", "pi-kind", p.name, ui);
        else this.el("p", "pi-kind", "Fly to a place on the globe, then press the button.", ui);
      }
      const row = this.el("div", "pi-row", null, ui);
      this.button(row, "", win ? "Missions" : "Leave mission", "list");
      if (!win && p) this.button(row, "main", "Pick this place", "pick");
    },
    renderList(ui) {
      const D = this.data[this.world], n = this.stars(), all = this.total();
      const rank = this.RANKS.filter((r) => n >= r[0]).pop(), next = this.RANKS.find((r) => n < r[0]);
      const log = this.el("div", "pi-log", null, ui);
      this.el("b", "", tx("Rank: {r}", { r: rank[1] }), log).setAttribute("data-noi18n", "");
      this.el("span", "", `${n} of ${all} stars`, log);
      const bar = this.el("div", "pi-bar", null, ui);
      this.el("i", "", null, bar).style.width = 100 * n / all + "%";
      if (next) this.el("p", "pi-kind", tx("Next rank: {r}", { r: next[1] }), ui).setAttribute("data-noi18n", "");
      else this.el("p", "pi-star", "Every place explored, every mission done. The next footprints could be yours.", ui);
      const tabs = this.el("div", "pi-tabs pi-sub", null, ui);
      this.button(tabs, this.tab === "places" ? "on" : "", "Places", "tab", "places");
      this.button(tabs, this.tab === "missions" ? "on" : "", "Missions", "tab", "missions");
      const list = this.el("div", "pi-list", null, ui);
      if (this.tab === "places") {
        this.el("p", "pi-kind", "Click a pin on the globe, or choose a place here.", list);
        for (const p of D.places) this.item(list, p.name, this.seenAll(p.id), "go", p.id);
      } else for (const m of D.missions) this.item(list, m.title, this.log.done[this.world + "." + m.id], "mission", m.id);
      if (n || Object.keys(this.log.seen).length) {
        const row = this.el("div", "pi-row pi-small", null, ui);
        if (this.asking) {
          this.el("span", "", "Clear the whole logbook?", row);
          this.button(row, "", "Yes, clear it", "clear-yes");
          this.button(row, "", "Keep it", "clear-no");
        } else this.button(row, "", "Start again", "clear");
      }
    },
    item(into, text, done, act, v) {
      const b = this.button(into, "pi-item" + (done ? " done" : ""), null, act, v);
      this.el("i", "", done ? "★" : "☆", b);
      this.el("span", "", text, b);
    },
    // ---- every frame (the main view) -------------------------------------------
    tick(dt) {
      if (!this.ui) return;
      const r = this.rig, st = this.st, at = r.body;
      const here = at === "moon" || at === "mars";
      this.btn.classList.toggle("off", !(here || at === "earth"));
      this.btn.classList.toggle("dim", !this.on);
      if (!st.learning) this.shut = false;
      else if (here && !this.open && !this.shut && !r.guided && this.load()) {
        this.open = true;
        this.world = at;
        this.render();
      }
      // Gone to another world by the body list: follow, or step aside.
      if (this.open && here && at !== this.world && (st.focus | 0) === this.FOCUS[at]) {
        this.world = at;
        this.place = this.mission = this.said = null;
        this.render();
      }
      const on = this.open && at === this.world && !r.guided;
      if (this.on !== on) {
        this.on = on;
        this.ui.hidden = this.layer.hidden = !on;
        document.body.classList.toggle("pioneering", on);
      }
      // The explorer light: a soft lamp on the night side, only in here.
      const lamp = on && r._info() ? 1 : 0;
      this.lamp = (this.lamp || 0) + (lamp - (this.lamp || 0)) * (1 - Math.exp(-(dt || 0) * 2));
      if (this.lamp < 1e-3) this.lamp = 0;
      for (const b of [r.moon, r.planets && r.planets.mars]) {
        const u = b && b.mat && b.mat.uniforms.uLamp;
        if (u) u.value = this.lamp;
      }
      if (!on) return;
      // Reading is not idling: hold the view here for ten minutes.
      if (this.held !== this.place) {
        this.held = this.place;
        r.holdUntil = this.place ? performance.now() + 6e5 : 0;
      }
      const info = r._info();
      if (!info) return;
      this.movePins(info);
      if (this.place && !this.mission && performance.now() > (this._live || 0)) {
        this._live = performance.now() + 1e3;
        this.liveText(info);
      }
    },
    liveText(info) {
      const p = this.place, b = info.b, sun = b.mat.uniforms.uSun.value;
      const up = Math.round(Math.asin(clamp2(b.worldDir(p.lat, p.lon).dot(sun), -1, 1)) * 180 / Math.PI);
      const s = b.pos.length() / 299792.458; // the Earth is at the centre of the scene
      const day = up > 0 ? `Day here now. The Sun is ${up}° up.` : "Night here now. Your explorer light is on.";
      const call = s < 90 ? `A radio call from Earth takes ${s.toFixed(1)} seconds.` : `A radio call from Earth takes ${Math.round(s / 60)} minutes.`;
      if (day + call === this.liveKey) return;
      this.liveKey = day + call;
      this.live.textContent = day;
      this.radio.textContent = call;
    },
    movePins(info) {
      const key = this.world + (this.place ? this.place.id : "") + (this.mission ? this.mission.id : "") + this.said;
      if (key !== this.pinKey) {
        this.pinKey = key;
        this.layer.replaceChildren();
        this.pins = this.places().map((p) => {
          const b = this.el("button", "pi-pin" + (p === this.place ? " cur" : "") + (this.seenAll(p.id) ? " done" : ""), null, this.layer);
          b.dataset.place = p.id;
          this.el("i", "", null, b);
          return { p, b, s: this.el("span", "", p.name, b) };
        });
      }
      const cam = this.rig.camera, W = this.layer.clientWidth, H = this.layer.clientHeight;
      cam.updateMatrixWorld();
      const taken = [];
      // The open place gets its name first; the others where there is room.
      for (const q of [...this.pins].sort((a, b) => (b.p === this.place) - (a.p === this.place))) {
        const d = info.b.worldDir(q.p.lat, q.p.lon);
        const v = d.clone().multiplyScalar(info.R).add(info.b.pos);
        const face = d.dot(cam.position.clone().sub(v).normalize());
        v.project(cam);
        const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
        const show = face > 0.06 && v.z < 1 && x > 0 && x < W && y > 0 && y < H;
        if (q.show !== show) {
          q.show = show;
          q.b.style.display = show ? "" : "none";
        }
        if (!show) continue;
        q.b.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
        if (!q.w || q.t !== q.s.textContent) {
          q.t = q.s.textContent;
          q.w = q.s.offsetWidth || 100;
        }
        const box = [x - 12, y - 13, x + 16 + q.w, y + 13];
        const clash = taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1]);
        if (q.hid !== clash) {
          q.hid = clash;
          q.s.style.visibility = clash ? "hidden" : "";
        }
        taken.push(clash ? [x - 12, y - 13, x + 12, y + 13] : box);
      }
    }
  };
