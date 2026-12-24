  // saturn-src/97-guided-tour.js
// Guided tour (Dec 2026 polish): the Tour button flies the stops in
// data/tour.json in order, with captions, and ends at home. Any click, drag or
// wheel on the view stops it where the camera is (CameraRig.interrupt).
// It drives the existing rig: the stop's body is picked as usual (focus), and
// the flight between stops is a shot (CameraRig.startShot) that owns the
// camera until it arrives, so nothing snaps:
//   - position: back out from the last stop to a height that sees both,
//     across, and in to the next (distance changing geometrically, each part
//     given time by how far it moves on screen, one eased progress for the
//     lot); never inside a body (pushed out to its safe radius, so the path
//     bends round it);
//   - aim: at a point a little ahead on the way, never turning faster than
//     30 degrees a second (eased in from rest);
//   - roll: none (the up vector is carried along, only squared to the aim),
//     except at the Earth and the places on it, which are rolled north-up
//     (the axis up the screen) no faster than the turn cap; at a body the
//     rig takes over with that same up.
// Leg time 4-10 s, growing with how far the leg moves on screen.
let TOUR_TURN = 30 * Math.PI / 180; // max turn rate, rad/s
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
    fetch("data/tour.json").then((r) => r.json()).then((j) => this.stops = j.stops || []).catch((e) => note && note(e));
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
      if (byUser) r.endShot();
      else r.shot = null;
    }
    // The places' own views come back (the tour moved some).
    for (const [k, v] of Object.entries(this._views || {})) if (k !== r.body) r.views[k] = v;
    r.tourHold = false;
    r.guided = false;
    r.moved = true;
    r._touch();
    TourCheck.closePanel();
    this._caption("");
    if (this.btn) this.btn.classList.remove("on");
  },
  _next() {
    for (;;) {
      const s = this.stops[this.i + 1];
      if (!s) return this.stop(false);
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
      if (r.s === "ok" || r.s === "wait" && !this.leg) break;
      this._skip(s, r.why);
    }
    this._leg(this.stops[this.i]);
    // The maps of the two after it start loading now.
    for (let k = 1; k <= 2; k++) if (this.stops[this.i + k]) this._check(this.stops[this.i + k], true);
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
    let d = Math.max(t.viewDistance || 0, (t.safeRadius || 0) * 1.3), dir = t.viewDir;
    // A spacecraft seen up close (its 3D model), from its sunlit side.
    const c = s.view && s.view.km > 0 && Spacecraft.byKey(s.target);
    if (c) {
      d = Math.max(s.view.km, (t.safeRadius || 0) * 1.3);
      dir = t.viewDir.clone().addScaledVector(c.sunDir, -t.viewDir.dot(c.sunDir));
      dir = dir.lengthSq() > 1e-6 ? dir.normalize().addScaledVector(c.sunDir, 0.8).normalize() : c.sunDir.clone();
    }
    return { pos: t.pos.clone().addScaledVector(dir, d), look: t.pos.clone() };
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
    let ref;
    if (prevS && prevS.target) {
      const id = prevS.target;
      ref = () => {
        const t = getTourTarget(id);
        return t ? t.pos : null;
      };
    } else if (pinfo) {
      const b = pinfo.b;
      ref = () => b.pos;
    } else ref = () => null;
    // The place's view: home, or the stop's own (mapped side, Earth's size).
    if (s.body) {
      const key = s.body;
      delete r.views[key];
      if (s.view && s.view.lat !== void 0 && r.planets && r.planets[key]) {
        r.views[key] = { lat: s.view.lat, lon: s.view.lon, alt: r.planets[key].cfg.home, moved: true, upL: null };
      }
      if (key === "earth" && s.view && s.view.screen) {
        // Earth s.view.screen of the screen height, the sunny side.
        const R = 6378, tanH = Math.tan(this.rig.camera.fov * Math.PI / 360);
        const alt = R / (s.view.screen * tanH) - R;
        const sub = _tourSky && _tourSky.subsolar || { lat: 0, lon: 0 };
        r.views.earth = { lat: clamp2(sub.lat, -60, 60), lon: wrap180(sub.lon - 25), alt, moved: true, upL: null };
      }
      st.focus = this.focusOf(key);
    } else {
      const t = getTourTarget(s.target);
      if (t) st.focus = TourCheck.focusFor(t);
    }
    const cam = r.camera;
    const from = {
      pos: cam.position.clone(),
      look: (r._look || new Vector3()).clone(),
      dir: cam.getWorldDirection(new Vector3()),
      up: cam.up.clone()
    };
    const L = {
      s,
      t: 0,
      time: 0,
      from,
      dir: from.dir.clone(),
      up: from.up.clone(),
      prevLook: from.look.clone(),
      arrived: false,
      hold: 0,
      dur: 0,
      ref,
      refOff: from.look.clone().sub(ref() || new Vector3()),
      // The Earth and the places on it: shown north-up.
      northUp: s.body === "earth" || !s.body && (getTourTarget(s.target) || {}).focus === 0
    };
    this.leg = L;
    r.startShot((dt, bodyPose) => this._fly(dt, bodyPose), 0.01, true);
    r.shot.tour = true;
    r.shot.owns = true;
    r.shot.moving = true;
    r.fly = null;
  },
  // Bodies to keep clear of: [centre, safe radius].
  _obstacles() {
    const list = [[new Vector3(), 6378 * 1.05 + 3]];
    const r = this.rig;
    if (r.sun) list.push([r.sun.pos, 696e3 * 1.05]);
    if (r.moon && r.moon.mesh.visible) list.push([r.moon.pos, 1737 * 1.05 + 2]);
    if (typeof planetBodies !== "undefined") {
      for (const pb of Object.values(planetBodies)) {
        if (!pb.placed || !pb.pos || !(pb.cfg.R > 50) || pb.cfg.craft) continue;
        const big = pb.cfg.axes ? Math.max(pb.cfg.R, ...pb.cfg.axes) : pb.cfg.R;
        list.push([pb.pos, big * 1.05 + 2]);
      }
    }
    return list;
  },
  _fly(dt, bodyPose) {
    const L = this.leg;
    if (!L) return null;
    const end = this._endPose(L.s, bodyPose);
    if (!end) return null;
    L.time += dt;
    const rel1 = end.pos.clone().sub(end.look);
    if (!L.dur) {
      // The leg in three parts, timed by how far each moves on the screen
      // (e-folds of distance; a pan of s at distance d counts s/d):
      // back out to a peak P that sees both ends, across at P, in to the
      // place. One eased progress runs through all three.
      L.rel0 = L.from.pos.clone().sub(L.from.look);
      L.sep = L.from.look.distanceTo(end.look);
      const d0 = Math.max(1e-3, L.rel0.length()), d1 = Math.max(1e-3, rel1.length());
      const P = Math.max(d0, d1, 0.6 * L.sep);
      L.l0 = Math.log(d0);
      L.l1 = Math.log(d1);
      L.lP = Math.log(P);
      L.a = L.lP - L.l0;
      L.p = Math.max(0.05, L.sep / P);
      L.b = L.lP - L.l1;
      L.C = L.a + L.p + L.b;
      // (Up to 10 s for the longest hops, e.g. Ceres to Vesta: 26 e-folds.)
      L.dur = clamp2(3 + 0.3 * L.C, 4, 10);
      // Log distance along the progress, corners rounded, ends exact.
      const K = 0.45, smin = (x, y) => -K * Math.log(Math.exp(-x / K) + Math.exp(-y / K));
      const raw = (s) => smin(smin(L.l0 + s, L.lP), L.lP - (s - L.a - L.p));
      const f0 = raw(0), fC = raw(L.C);
      L.logd = (s) => raw(s) + (L.l0 - f0) * (1 - s / L.C) + (L.l1 - fC) * (s / L.C);
    }
    // Where the last stop's point is now (it moves with its body).
    L.anchor0 = (L.ref() || new Vector3()).clone().add(L.refOff);
    if (!L.arrived) L.t = Math.min(1, L.t + dt / L.dur);
    const u = L.t;
    // Speed: eased in over the first quarter, steady, eased out over the
    // last (its peak only 4/3 of the average).
    const R = 0.25, k = 1 / (2 * R * (1 - R));
    const s = L.C * (u < R ? u * u * k : u < 1 - R ? (u - R / 2) / (1 - R) : 1 - (1 - u) * (1 - u) * k);
    // Across: while at the peak (eased in and out round it).
    // (Scaled to run exactly 0 to 1 over the leg, however short its parts.)
    const W = 0.6;
    const latRaw = (x) => smooth01((x - L.a + W) / (L.p + 2 * W));
    const lr0 = latRaw(0), lr1 = latRaw(L.C);
    const lat = clamp2((latRaw(s) - lr0) / Math.max(1e-6, lr1 - lr0), 0, 1);
    const A = L.anchor0.clone().lerp(end.look, lat);
    const d0 = Math.exp(L.l0), d1 = Math.exp(L.l1);
    const u0 = L.rel0.clone().divideScalar(d0), u1 = rel1.clone().divideScalar(d1);
    // Side it is seen from: turned from the start's to the end's, from
    // halfway up to halfway down.
    const ed = smooth01((s - 0.5 * L.a) / Math.max(1e-3, 0.5 * L.a + L.p + 0.5 * L.b));
    // While climbing, the side turns away from where it is going (no part
    // pointing at it), so the way out never heads at the next place.
    if (!L.cdir) {
      const eDir = end.look.clone().sub(L.anchor0);
      if (eDir.lengthSq() > 1e-9) {
        eDir.normalize();
        const c = u0.clone().addScaledVector(eDir, -Math.max(0, u0.dot(eDir)));
        if (c.lengthSq() < 1e-6) c.copy(Math.abs(eDir.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)).addScaledVector(eDir, -eDir.dot(Math.abs(eDir.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)));
        L.cdir = c.normalize();
      } else L.cdir = u0.clone();
    }
    const slerp = (p, q, k) => {
      const an = p.angleTo(q);
      if (an < 1e-6) return q.clone();
      const sa = Math.sin(an);
      if (sa < 1e-3) return p.clone().lerp(q, k).normalize();
      return p.clone().multiplyScalar(Math.sin((1 - k) * an) / sa).addScaledVector(q, Math.sin(k * an) / sa).normalize();
    };
    const climb = slerp(u0, L.cdir, smooth01(s / Math.max(0.5, L.a)));
    const dir = slerp(climb, u1, ed);
    const dist = Math.exp(L.logd(s));
    L.A = A.clone();
    L.E = end.look.clone();
    // A point a little ahead on the way, to look at.
    const ahead = L.anchor0.clone().lerp(end.look, Math.max(Math.min(1, lat + 0.2 * smooth01(s / 0.5)), smooth01((u - 0.6) / 0.4)));
    const pos = A.addScaledVector(dir, dist);
    // Never much nearer either end than the zoom of the moment (no rushing
    // past the place on the way up, or past the last one on the way down);
    // eased in and out over the first and last e-fold, so nothing jumps.
    for (const [c, k] of [[end.look, Math.min(1, s)], [L.anchor0, Math.min(1, L.C - s)]]) {
      const rad = 0.6 * dist * Math.max(0, k);
      const v = pos.clone().sub(c);
      const l = v.length();
      if (rad > 0 && l < rad) pos.copy(c).addScaledVector(l > 1e-9 ? v.divideScalar(l) : dir, rad);
    }
    // Keep clear of every body: the path bends round it smoothly (distance
    // from its centre l becomes sqrt(l^2 + r^2), never inside r), the bend
    // fading in and out over the first and last e-fold, where the camera
    // is at the stops' own safe views.
    const wb = clamp2(Math.min(s, L.C - s), 0, 1);
    if (wb > 0) {
      for (const [c, rad] of this._obstacles()) {
        const v = pos.clone().sub(c);
        const l = v.length();
        const r = rad * wb;
        pos.copy(c).addScaledVector(l > 1e-9 ? v.divideScalar(l) : dir, Math.sqrt(l * l + r * r));
      }
    }
    // Aim: at the point ahead (where it left, then across, then the place).
    const toEnd = end.look.clone().sub(pos).normalize();
    let want = ahead.sub(pos);
    want = want.lengthSq() > 1e-12 ? want.normalize() : toEnd;
    // Turn no faster than the cap, eased in over the first second.
    // (Timed by the smaller of the rig's clock and the real one.)
    const now = performance.now();
    const realDt = L.lastNow ? (now - L.lastNow) / 1e3 : dt;
    L.lastNow = now;
    const rate = TOUR_TURN * smooth01(L.time / 1.0) * 0.9;
    const a = L.dir.angleTo(want);
    if (a > 1e-6) {
      const step = Math.min(1, rate * Math.min(dt, realDt) / a);
      const q = new Quaternion().setFromUnitVectors(L.dir, want);
      const qs = new Quaternion().slerp(q, step);
      L.dir.applyQuaternion(qs).normalize();
    }
    // At the Earth: rolled to north-up (its axis up the screen; the world
    // frame is the Earth's, so that is +Y), no faster than the turn cap.
    // (Once arrived the hold does it, below.)
    this._northUp(L, Math.min(dt, realDt) * smooth01(L.time / 1.0), !L.arrived);
    // Otherwise no roll: carry the up vector, squared to the aim.
    L.up.addScaledVector(L.dir, -L.up.dot(L.dir));
    if (L.up.lengthSq() < 1e-8) L.up.copy(Math.abs(L.dir.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)).addScaledVector(L.dir, -L.dir.y);
    L.up.normalize();
    const lookPt = pos.clone().addScaledVector(L.dir, Math.max(1, pos.distanceTo(end.look)));
    // Arrived: at the place and facing it.
    if (!L.arrived && u >= 1 && L.dir.angleTo(toEnd) < (L.time > L.dur + 6 ? 0.03 : 0.003)) {
      L.arrived = true;
      this._arrive(L);
      if (L.s.body) return this._handOff(L, end);
    }
    if (L.arrived) {
      this.rig.shot.moving = false;
      // (Any roll to north-up still to do finishes while it holds.)
      L.dir.copy(toEnd);
      this._northUp(L, Math.min(dt, realDt), true);
      L.hold += dt;
      if (L.hold >= this._holdFor(L)) this._next();
      return { pos: end.pos, look: end.look, up: L.up };
    }
    return { pos, look: lookPt, up: L.up };
  },
  // Roll the carried up vector toward the Earth's north, at most the turn
  // cap (30 degrees a second), for the stops at the Earth.
  _northUp(L, dt, on) {
    if (!on || !L.northUp) return;
    const want = new Vector3(0, 1, 0).addScaledVector(L.dir, -L.dir.y);
    if (want.lengthSq() < 1e-6) return; // looking straight down the axis
    want.normalize();
    const up = L.up.clone().addScaledVector(L.dir, -L.up.dot(L.dir)).normalize();
    const a = up.angleTo(want);
    if (a < 1e-5) return L.up.copy(want);
    const step = Math.min(1, TOUR_TURN * 0.8 * dt / a);
    const q = new Quaternion().setFromUnitVectors(up, a > Math.PI - 1e-3 ? up.clone().applyAxisAngle(L.dir, 0.05) : want);
    L.up.copy(up.applyQuaternion(new Quaternion().slerp(q, step)).normalize());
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
    return L.s.hold || 6;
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
    // At the Earth the rig's own north-up reset finishes the roll (only a
    // little is left by now).
    if (L.northUp) r.rollHome = true;
    r.moved = true;
    r.fly = null;
    const self = this;
    // A waiting shot that hands the rig's own pose through (and counts the hold).
    r.shot = {
      tour: true,
      owns: false,
      moving: false,
      get(dt, bodyPose) {
        L.hold += dt;
        if (L.hold >= self._holdFor(L)) self._next();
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
    this._caption(this._text(L.s));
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
  _caption(text) {
    if (!this.cap) return;
    this.cap.textContent = text;
    this.cap.hidden = !text;
  }
};
  // </saturn-modules>
