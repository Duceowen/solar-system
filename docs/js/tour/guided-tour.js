  // saturn-src/97-guided-tour.js
// Guided tour: the Tour button flies the stops in data/tour.json, with
// captions, round and round until it is turned off. Any click, drag or wheel
// on the view stops it where the camera is (CameraRig.interrupt).
// The flights between stops are TourFlight's (tour-flight.js): zoom out, turn,
// zoom in. The first lap is the list as written; each one after that goes the
// other way, leaves some small stops out and takes in others ("extra"), and
// every visit picks a fresh angle and distance on the sunlit side.
// At a stop the camera drifts slowly round, and places with more than one view
// (the Sun's light, clouds or radar, magnetic fields) go through them.
let GuidedTour = {
  stops: null,
  active: false,
  i: -1,
  init(rig, settings) {
    this.rig = rig;
    this.settings = settings;
    this.btn = document.querySelector("#zoom .ztour");
    this.cap = document.getElementById("tourcap");
    if (this.btn) {
      this.btn.addEventListener("pointerdown", (ev) => ev.stopPropagation());
      this.btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        if (this.active) this.stop(true);
        else this.start();
      });
    }
    rig.onInterrupt = () => {
      if (this.active) this.stop(true);
    };
    fetch("data/tour.json").then((r) => r.json()).then((j) => {
      this.stops = j.stops || [];
      this.extra = j.extra || [];
    }).catch((e) => note && note(e));
  },
  focusOf(name) {
    if (name === "earth") return 0;
    if (name === "moon") return 1;
    if (name === "sun") return 2;
    for (const [f, k] of Object.entries(FOCUS_PLANETS)) if (k === name) return +f;
    return null;
  },
  // Can this stop be visited now, with something real to see or read there?
  // (TourCheck, tour-targets.js: "ok", "wait" while its map loads, or "no".)
  _check(s, load) {
    try {
      if (s.body && this.focusOf(s.body) === null) return TourCheck.no("not loaded");
      const r = s.body ? TourCheck.body(s.body, this.settings, s.view, load) : TourCheck.target(s.target, this.settings, load);
      // No picture of it: its own words must be there to read.
      if (r.s !== "no" && !this._text(s) && !r.real) return TourCheck.no("no info");
      return r;
    } catch (err) {
      if (typeof note === "function") note(err);
      return TourCheck.no("error");
    }
  },
  // from: index of the first stop (0, the Sun, from the button).
  start(from = 0) {
    if (!this.stops || !this.stops.length) return;
    const r = this.rig;
    if (r.shot) r.endShot();
    this._cur = null;
    this.active = true;
    this.skipped = [];
    this.skipWhy = {};
    this.visited = [];
    this.leg = null;
    this._waitFrom = 0;
    this._views = Object.assign({}, r.views);
    this._saved = { showFields: !!this.settings.showFields, sunView: this.settings.sunView | 0, planetViews: {} };
    for (const [k, pb] of Object.entries(r.planets || {})) this._saved.planetViews[k] = pb.view;
    this._seen = {};
    this.lap = 0;
    this.run = this._makeRun(0);
    r.tourHold = true;
    r.guided = true;
    this.i = (from | 0) - 1;
    if (this.btn) this.btn.classList.add("on");
    this._next();
  },
  stop(byUser) {
    if (!this.active) return;
    this.active = false;
    const r = this.rig;
    if (r.shot && r.shot.tour) {
      // (At a place the camera is the view's own already: nothing to ease.)
      if (byUser && r.shot.owns) {
        this._stayNear();
        r.endShot();
      } else r.shot = null;
    }
    // The places' own views come back (the tour moved some).
    for (const [k, v] of Object.entries(this._views || {})) if (k !== r.body) r.views[k] = v;
    r.tourHold = false;
    r.guided = false;
    r.moved = true;
    r._touch();
    this._endActs();
    r.tourFrom = null;
    TourCheck.closePanel();
    this._caption("");
    if (this.btn) this.btn.classList.remove("on");
  },
  // Stopped on the way: the camera stays with whichever world is nearer (for
  // its size), the one it was leaving or the one it was going to.
  _stayNear() {
    const r = this.rig, from = r.tourFrom, L = this.leg, f = this.focusOf(from);
    if (!L || L.arrived || f == null || from === r.body) return;
    const p = r.camera.position, far = (k) => {
      const i = r._info(k);
      return i ? p.distanceTo(i.b.pos) / i.R : p.length() / 6378;
    };
    if (far(from) >= far(r.body)) return;
    delete r.views[r.body];
    r.body = from;
    this.settings.focus = f;
  },
  // The stops of one lap.
  _makeRun(lap) {
    const all = this.stops, planets = ["sun", "mercury", "venus", "earth", "moon", "mars", "jupiter", "saturn", "uranus", "neptune"];
    if (!lap) return all.slice();
    const home = all.filter((s) => s.home);
    let run = all.filter((s) => !s.home && (planets.includes(s.body) || Math.random() < 0.6));
    const extra = (this.extra || []).slice();
    for (let n = 0; n < 5 && extra.length; n++) {
      const x = extra.splice(Math.floor(Math.random() * extra.length), 1)[0];
      const at = run.findIndex((s) => (s.body || s.target) === x.after);
      if (at >= 0) run.splice(at + 1, 0, x);
    }
    if (lap % 2) run.reverse();
    return run.concat(home);
  },
  _next() {
    for (let n = 0; n <= this.run.length + 1; n++) {
      const s = this.run[this.i + 1];
      if (!s) {
        // Round again, a different way.
        this.lap++;
        this.run = this._makeRun(this.lap);
        this.i = -1;
        this.skipped = [];
        this.visited = [];
        continue;
      }
      // Checked just before leaving. Its map still loading: wait here for up
      // to 8 s (this is called again each frame), then on to the one after.
      const r = this._check(s, true);
      if (r.s === "wait" && this.leg) {
        const now = performance.now();
        if (!this._waitFrom) this._waitFrom = now;
        if (now - this._waitFrom < 8e3) return;
      }
      this._waitFrom = 0;
      this.i++;
      if (r.s === "ok" || r.s === "wait" && !this.leg) {
        this._leg(s);
        // The maps of the two after it start loading now.
        for (let k = 1; k <= 2; k++) if (this.run[this.i + k]) this._check(this.run[this.i + k], true);
        return;
      }
      this._skip(s, r.why);
    }
    // Nothing can be shown just now: tried again in a few seconds.
    if (!this.leg) return this.stop(false);
    this.leg.hold = Math.min(this.leg.hold, this._holdFor(this.leg) - 5);
  },
  _skip(s, why) {
    this.skipped.push(s.body || s.target);
    this.skipWhy[s.body || s.target] = why;
  },
  // The camera pose wanted at a stop (world frame), given the rig's own pose
  // for its body this frame.
  _endPose(s, bodyPose) {
    if (s.body) return bodyPose;
    const t = getTourTarget(s.target) || this._lastT;
    if (!t) return null;
    this._lastT = t;
    let d = Math.max(t.viewDistance || 0, (t.safeRadius || 0) * 1.3), dir = t.viewDir.clone();
    // A spacecraft seen up close (its 3D model), from its sunlit side.
    const c = s.view && s.view.km > 0 && Spacecraft.byKey(s.target);
    if (c) {
      d = Math.max(s.view.km, (t.safeRadius || 0) * 1.3);
      dir.addScaledVector(c.sunDir, -t.viewDir.dot(c.sunDir));
      dir = dir.lengthSq() > 1e-6 ? dir.normalize().addScaledVector(c.sunDir, 0.8).normalize() : c.sunDir.clone();
    }
    const L = this.leg, N = Spacecraft._eclN || new Vector3(0, 1, 0);
    if (L && L.turn) dir.applyAxisAngle(N, L.turn);
    return { pos: t.pos.clone().addScaledVector(dir, d), look: t.pos.clone(), up: t.focus === 0 && t.pos.length() < 7e3 ? new Vector3(0, 1, 0) : N.clone() };
  },
  // This visit's view of a world: the sunlit side, a new angle each time,
  // not far from the way the camera comes in, near or far.
  _chooseView(s) {
    const r = this.rig, key = s.body, info = r._info();
    if (!info || key === "earth" || key === "roadster") return;
    const pb = info.b, mapped = s.view && s.view.lat !== void 0;
    const home = { lat: r.lat, lon: r.lon, alt: r.alt }, seen = this._seen[key] || (this._seen[key] = []);
    const from = CameraRig.dirOf(0, 0);
    { const ll = pb.latLonOfDir(r.camera.position.clone().sub(pb.pos).normalize()); from.copy(CameraRig.dirOf(ll.lat, ll.lon)); }
    let sun = null;
    if (key !== "sun" && _tourSky) sun = pb.latLonOfDir(_tourSky.sunDir.clone().multiplyScalar(_tourSky.sunDistKm).sub(pb.pos).normalize());
    let best = null, bs = Infinity;
    const rnd = (a, b) => a + Math.random() * (b - a);
    for (let n = 0; n < 16; n++) {
      let ll = home;
      if (mapped) ll = { lat: s.view.lat + rnd(-8, 8), lon: s.view.lon + rnd(-12, 12) };
      else if (n && sun) {
        const side = Math.random() < 0.5 ? -1 : 1;
        if (pb.cfg && pb.cfg.ring === true) ll = { lat: (sun.lat < 0 ? -1 : 1) * rnd(9, 32), lon: sun.lon + side * rnd(25, 65) };
        else if (Math.abs(sun.lat) > 45 || pb.cfg && pb.cfg.tourView) ll = { lat: home.lat + rnd(-14, 14), lon: home.lon + rnd(-18, 18) };
        else ll = { lat: clamp2(sun.lat + rnd(-28, 28), -60, 60), lon: sun.lon + side * rnd(15, 62) };
      } else if (n) ll = { lat: rnd(-18, 18), lon: rnd(-180, 180) };
      ll = { lat: clamp2(ll.lat, -85, 85), lon: wrap180(ll.lon) };
      const d = CameraRig.dirOf(ll.lat, ll.lon);
      if (pb.cfg && key !== "moon" && this._bad(key, ll)) continue;
      const again = seen.some((q) => q.angleTo(d) < 0.45);
      const score = d.angleTo(from) / Math.PI + Math.random() * 0.35 + (again ? 0.6 : 0) - (ll.lat === home.lat && pb.parentBody ? 0.25 : 0);
      if (score < bs) { bs = score; best = { ...ll, d }; }
    }
    if (!best) best = { ...home, d: CameraRig.dirOf(home.lat, home.lon) };
    seen.push(best.d);
    if (seen.length > 4) seen.shift();
    const [lo, hi] = r.zoomRange(), R = info.R;
    r.lat = best.lat;
    r.lon = best.lon;
    r.alt = clamp2((home.alt + R) * [0.72, 0.9, 1.15, 1.6][Math.floor(Math.random() * 4)] - R, Math.max(lo * 1.5, R * 0.6), hi * 0.9);
    r.upL = null;
    r.moved = true;
  },
  _bad(key, ll) {
    try {
      return TourCheck.body(key, this.settings, ll, false).s === "no";
    } catch (_) {
      return true;
    }
  },
  _leg(s) {
    const r = this.rig, st = this.settings;
    this._lastT = null;
    this._caption("");
    TourCheck.closePanel();
    // The last stop's point, followed as it moves (everything sweeps round
    // the Earth-fixed world frame), so the flight leaves it smoothly.
    const prevS = this._cur;
    this._cur = s;
    const pinfo = r._info();
    let ref = () => null;
    if (prevS && prevS.target) {
      const id = prevS.target;
      let last = null;
      ref = () => {
        const t = getTourTarget(id);
        return t ? last = t.pos : last;
      };
    } else if (pinfo) {
      const b = pinfo.b;
      ref = () => b.pos;
    }
    // Where it leaves stays drawn, with its moons, until it is out of sight.
    r.tourFrom = prevS && prevS.target || r.body;
    this._endActs(true);
    // The place's view: home, or the stop's own (_chooseView, on the way).
    if (s.body) {
      const key = s.body;
      delete r.views[key];
      if (key === "earth" && s.view && s.view.screen) {
        // About s.view.screen of the screen height, the sunny side.
        const R = 6378, tanH = Math.tan(this.rig.camera.fov * Math.PI / 360), j = this.lap ? 1 : 0;
        const alt = R / (s.view.screen * (1 + j * (Math.random() * 0.5 - 0.3)) * tanH) - R;
        const sub = _tourSky && _tourSky.subsolar || { lat: 0, lon: 0 };
        r.views.earth = { lat: clamp2(sub.lat + j * (Math.random() * 50 - 25), -60, 60), lon: wrap180(sub.lon - 25 + j * (Math.random() * 70 - 20)), alt, moved: true, upL: null };
      }
      st.focus = this.focusOf(key);
    } else {
      const t = getTourTarget(s.target);
      if (t) st.focus = TourCheck.focusFor(t);
    }
    const L = { s, arrived: false, hold: 0, turn: 0, spin: Math.random() < 0.5 ? -1 : 1, acts: [], frames: 0 };
    this.leg = L;
    L.flight = new TourFlight(r, ref, (bodyPose) => this._endPose(s, bodyPose));
    // (It was facing the target itself; Hubble moves far between two frames.)
    if (prevS && prevS.target) L.flight.off.set(0, 0, 0);
    r.startShot((dt, bodyPose) => this._fly(dt, bodyPose), 0.01, true);
    r.shot.tour = true;
    r.shot.owns = true;
    r.shot.moving = true;
    r.fly = null;
  },
  _fly(dt, bodyPose) {
    const L = this.leg;
    if (!L) return null;
    if (!L.arrived) {
      // (Two frames in, the place itself is where it belongs.)
      if (L.frames++ === 2 && L.s.body) this._chooseView(L.s);
      const p = L.flight.step(dt, bodyPose);
      if (!p) return null;
      if (L.flight.done) {
        L.arrived = true;
        L.up = p.up;
        L.at = p;
        this.rig.tourFrom = null;
        this._arrive(L);
        if (L.s.body) return this._handOff(L, p);
      }
      return p;
    }
    // Holding at a target: drifting slowly round it.
    this.rig.shot.moving = !L.gone;
    this._tick(L, dt);
    if (this.leg !== L) return this.leg && this.leg.flight.step(0, bodyPose);
    L.turn += L.spin * this._drift(L) * dt * 1.6 * Math.PI / 180;
    const end = this._endPose(L.s, bodyPose);
    return end && { pos: end.pos, look: end.look, up: L.flight.hold(dt, end) };
  },
  // The hold's clock: its views come and go, then on to the next place.
  _tick(L, dt) {
    L.hold += Math.min(dt, 0.1);
    for (const a of L.acts) {
      if (!a.on && L.hold >= a.t0 && L.hold < a.t1) {
        a.on = true;
        a.start();
        this._caption(L.text, a.label);
      } else if (a.on && !a.off && L.hold >= a.t1) {
        a.off = true;
        // (A world's own view goes back once it is far behind, out of sight.)
        if (a.late) (this._later || (this._later = [])).push(a.stop);
        else if (a.stop) a.stop();
        this._caption(L.text, "");
      }
    }
    if (L.hold >= this._holdFor(L)) this._next();
  },
  // 0 to 1: at rest on arriving and on leaving.
  _drift(L) {
    return L.gone ? 0 : smooth01(L.hold / 1.5) * smooth01((this._holdFor(L) - L.hold) / 1.5);
  },
  // What to go through while at a world: { label, start, stop, t0, t1 }.
  _plays(L) {
    const r = this.rig, st = this.settings, key = L.s.body, out = [];
    if (!key || L.s.home) return out;
    if (key === "sun") {
      // The plain Sun first, then two of its other lights, new ones each lap.
      const v = [1, 2, 3, 4], at = this.lap * 2;
      for (const k of [v[at % 4], v[(at + 1) % 4]]) out.push({ label: SUN_VIEWS[k].label, len: 6, start: () => r.tourSun = k });
      r.tourSun = 0;
      return out;
    }
    const pb = r.planets && r.planets[key];
    if (pb && pb.cfg.views) {
      const vs = pb.cfg.views, base = vs[pb.view];
      const alt = vs.map((v, i) => i).filter((i) => i !== pb.view && !vs[i].panelOnly && (vs[i].map !== base.map || vs[i].mode !== base.mode));
      if (alt.length) {
        const i = alt[this.lap % alt.length], was = pb.view;
        out.push({ label: vs[i].label, len: 7, start: () => pb.softView(i), late: true, stop: () => pb.softView(was) });
      }
    }
    // Magnetic fields, seen from far enough out: the giants, then others.
    const F = key === "jupiter" ? 1.7e6 : typeof FIELD_CFG !== "undefined" && FIELD_CFG[key] ? FIELD_CFG[key].zoom[1] : 0;
    if (F && !st.showFields && (key === "jupiter" ? this.lap % 2 === 0 : Math.random() < 0.4)) {
      const alt = r.alt;
      out.push({ label: "Magnetic field", len: 8, start: () => {
        st.showFields = true;
        if (alt < F) r.zoomTo(F);
      }, stop: () => {
        st.showFields = false;
      } });
    }
    return out;
  },
  // Leaving, or stopped: whatever was changed for show goes back.
  _endActs(soft) {
    for (const a of this.leg && this.leg.acts || []) if (a.on && !a.off) {
      a.off = true;
      if (a.late && soft) (this._later || (this._later = [])).push(a.stop);
      else if (a.stop) a.stop();
    }
    this.rig.tourSun = null;
    if (soft || !this._saved) return;
    this._later = [];
    for (const [k, v] of Object.entries(this._saved.planetViews)) {
      const pb = this.rig.planets[k];
      if (pb && pb.view !== v) pb.setView(v);
    }
  },
  _holdFor(L) {
    if (L.gone) return 0;
    // The Earth waits for its map before the clock starts: the base map
    // (sharp at the tour's distance) and any close-up imagery on its way
    // (none is fetched from that far out: "idle").
    const es = window.__earth;
    const mapWait = es && (!es.ready || !(es.textures && es.textures[0] && es.textures[0].w > 0) || es.detail === "loading");
    if (L.s.body === "earth" && mapWait && performance.now() - (L.waitFrom = L.waitFrom || performance.now()) < 2e4) {
      L.hold = 0;
      return 1;
    }
    return (L.s.hold || 6) + L.acts.reduce((a, x) => a + x.len, 0);
  },
  // A body stop: the rig takes the camera back (same place, same up), and
  // the tour waits there.
  _handOff(L, end) {
    const r = this.rig;
    const info = r._info();
    const up = L.up.clone();
    if (info) up.applyMatrix3(info.b.rot.clone().transpose());
    r.shot = null;
    r.upL = up;
    r.moved = true;
    r.fly = null;
    const self = this;
    // A waiting shot that hands the rig's own pose through (and counts the hold).
    r.shot = {
      tour: true,
      owns: false,
      moving: false,
      get(dt, bodyPose) {
        self._tick(L, dt);
        if (self.leg !== L) return self.leg && self.leg.flight.step(0, bodyPose);
        // (Shown next frame.)
        r._rotate(L.spin * self._drift(L) * dt * 1.6, 0);
        r.moved = true;
        return bodyPose;
      }
    };
    return { pos: end.pos, look: end.look, up: L.up };
  },
  _arrive(L) {
    // What it was for went away during the flight: straight on.
    const r = this._check(L.s, true);
    if (r.s === "no") {
      L.gone = true;
      return this._skip(L.s, r.why);
    }
    this.visited.push(L.s.body || L.s.target);
    L.text = this._text(L.s);
    this._caption(L.text);
    let t = L.s.hold || 6;
    L.acts = this._plays(L);
    for (const a of L.acts) {
      a.t0 = t;
      a.t1 = t += a.len;
    }
    // (The last one stays on until it leaves; field lines go a little before.)
    const z = L.acts[L.acts.length - 1];
    if (z) z.t1 = z.late || L.s.body === "sun" ? Infinity : t - 1.5;
    for (const f of (this._later || []).splice(0)) f();
    // A target's own info panel (a comet's, a belt's, a volcano's).
    if (L.s.target) TourCheck.openPanel(L.s.target, getTourTarget(L.s.target) || this._lastT);
  },
  _text(s) {
    let c = s.caption || "";
    const t = s.target ? getTourTarget(s.target) : null;
    if (c === "@info") {
      const pb = typeof planetBodies !== "undefined" && planetBodies[s.target || s.body];
      // (Its first sentence: short enough to read in the hold.)
      c = pb && pb.cfg.info ? (pb.cfg.info.match(/^.*?[.!?](\s|$)/) || [pb.cfg.info])[0].trim() : "";
    }
    const vals = {};
    if (t) {
      if (t.name) vals.name = t.name;
      if (Number.isFinite(t.mag)) vals.mag = t.mag.toFixed(1);
      if (Number.isFinite(t.flashes)) vals.flashes = String(t.flashes);
      if (t.info) vals.info = t.info;
      if (s.target === "voyager1" && t.pos) vals.lightHours = (t.pos.length() / 299792.458 / 3600).toFixed(1);
    }
    let missing = false;
    c = c.replace(/\{(\w+)\}/g, (_, k) => {
      if (vals[k] === void 0) missing = true;
      return vals[k] ?? "";
    });
    if (missing) return "";
    // First two sentences at most.
    const m = c.match(/^(.*?[.!?])(\s+.*?[.!?])?(\s|$)/);
    return m ? (m[1] + (m[2] || "")).trim() : c;
  },
  _caption(text, tag) {
    if (!this.cap) return;
    this.cap.textContent = text;
    this.cap.hidden = !text && !tag;
    if (tag) {
      const b = this.cap.appendChild(document.createElement("div"));
      b.className = "tc-view";
      b.textContent = tag;
    }
  }
};
  // </saturn-modules>
