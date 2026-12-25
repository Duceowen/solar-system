  // saturn-src/50-spacecraft.js
// ---- Spacecraft: live positions and travel paths (bundle-style) -----------
// Data: data/spacecraft.json (one row per craft: names, Horizons ids, centres,
// tiers, info and status text, tour fields), and three caches the fetcher
// (fetcher/fetch_spacecraft.py, from the hourly task) writes from JPL Horizons:
//   data/spacecraft-ephem.json  live, daily: 48 h of hourly vectors round each
//                               craft's liveCenter (+ Earth range "rg")
//   data/hubble-ephem.json      Hubble, hourly: 3 h at 1 min steps
//   data/spacecraft-paths.json  travel paths, weekly (loaded only when a path
//                               is wanted, or a craft has no live data)
// The live caches are read through makeMoonEphem / _satCacheState (10-ephem.js,
// per-record step), re-read hourly like the moon caches.
// Positions follow the planets' convention: what we see now, i.e. the craft
// where it was one light-time ago (Sun-centred: C(t - lt) - Earth(t); a
// planet's craft round PlanetBody.pos at the planet's light-time; Earth's
// craft at t). The Roadster has no light-time, as RoadsterBody always had.
//
// Interface for other modules (global `Spacecraft`):
//   Spacecraft.list        [craft]; each craft:
//     key, cfg (its spacecraft.json row), world (Vector3, world km, true
//     position), earthRangeKm (Horizons Earth-centred range when cached),
//     lightSec (one-way light time), dataDate (Date the data was fetched),
//     stale (true: no live data, position from older cached data), placed,
//     group (Group placed at the craft every frame; its axes: x = J2000
//     equinox, y = ecliptic north; for 3D models), camDist (km from the
//     camera of the pane being drawn), sunDir (unit world vector to the Sun),
//     modelShown (set true while a model shows: the marker hides)
//   Spacecraft.byKey(k), Spacecraft.selected (key or null),
//   Spacecraft.infoExtras = {} key -> fn(craft) -> DOM node or HTML, appended
//     to that craft's info panel (called about once a second; return the same
//     node to keep it), Spacecraft.labelExtras = {} key -> fn(craft) -> label
//     text (null keeps the name).
//   spacecraftTourTarget(key) -> {pos: Vector3 world, safeRadius, viewDistance,
//     viewDir: Vector3 world unit, from the craft toward the camera} or null.
// Small bodies (70-smallbodies.js) ride on this too: their rows, markers,
// labels, paths, panels; Spacecraft.setDynamic(kind, rows) for the comets and
// flybys of the day; focusPanels[focusKey] -> () => {title, node} | null for a
// panel of a place that is no craft (the Earth's flyby list); pickExtra for
// clicks on a belt or a shower radiant.
// app.js hooks: spacecraftFocusInit (after FOCUS_SUB), spacecraftFocusList and
// spacecraftMenuHead (body picker), spacecraftInit (start-up),
// Spacecraft.update (frame loop), spacecraftHelio (roadsterHelio).
let SC_LIGHT_KMS = 299792.458;
// Markers, labels and paths farther than this from the camera are drawn
// pulled in toward it along the same line of sight (the camera's far plane is
// 4e9 km; Voyager 1 is 2.6e10 km away). On screen nothing changes.
let SC_FAR_KM = 3e9;
let SpacecraftEphem = makeMoonEphem("data/spacecraft-ephem.json");
let HubbleEphem = makeMoonEphem("data/hubble-ephem.json");
let SC_TABLE = null;
// Rows: the spacecraft (data/spacecraft.json), then the small bodies'
// fixed rows (data/dwarf_planets.json, saturn-src/70-smallbodies.js:
// smallBodyRows). Comets and flybys come and go: Spacecraft.setDynamic.
// Row fields beyond the craft's: eph "sb" (positions from
// data/smallbody-ephem.json, record key recId), group (the picker heading:
// "craft" or "sb"), parentKey (placed round that PlanetBody), sub (indented
// in the picker), orbitKey (orbit line from SBDB elements), pathAlpha,
// pathFade [km, km] (the path fades out as the camera comes within these),
// kind (dwarf, visitor, comet, neo).
let spacecraftTable = function spacecraftTable() {
  if (SC_TABLE === null) {
    const j = typeof loadJsonSync === "function" ? loadJsonSync("data/spacecraft.json") : null;
    SC_TABLE = j && Array.isArray(j.craft) ? j.craft.filter((c) => c && c.key && c.horizons) : [];
    if (typeof smallBodyRows === "function") SC_TABLE = SC_TABLE.concat(smallBodyRows());
  }
  return SC_TABLE;
};
// Travel paths: the spacecraft's file and the small bodies' (comets,
// visitors, flybys), the same format, merged by key.
let SC_PATH_FILES = ["data/spacecraft-paths.json", "data/smallbody-paths.json"];
let SC_PATHS = { rec: {}, generated: "", loading: null, at: 0, wanted: false };
let scPathsLoad = function scPathsLoad(force) {
  const now = Date.now();
  if (SC_PATHS.loading || (!force && SC_PATHS.at && now - SC_PATHS.at < 864e5)) return;
  SC_PATHS.at = now;
  SC_PATHS.loading = Promise.all(SC_PATH_FILES.map((u) => fetch(u + "?t=" + now).then((r) => (r && r.ok ? r.json() : null)).catch(() => null))).then((js) => {
    const gen = js.map((j) => (j && j.generated) || "").join("|");
    if (gen === SC_PATHS.generated) return;
    const rec = {};
    for (const j of js) {
      if (!j || !j.craft) continue;
      for (const [k, p] of Object.entries(j.craft)) {
        if (!p || !Array.isArray(p.d) || !(p.n > 1)) continue;
        const rows = new Float64Array(p.n * 3);
        let x = 0, y = 0, z = 0;
        for (let i = 0; i < p.n; i++) {
          x += p.d[i * 3]; y += p.d[i * 3 + 1]; z += p.d[i * 3 + 2];
          rows[i * 3] = x * p.unit; rows[i * 3 + 1] = y * p.unit; rows[i * 3 + 2] = z * p.unit;
        }
        rec[k] = { t0: p.t0, stepMs: p.stepMs, n: p.n, rows, events: p.events || [], frame: p.frame || "icrf", center: p.center, fetched: p.fetched };
      }
    }
    SC_PATHS.rec = rec;
    SC_PATHS.generated = gen;
    for (const c of Spacecraft.list) c._pathStale = true;
    Spacecraft._labelsDirty = true;
  }).catch(() => {}).finally(() => {
    SC_PATHS.loading = null;
  });
};
// An orbit line from SBDB elements (sbOrbitPath, 70-smallbodies.js), in the
// travel-path format: a whole lap, the object half way along it.
let scPathRec = function scPathRec(c, date) {
  const rec = SC_PATHS.rec[c.key];
  if (rec) return rec;
  if (!c.cfg.orbitKey || typeof sbOrbitPath !== "function") return null;
  const day = Math.floor(date.getTime() / 864e5);
  if (!c._orbRec || c._orbRec.day !== day) {
    c._orbRec = sbOrbitPath(c.cfg.orbitKey, date, day);
    // Dots on the line (where the Earth crosses a meteor parent's orbit).
    if (c._orbRec && c.cfg.crossings) c._orbRec.events = c.cfg.crossings;
  }
  return c._orbRec;
};
let scCenter = function scCenter(s) {
  return String(s || "").replace(/^500@/, "@");
};
// Cubic (Catmull-Rom) point on a path at fractional row k.
let scPathPoint = function scPathPoint(rec, k, out) {
  const n = rec.n, R = rec.rows;
  const i = Math.max(0, Math.min(n - 2, Math.floor(k)));
  const s = k - i;
  const i0 = Math.max(0, i - 1), i3 = Math.min(n - 1, i + 2);
  for (let c = 0; c < 3; c++) {
    const p0 = R[i0 * 3 + c], p1 = R[i * 3 + c], p2 = R[(i + 1) * 3 + c], p3 = R[i3 * 3 + c];
    out[c] = p1 + 0.5 * s * (p2 - p0 + s * (2 * p0 - 5 * p1 + 4 * p2 - p3 + s * (3 * (p1 - p2) + p3 - p0)));
  }
  return out;
};
let Spacecraft = {
  list: [],
  selected: null,
  infoExtras: {},
  labelExtras: {},
  focusPanels: {},
  _by: {},
  // A second focus key for a craft (the Roadster's outside view; focus 15 is
  // its driver's seat) -> the craft's key.
  _alias: {},
  _memo: NaN,
  byKey(k) {
    return this._by[k] || this._by[this._alias[k]] || null;
  },
  // The craft's state round its liveCenter at ms: the live Horizons cache,
  // else the weekly path (same centre), else the last live rows carried on
  // (only for craft round the Sun, which move in near straight lines).
  // The centre a craft's live record is round: the record's own (a small
  // body's record may switch to Earth-centred during a flyby), else its row's.
  _cen(c) {
    const d = c._m._eph.data, r = d && d.moons && d.moons[c.id];
    return scCenter((r && r.center) || c.cfg.liveCenter);
  },
  _state(c, ms) {
    const s = _satCacheState(c._m, ms);
    if (s) return { p: s.p, v: s.v, live: true };
    const rec = SC_PATHS.rec[c.key];
    if (!rec && (c.cfg.path || c.cfg.kind)) {
      SC_PATHS.wanted = true;
      scPathsLoad();
    }
    if (rec && scCenter(rec.center) === this._cen(c)) {
      const k = (ms - rec.t0) / rec.stepMs;
      if (k >= 0 && k <= rec.n - 1) return { p: scPathPoint(rec, k, [0, 0, 0]), live: false, fetched: rec.fetched };
      if (this._cen(c) === "@10" && k > rec.n - 1 && k < rec.n - 1 + 60 * 864e5 / rec.stepMs) {
        const a = scPathPoint(rec, rec.n - 2, [0, 0, 0]), b = scPathPoint(rec, rec.n - 1, [0, 0, 0]), u = k - (rec.n - 1);
        return { p: [b[0] + (b[0] - a[0]) * u, b[1] + (b[1] - a[1]) * u, b[2] + (b[2] - a[2]) * u], live: false, fetched: rec.fetched };
      }
    }
    const d = c._m._eph.data, r = d && d.moons && d.moons[c.id];
    if (r && r.rows && r.rows.length && this._cen(c) === "@10") {
      const step = r.stepMs || d.stepMs;
      const last = r.rows.length - 1;
      const k = (ms - r.t0) / step;
      const row = k < 0 ? r.rows[0] : r.rows[last];
      const dt = (ms - (r.t0 + (k < 0 ? 0 : last) * step)) / 1e3;
      if (Math.abs(dt) < 120 * 864e2) return { p: [row[0] + row[3] * dt, row[1] + row[4] * dt, row[2] + row[5] * dt], live: false, fetched: r.fetched };
    }
    // A small body's moon (Dysnomia, Weywot, Vanth) whose rows are days old:
    // two-body motion round its parent from the nearest cached state.
    if (r && r.rows && r.rows.length > 13 && c.cfg.group === "sb" && c.cfg.parentKey && typeof sbMoonKepler === "function") {
      const p = sbMoonKepler(r, r.stepMs || d.stepMs, ms);
      if (p) return { p, live: false, fetched: r.fetched };
    }
    // A small body with SBDB elements and no live data (offline for days):
    // two-body motion from those elements, marked with their date.
    if (c.cfg.orbitKey && this._cen(c) === "@10" && typeof sbOrbitState === "function") {
      const o = sbOrbitState(c.cfg.orbitKey, ms);
      if (o) return { p: o.p, v: o.v, live: false, fetched: o.fetched };
    }
    // The Roadster: the old built-in Horizons table (2026-2032).
    if (c.key === "roadster" && typeof roadsterHelio === "function") {
      const t = roadsterHelio(new Date(ms));
      if (t) return { p: t.p.map((v) => v * AU_KM), live: false };
    }
    return null;
  },
  _rg(c, ms) {
    const d = c._m._eph.data, r = d && d.moons && d.moons[c.id];
    const g = r && r.rg;
    if (!g || !g.km || g.km.length < 2) return NaN;
    const k = (ms - g.t0) / g.stepMs;
    if (!(k >= 0 && k <= g.km.length - 1)) return NaN;
    const i = Math.min(Math.floor(k), g.km.length - 2);
    return g.km[i] + (g.km[i + 1] - g.km[i]) * (k - i);
  },
  // Everything that depends only on the date (shared by the panes).
  _compute(sky2) {
    const date = sky2.date, ms = date.getTime();
    if (ms === this._memo && sky2 === this._sky) return;
    this._memo = ms;
    this._sky = sky2;
    const rotQ = rotationEqjEqd(date);
    const toW = (x, y, z) => geographicFromEquatorial(RotateVector(rotQ, { x, y, z }), sky2.gast);
    const B = this._B = [toW(1, 0, 0), toW(0, 1, 0), toW(0, 0, 1)];
    const eps = 23.4392911 * Math.PI / 180;
    this._eclN = toW(0, -Math.sin(eps), Math.cos(eps)).normalize();
    const e = HelioVector(Body.Earth, date);
    const E = this._E = [e.x * AU_KM, e.y * AU_KM, e.z * AU_KM];
    this._sunW = (this._sunW || new Vector3()).copy(sky2.sunDir).multiplyScalar(sky2.sunDistKm);
    const PB = this._pb || {};
    const g = [0, 0, 0];
    for (const c of this.list) {
      const cen = this._cen(c);
      let s = null, par = null;
      if (cen === "@10") {
        let lt = c.key === "roadster" ? 0 : c.lightSec || 0;
        for (let it = 0; it < 2; it++) {
          s = this._state(c, ms - lt * 1e3);
          if (!s) break;
          g[0] = s.p[0] - E[0]; g[1] = s.p[1] - E[1]; g[2] = s.p[2] - E[2];
          if (c.key === "roadster") break;
          lt = Math.hypot(g[0], g[1], g[2]) / SC_LIGHT_KMS;
        }
      } else if (cen === "@399") {
        s = this._state(c, ms);
        if (s) { g[0] = s.p[0]; g[1] = s.p[1]; g[2] = s.p[2]; }
      } else {
        par = PB[c.cfg.parentKey || { "@199": "mercury", "@299": "venus", "@499": "mars", "@599": "jupiter", "@699": "saturn", "@799": "uranus", "@899": "neptune" }[cen]];
        // A small body's moon (Dysnomia): round its parent's row, placed
        // earlier in this same pass (the planet body's position may be a
        // frame old, and far out the turning world frame sweeps it fast).
        const prow = c.cfg.parentKey && this._by[c.cfg.parentKey];
        if (prow && prow.placed) par = { pos: prow.world, lightSec: prow.lightSec, placed: true };
        if (par && par.placed) s = this._state(c, ms - (par.lightSec || 0) * 1e3);
      }
      c.placed = !!s;
      c.helio = cen === "@10" && s ? s.p : null;
      c.vel = s && s.v ? s.v : null;
      if (!s) continue;
      const p = par ? s.p : g;
      const w = c.world;
      w.set(B[0].x * p[0] + B[1].x * p[1] + B[2].x * p[2], B[0].y * p[0] + B[1].y * p[1] + B[2].y * p[2], B[0].z * p[0] + B[1].z * p[1] + B[2].z * p[2]);
      if (par) w.add(par.pos);
      // Geocentric J2000 vector (for checks): the world frame turned back.
      c.eqj = [w.dot(B[0]), w.dot(B[1]), w.dot(B[2])];
      c.stale = !s.live;
      const rec = c._m._eph.data && c._m._eph.data.moons && c._m._eph.data.moons[c.id];
      const f = s.live ? rec && rec.fetched : s.fetched;
      if (f !== c._fetched) {
        c._fetched = f;
        c.dataDate = f ? new Date(f) : null;
      }
      const rg = this._rg(c, ms);
      c.earthRangeKm = isFinite(rg) && s.live ? rg : w.length();
      c.lightSec = c.earthRangeKm / SC_LIGHT_KMS;
      c.sunDir.copy(this._sunW).sub(w).normalize();
      c.sunKm = cen === "@10" ? Math.hypot(s.p[0], s.p[1], s.p[2]) : NaN;
      // The group: at the craft, x = J2000 equinox, y = ecliptic north.
      const X = B[0], Y = this._eclN;
      const Z = this._tmpZ || (this._tmpZ = new Vector3());
      Z.crossVectors(X, Y);
      c.group.matrix.set(X.x, Y.x, Z.x, w.x, X.y, Y.y, Z.y, w.y, X.z, Y.z, Z.z, w.z, 0, 0, 0, 1);
      c.group.matrixWorldNeedsUpdate = true;
    }
  },
  // Is the camera inside a show rule ({near, km, minKm}; null = always)?
  _rule(r, cam) {
    if (!r) return true;
    let d;
    if (r.near === "earth") d = cam.length();
    else {
      const pb = this._pb && this._pb[r.near];
      if (!pb || !pb.placed) return false;
      d = cam.distanceTo(pb.pos);
    }
    return (!(r.km > 0) || d < r.km) && (!(r.minKm > 0) || d > r.minKm);
  },
  // Per pane, after the camera has moved.
  update(sky2, settings, camera2, rig2) {
    if (!this.list.length || !this._markers) return;
    this._compute(sky2);
    const cam = camera2.position;
    const focus = rig2 && rig2.body;
    const pos = this._markers.geometry.attributes.position.array;
    const col = this._markers.geometry.attributes.color.array;
    const orbitsOn = settings.showOrbits !== false;
    const camEarth = cam.length();
    const tmp = this._tmpV || (this._tmpV = new Vector3());
    this.list.forEach((c, i) => {
      c.camDist = c.placed ? cam.distanceTo(c.world) : Infinity;
      // A small body drawn for real (Ceres, Eris, Dysnomia...): its dot and
      // name give way once it is more than a speck (a moon's name comes from
      // the moons' own labels as soon as it is drawn).
      const body = c.cfg.group === "sb" && this._pb[c.cfg.focusKey || c.key];
      if (body && !body.craft) c.modelShown = !!body.visible && (!!body.cfg.parent || body.radius > 0.01 * c.camDist);
      const show = c.cfg.show || {};
      const markerOn = c.placed && ((focus === c.key || focus === c.cfg.focusKey || rig2 && rig2.tourFrom === c.key) || this._rule(show.marker, cam));
      c.visible = markerOn;
      c.group.visible = c.placed;
      tmp.copy(c.world).sub(cam);
      const L = tmp.length();
      if (L > SC_FAR_KM) tmp.multiplyScalar(SC_FAR_KM / L);
      pos[i * 3] = tmp.x; pos[i * 3 + 1] = tmp.y; pos[i * 3 + 2] = tmp.z;
      col[i * 4 + 3] = !markerOn ? 0 : body && !body.craft && body.visible ? 1 - smooth01((body.radius / Math.max(1, c.camDist) / pixelAngle(camera2) - 1.5) / 4) : c.modelShown ? 0 : 1;
      this._labelPos[i].copy(cam).add(tmp);
      // Label: tier 1 always; tier 2 when zoomed out among the planets or
      // near the craft (or inside its marker rule); tier 3 only close in.
      const t = c.cfg.tier || 2;
      let lab = markerOn && !c.modelShown;
      if (lab && t === 2) lab = (focus === c.key || focus === c.cfg.focusKey) || c.camDist < 5e7 || (show.marker ? true : camEarth > 2e6);
      else if (lab && t >= 3) lab = (focus === c.key || focus === c.cfg.focusKey) || c.camDist < 3e6 || (this._cen(c) === "@399" && camEarth > 3e5 && camEarth < 2e7);
      const item = this._labelGroup.list[i];
      item._on = lab;
      const ex = this.labelExtras[c.key];
      const txt = (ex && ex(c)) || c.cfg.name;
      if (item.name !== txt) item.name = txt;
      // The path: lazily built, faded as the camera closes in on the craft.
      const hasPath = !!(c.cfg.path || c.cfg.orbitKey || c.cfg.kind);
      const pr = hasPath ? show.path : null;
      let want = orbitsOn && c.placed && hasPath && ((focus === c.key || focus === c.cfg.focusKey) || (c.cfg.group === "sb" && this._clicked === c.key) || (!!pr && this._rule(pr, cam)));
      // A small body's own rule (pathK, 70-smallbodies.js): 0..1, its orbit
      // line fading as the camera closes in on whatever is in focus.
      const pk = want && c.pathK ? c.pathK(c, cam, rig2) : 1;
      const pf = c.cfg.pathFade || [30, 300];
      const fade = pk * Math.max(0, Math.min(1, (c.camDist - pf[0]) / (pf[1] - pf[0])));
      if (fade <= 0.01) want = false;
      if (want) {
        SC_PATHS.wanted = true;
        scPathsLoad();
      }
      this._pathUpdate(c, want, fade * fade * (3 - 2 * fade), camera2, sky2);
    });
    this._markers.geometry.attributes.position.needsUpdate = true;
    this._markers.geometry.attributes.color.needsUpdate = true;
    this._markers.matrix.makeTranslation(cam.x, cam.y, cam.z);
    this._markers.matrixWorldNeedsUpdate = true;
    if (this._labelsDirty) this._rebuildDotLabels();
    this._labelGroup.shown = true;
    if (!this._main || camera2 === this._main.camera) this._panel(rig2);
  },
  _pathUpdate(c, want, fade, camera2, sky2) {
    const now = performance.now();
    let P = c._path;
    if (want && (!P || c._pathStale || Math.abs(sky2.date.getTime() - P.builtFor) > 864e5)) {
      if (scPathRec(c, sky2.date)) {
        this._freePath(c);
        P = c._path = this._buildPath(c, sky2.date);
        c._pathStale = false;
      }
    }
    if (!P) return;
    if (!want) {
      P.group.visible = false;
      for (const d of P.dots) d._on = false;
      if (now - P.seen > 12e4) this._freePath(c);
      return;
    }
    P.seen = now;
    // Frame: rotation and anchor (the reference point in the world).
    const B = this._B, cen = scCenter(P.center);
    let X = B[0], Y = B[1], Z = B[2];
    const A = this._tmpA || (this._tmpA = new Vector3());
    let r = P.ref;
    if (P.frame === "synodic") {
      // The turning Sun-Earth frame: x from the Sun through the Earth.
      const E = this._E, el = Math.hypot(E[0], E[1], E[2]);
      const ex = [E[0] / el, E[1] / el, E[2] / el];
      const eps = 23.4392911 * Math.PI / 180, zp = [0, -Math.sin(eps), Math.cos(eps)];
      let ey = [zp[1] * ex[2] - zp[2] * ex[1], zp[2] * ex[0] - zp[0] * ex[2], zp[0] * ex[1] - zp[1] * ex[0]];
      const yl = Math.hypot(ey[0], ey[1], ey[2]);
      ey = ey.map((v) => v / yl);
      const ez = [ex[1] * ey[2] - ex[2] * ey[1], ex[2] * ey[0] - ex[0] * ey[2], ex[0] * ey[1] - ex[1] * ey[0]];
      const m = (v) => new Vector3().addScaledVector(B[0], v[0]).addScaledVector(B[1], v[1]).addScaledVector(B[2], v[2]);
      X = m(ex); Y = m(ey); Z = m(ez);
    }
    A.set(0, 0, 0).addScaledVector(X, r[0]).addScaledVector(Y, r[1]).addScaledVector(Z, r[2]);
    if (cen === "@10") {
      const E = this._E;
      A.addScaledVector(B[0], -E[0]).addScaledVector(B[1], -E[1]).addScaledVector(B[2], -E[2]);
    } else if (cen !== "@399") {
      const par = this._pb && this._pb[{ "@199": "mercury", "@599": "jupiter" }[cen]];
      if (!par || !par.placed) {
        P.group.visible = false;
        return;
      }
      A.add(par.pos);
    }
    // Pulled in toward the camera when it would reach past the far plane.
    const cam = camera2.position;
    const D = cam.distanceTo(A) + P.radius;
    const s = D > SC_FAR_KM ? SC_FAR_KM / D : 1;
    const T = this._tmpT || (this._tmpT = new Vector3());
    T.copy(A).sub(cam).multiplyScalar(s).add(cam);
    P.group.matrix.set(X.x * s, Y.x * s, Z.x * s, T.x, X.y * s, Y.y * s, Z.y * s, T.y, X.z * s, Y.z * s, Z.z * s, T.z, 0, 0, 0, 1);
    P.group.matrixWorldNeedsUpdate = true;
    P.group.visible = true;
    // Relative to the rung (LINES): small bodies all at the rung, spacecraft
    // up to it by their own pathAlpha (0.42 = full).
    P.mesh.material.uniforms.uOpacity.value = (c.cfg.group === "sb" ? 1 : Math.min(1, (c.cfg.pathAlpha ?? 0.42) / 0.42)) * fade;
    if (P.dotsObj) P.dotsObj.material.opacity = 0.9 * fade;
    // Dot labels (tier 3): in true world position, pulled in like the markers.
    for (const d of P.dots) {
      const w = d._w.set(0, 0, 0).addScaledVector(X, d.q[0]).addScaledVector(Y, d.q[1]).addScaledVector(Z, d.q[2]).add(A);
      const v = w.sub(cam);
      const L = v.length();
      if (L > SC_FAR_KM) v.multiplyScalar(SC_FAR_KM / L);
      d.world.copy(cam).add(v);
      d._on = fade > 0.3 && (L < 3e8 || (this._main && this._main.rig.body === c.key));
    }
  },
  _freePath(c) {
    const P = c._path;
    if (!P) return;
    P.group.parent && P.group.parent.remove(P.group);
    P.mesh.dispose();
    if (P.dotsObj) P.dotsObj.geometry.dispose();
    for (const d of P.dots) d._on = false;
    c._path = null;
    this._labelsDirty = true;
  },
  _buildPath(c, date) {
    const rec = scPathRec(c, date);
    const n = rec.n, R = rec.rows, nowMs = date.getTime();
    let rows = R;
    if (rec.frame === "synodic") {
      // Each point turned into the Sun-Earth frame of its own date.
      rows = new Float64Array(n * 3);
      const eps = 23.4392911 * Math.PI / 180, zp = [0, -Math.sin(eps), Math.cos(eps)];
      for (let i = 0; i < n; i++) {
        const e = HelioVector(Body.Earth, new Date(rec.t0 + i * rec.stepMs));
        const el = Math.hypot(e.x, e.y, e.z);
        const ex = [e.x / el, e.y / el, e.z / el];
        let ey = [zp[1] * ex[2] - zp[2] * ex[1], zp[2] * ex[0] - zp[0] * ex[2], zp[0] * ex[1] - zp[1] * ex[0]];
        const yl = Math.hypot(...ey);
        ey = ey.map((v) => v / yl);
        const ez = [ex[1] * ey[2] - ex[2] * ey[1], ex[2] * ey[0] - ex[0] * ey[2], ex[0] * ey[1] - ex[1] * ey[0]];
        const p = [R[i * 3], R[i * 3 + 1], R[i * 3 + 2]];
        rows[i * 3] = p[0] * ex[0] + p[1] * ex[1] + p[2] * ex[2];
        rows[i * 3 + 1] = p[0] * ey[0] + p[1] * ey[1] + p[2] * ey[2];
        rows[i * 3 + 2] = p[0] * ez[0] + p[1] * ez[1] + p[2] * ez[2];
      }
    }
    const R2 = { n, rows };
    // "Now" on the path is where we see the craft: one light-time ago (the
    // planet's light-time for a craft round a planet), as the marker.
    const cen = scCenter(rec.center);
    const par = this._pb && this._pb[{ "@199": "mercury", "@599": "jupiter" }[cen]];
    const lt = cen === "@10" ? c.lightSec || 0 : cen === "@399" ? 0 : par && par.lightSec || 0;
    const kNow = Math.max(0, Math.min(n - 1, (nowMs - lt * 1e3 - rec.t0) / rec.stepMs));
    const ref = scPathPoint(R2, kNow, [0, 0, 0]);
    const pt = (i) => [rows[i * 3] - ref[0], rows[i * 3 + 1] - ref[1], rows[i * 3 + 2] - ref[2]];
    // Past: thinned where the path runs straight (Voyager's 49 years of daily
    // points become a few hundred), with the flyby points put in.
    const evs = rec.frame === "synodic" ? [] : rec.events.filter((e) => e.p);
    const past = [];
    // A dotted line (a meteor shower's parent orbit): no past or future.
    const dotted = !!c.cfg.dotted;
    const iNow = dotted ? -1 : Math.floor(kNow);
    const maxGap = Math.max(1, Math.floor(n / 500));
    let last = null, lastI = -1, dir = null;
    let ev = 0;
    for (let i = 0; i <= iNow; i++) {
      const t = rec.t0 + i * rec.stepMs;
      while (ev < evs.length && evs[ev].t <= t) {
        const p = evs[ev].p;
        past.push([p[0] - ref[0], p[1] - ref[1], p[2] - ref[2]]);
        last = past[past.length - 1];
        dir = null;
        ev++;
      }
      const p = pt(i);
      let keep = i === 0 || i === iNow || i - lastI >= maxGap;
      if (!keep && last) {
        const nx = i + 1 <= iNow ? pt(i + 1) : p;
        const a = [p[0] - last[0], p[1] - last[1], p[2] - last[2]], b = [nx[0] - p[0], nx[1] - p[1], nx[2] - p[2]];
        const la = Math.hypot(...a), lb = Math.hypot(...b);
        if (la > 0 && lb > 0 && (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb) < 0.99998) keep = true;
      }
      if (keep) {
        past.push(p);
        last = p;
        lastI = i;
      }
    }
    if (!dotted) past.push([0, 0, 0]);
    // Future: dashes cut by length along the path (any number of points).
    const fut = dotted ? [] : [[0, 0, 0]];
    const fStep = Math.max(1, Math.ceil((n - 1 - iNow) / 1500));
    for (let i = iNow + 1; i < n; i += fStep) fut.push(pt(i));
    if (n - 1 > iNow && (n - 1 - iNow - 1) % fStep) fut.push(pt(n - 1));
    let total = 0;
    for (let i = 1; i < fut.length; i++) total += Math.hypot(fut[i][0] - fut[i - 1][0], fut[i][1] - fut[i - 1][1], fut[i][2] - fut[i - 1][2]);
    const dashes = [];
    if (total > 0 && fut.length > 1) {
      const nd = dotted ? 160 : Math.max(4, Math.min(45, Math.round(fut.length / 3)));
      const dl = total / (2 * nd);
      let acc = 0, on = true, cur = [fut[0]];
      for (let i = 1; i < fut.length; i++) {
        const a = fut[i - 1], b = fut[i];
        const sl = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        let u = 0;
        while (sl > 0 && acc + (1 - u) * sl >= dl) {
          u += (dl - acc) / sl;
          const q = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
          if (on) { cur.push(q); dashes.push(cur); }
          cur = [q];
          on = !on;
          acc = 0;
        }
        acc += (1 - u) * sl;
        if (on) cur.push(b);
        else cur = [b];
      }
      if (on && cur.length > 1) dashes.push(cur);
    }
    const color = c.cfg.color || [0.85, 0.9, 1];
    const list = past.length > 1 ? [{ pts: past, color, alpha: () => 1 }] : [];
    for (const d of dashes) list.push({ pts: d, color, alpha: () => 0.6 });
    // Small bodies' orbits and spacecraft paths: the two faintest rungs of
    // the line ladder (LINES), the selected one gently highlighted.
    const mesh = makePathMesh(list, 1.6, 1, null, c.cfg.group === "sb" ? "small" : "craft");
    mesh.key = c.key;
    mesh.renderOrder = 1;
    let radius = 0;
    for (const L of [past, fut]) for (const p of L) radius = Math.max(radius, Math.hypot(p[0], p[1], p[2]));
    const group = new Group();
    group.matrixAutoUpdate = false;
    group.add(mesh);
    // Flyby and crossing dots, with date labels.
    const dots = evs.map((e) => ({
      q: [e.p[0] - ref[0], e.p[1] - ref[1], e.p[2] - ref[2]],
      name: e.kind === "crossing" ? `${c.cfg.name}: ${e.name} ${e.date} (${e.au} AU)` : `${c.cfg.name}: ${e.body || e.name} ${e.arrival ? "arrival " : ""}${e.date}`,
      _w: new Vector3(), world: new Vector3(), _on: false
    }));
    let dotsObj = null;
    if (dots.length) {
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(new Float32Array(dots.flatMap((d) => d.q)), 3));
      dotsObj = new Points(g, this._dotMat);
      dotsObj.frustumCulled = false;
      dotsObj.renderOrder = 2;
      group.add(dotsObj);
    }
    this._world.add(group);
    this._labelsDirty = true;
    return { group, mesh, dots, dotsObj, ref, radius, frame: rec.frame, center: rec.center, builtFor: nowMs, seen: performance.now() };
  },
  _rebuildDotLabels() {
    this._labelsDirty = false;
    const G = this._labelGroup;
    const N = this.list.length;
    G.list.length = N;
    G.world.length = N;
    for (const c of this.list) {
      if (!c._path) continue;
      for (const d of c._path.dots) {
        G.list.push(Object.defineProperty({ name: d.name, tier: 3, size: 1 }, "_on", { get: () => d._on, enumerable: true }));
        G.world.push(d.world);
      }
    }
  },
  // The info panel: for the craft in focus, or the one last clicked.
  _panel(rig2) {
    const focus = rig2 && rig2.body;
    let key = this.byKey(focus) && this._focusable[focus] ? focus : this._clicked && this.byKey(this._clicked) ? this._clicked : null;
    // Places with a panel of their own (focusPanels[focus] -> {title, node}:
    // the Earth's upcoming flybys), or one clicked (a belt, a shower):
    // shown through the same panel.
    const fp = !key && (this.focusPanels[this._clickedPanel] || this.focusPanels[focus]);
    if (fp) key = "panel:" + (this.focusPanels[this._clickedPanel] ? this._clickedPanel : focus);
    this.selected = fp ? null : key;
    const el = this._panelEl;
    if (!el) return;
    const nowMs = performance.now();
    if (key === this._shownKey && nowMs - (this._panelAt || 0) < 1e3) return;
    this._panelAt = nowMs;
    // Webb's large photo closes with its panel.
    if (key !== this._shownKey && typeof webbViewClose === "function") for (const G of Object.values(GALLERIES)) webbViewClose(G);
    if (!key) {
      if (this._shownKey) {
        el.hidden = true;
        this._shownKey = null;
      }
      return;
    }
    if (fp) {
      let x = null;
      try {
        x = fp();
      } catch (err) {
        x = null;
      }
      if (!x) {
        el.hidden = true;
        this._shownKey = null;
        return;
      }
      if (key !== this._shownKey) {
        this._shownKey = key;
        el.classList.remove("has-pics");
        el.replaceChildren();
        el._h = el.appendChild(document.createElement("h3"));
        el._h.title = "Drag to move, double-click to put back";
        el._ex = el.appendChild(document.createElement("div"));
      }
      el.hidden = false;
      el._h.textContent = x.title;
      if (x.node && x.node.parentNode !== el._ex) el._ex.replaceChildren(x.node);
      return;
    }
    const c = this.byKey(key);
    if (key !== this._shownKey) {
      this._shownKey = key;
      el.hidden = false;
      el.replaceChildren();
      el._h = el.appendChild(document.createElement("h3"));
      el._h.title = "Drag to move, double-click to put back";
      el._info = el.appendChild(document.createElement("p"));
      el._st = el.appendChild(document.createElement("p"));
      el._st.className = "sc-status";
      el._dist = el.appendChild(document.createElement("p"));
      el._stale = el.appendChild(document.createElement("p"));
      el._stale.className = "sc-old";
      el._ex = el.appendChild(document.createElement("div"));
      el.classList.toggle("has-pics", typeof GALLERIES !== "undefined" && !!GALLERIES[craftKind(c)]);
      el._h.textContent = c.cfg.name;
      el._info.textContent = c.cfg.info || "";
    }
    el._st.textContent = c.cfg.status || "";
    el._st.hidden = !c.cfg.status;
    let d = "";
    if (c.placed) {
      const km = c.earthRangeKm;
      const cen = this._cen(c);
      if (c.key === "hubble") d = `${Math.round(c.world.length() - 6371).toLocaleString("en-US")} km above the Earth`;
      else if (km < 1e8) d = `${(km / 1e6).toFixed(km < 1e7 ? 2 : 1)} million km from Earth`;
      else d = `${(km / 1e9).toFixed(km < 1e10 ? 2 : 1)} billion km from Earth (${(km / AU_KM).toFixed(km < 1.5e9 ? 2 : 1)} AU)`;
      if (cen === "@10" && isFinite(c.sunKm)) d += ` \xB7 ${(c.sunKm / AU_KM).toFixed(c.sunKm < 1.5e9 ? 2 : 1)} AU from the Sun`;
    } else d = "No position data yet.";
    el._dist.textContent = d;
    const stale = c.placed && c.stale && c.dataDate;
    el._stale.textContent = stale ? `Position from ${c.dataDate.toISOString().slice(0, 10)} (no newer data)` : "";
    el._stale.hidden = !stale;
    const fn = this.infoExtras[key];
    let x = null;
    try {
      x = fn ? fn(c) : null;
    } catch (err) {
      x = null;
    }
    if (x && typeof x === "object" && x.nodeType) {
      if (x.parentNode !== el._ex) el._ex.replaceChildren(x);
    } else if (typeof x === "string") {
      if (el._ex._html !== x) {
        el._ex._html = x;
        el._ex.innerHTML = x;
      }
    } else if (el._ex.firstChild) el._ex.replaceChildren();
  },
  // A click (not a drag) on or near a marker selects that craft.
  _pick(ev) {
    const m = this._main;
    if (!m) return;
    const cam = m.camera;
    const rect = m.hit.getBoundingClientRect();
    const x = ev.clientX - rect.left, y = ev.clientY - rect.top;
    // A telescope with photos is easier to hit, and so is its name.
    let best = null, bd = 1;
    const v = new Vector3();
    this.list.forEach((c, i) => {
      if (!c.visible) return;
      v.copy(this._labelPos[i]).project(cam);
      if (v.z > 1) return;
      const sx = (v.x * 0.5 + 0.5) * rect.width, sy = (-v.y * 0.5 + 0.5) * rect.height;
      const pics = typeof GALLERIES !== "undefined" && !!GALLERIES[craftKind(c)];
      const right = x > sx && x < sx + 24 + c.cfg.name.length * 7 && Math.abs(sy - y) < (pics ? 20 : 11);
      const d = right ? Math.min(0.9, (x - sx) / 200) : Math.hypot(sx - x, sy - y) / (pics ? 40 : 18);
      if (d < bd) {
        bd = d;
        best = c.key;
      }
    });
    this._clicked = best;
    // Nothing near: a click on a belt or a meteor shower's radiant
    // (pickExtra, 70-smallbodies.js) opens that one's panel.
    this._clickedPanel = !best && this.pickExtra ? this.pickExtra(x, y, rect, cam) : null;
    this._panelAt = 0;
  },
  // Comets and flybys come and go with the daily lists: the rows of a kind
  // are replaced (their markers, labels and paths rebuilt).
  setDynamic(kind, rows) {
    const keep = new Set(rows.map((r) => r.key));
    const old = this.list.filter((c) => c.cfg.kind === kind);
    for (const c of old) {
      if (keep.has(c.key) && JSON.stringify(c.cfg) === JSON.stringify(rows.find((r) => r.key === c.key))) continue;
      this._freePath(c);
      c.group.parent && c.group.parent.remove(c.group);
      delete this._by[c.key];
      this.list.splice(this.list.indexOf(c), 1);
    }
    for (const cfg of rows) if (!this._by[cfg.key]) this._addCraft(cfg);
    this._markersBuild();
  }
};

// Direction from the craft toward a tour camera ({from, elev} in the row).
let scViewDir = function scViewDir(c) {
  const S = Spacecraft;
  const vd = c.cfg.tour && c.cfg.tour.viewDir || {};
  const w = c.world;
  const d = new Vector3();
  const toSun = c.sunDir.clone();
  const cen = scCenter(c.cfg.liveCenter);
  const par = S._pb && S._pb[{ "@199": "mercury", "@599": "jupiter" }[cen]];
  switch (vd.from) {
    case "antiSun": d.copy(toSun).negate(); break;
    case "earth": d.copy(w).negate().normalize(); break;
    case "antiEarth": d.copy(w).normalize(); break;
    case "parentOut":
      if (cen === "@399") d.copy(w).normalize();
      else if (par && par.placed) d.copy(w).sub(par.pos).normalize();
      else d.copy(toSun).negate();
      break;
    default: d.copy(toSun);
  }
  const N = S._eclN ? S._eclN.clone() : new Vector3(0, 1, 0);
  const el = (vd.elev || 0) * Math.PI / 180;
  const perp = N.addScaledVector(d, -N.dot(d));
  if (el && perp.lengthSq() > 1e-9) d.multiplyScalar(Math.cos(el)).addScaledVector(perp.normalize(), Math.sin(el)).normalize();
  return d;
};
let spacecraftTourTarget = function spacecraftTourTarget(key) {
  const c = Spacecraft.byKey(key);
  if (!c || !c.placed) return null;
  const t = c.cfg.tour || {};
  return { pos: c.world.clone(), safeRadius: t.safeRadius_km || 1, viewDistance: t.viewDistance_km || 1e4, viewDir: scViewDir(c) };
};
// The Roadster's cockpit (roadsterHelio): the live cache when it covers the
// date, in AU and AU/day; null keeps the old built-in table.
let spacecraftHelio = function spacecraftHelio(key, date) {
  const c = Spacecraft.byKey(key);
  if (!c) return null;
  const s = _satCacheState(c._m, date.getTime());
  if (!s) return null;
  return { p: s.p.map((v) => v / AU_KM), v: s.v.map((v) => v * 86400 / AU_KM) };
};

// Body picker: the craft's focus numbers (after the planets' 0..35), with a
// heading above the first of each group ("craft": Spacecraft; "sb": the
// small bodies from data/dwarf_planets.json, focus 49 and up).
let SC_GROUP_HEADS = { craft: "Spacecraft", sb: "Dwarf planets and small worlds" };
let spacecraftFocusInit = function spacecraftFocusInit(FP, FL, FS) {
  for (const c of spacecraftTable()) {
    const f = c.focus;
    if (!(f > 35) || (FP[f] && FP[f] !== (c.focusKey || c.key))) continue;
    FP[f] = c.focusKey || c.key;
    FL[f] = c.focusName || c.name;
    if (c.sub && FS) FS[f] = true;
  }
};
let spacecraftFocusList = function spacecraftFocusList(group) {
  group = group || "craft";
  return Spacecraft.list.filter((c) => Spacecraft._focusable[c.cfg.focusKey || c.key] && (c.cfg.group || "craft") === group).map((c) => c.cfg.focus);
};
let spacecraftMenuHead = function spacecraftMenuHead(f, list) {
  for (const grp of Object.keys(SC_GROUP_HEADS)) {
    const first = list.find((x) => Spacecraft.list.some((c) => Spacecraft._focusable[c.cfg.focusKey || c.key] && c.cfg.focus === x && (c.cfg.group || "craft") === grp));
    if (f !== first) continue;
    const h = document.createElement("div");
    h.className = "sc-menu-head";
    h.textContent = SC_GROUP_HEADS[grp];
    return h;
  }
  return null;
};

// Start-up: the craft list, focus proxies, markers, labels, info panel.
let spacecraftInit = function spacecraftInit(world2, planetBodies2, sky2, mainPane) {
  const S = Spacecraft;
  S._pb = planetBodies2;
  S._world = world2;
  S._main = mainPane;
  S._focusable = {};
  const rows = spacecraftTable();
  // A place the camera can go: an invisible body at the craft (as
  // RoadsterBody), its axes x = J2000 equinox, y = ecliptic north.
  const Proxy = class extends PlanetBody {
    update(sky3) {
      Spacecraft._compute(sky3);
      const c = this.craft;
      if (!c.placed) return this._hide();
      this.pos.copy(c.world);
      this.placed = true;
      this.lightSec = c.lightSec;
      const X = Spacecraft._B[0], Y = Spacecraft._eclN;
      const Z = new Vector3().crossVectors(X, Y);
      this.rot.set(X.x, Y.x, Z.x, X.y, Y.y, Z.y, X.z, Y.z, Z.z);
      this.mat.uniforms.uSun.value.copy(c.sunDir);
      this.visible = false;
      this.mesh.visible = false;
    }
    homeDir() {
      return this.latLonOfDir(scViewDir(this.craft));
    }
  };
  S._addCraft = (cfg) => {
    const c = {
      key: cfg.key, cfg, id: String(cfg.recId || cfg.horizons), world: new Vector3(), earthRangeKm: NaN, lightSec: 0,
      dataDate: null, stale: true, placed: false, visible: false, modelShown: false, camDist: Infinity,
      sunDir: new Vector3(1, 0, 0), group: new Group(), _m: null
    };
    c._m = { id: c.id, _eph: cfg.eph === "sb" && typeof SmallBodyEphem !== "undefined" ? SmallBodyEphem : cfg.liveFile === "hubble" ? HubbleEphem : SpacecraftEphem };
    c.group.matrixAutoUpdate = false;
    c.group.name = "craft:" + cfg.key;
    world2.add(c.group);
    S.list.push(c);
    S._by[cfg.key] = c;
    if (typeof smallBodyAttach === "function" && cfg.group === "sb") smallBodyAttach(c);
    // The Roadster keeps its own RoadsterBody (focus 15); a small body with
    // a body of its own (Ceres, Eris...) is the place itself.
    const pk = cfg.focusKey || cfg.key;
    if (cfg.focus > 35 && planetBodies2[pk] && cfg.group === "sb") S._focusable[pk] = true;
    if (cfg.focus > 35 && !planetBodies2[pk]) {
      const t = cfg.tour || {};
      const R = 1e-3;
      const pb = new Proxy(world2, {
        key: pk, name: cfg.focusName || cfg.name, R, craft: true, dragR: true,
        // Craft with a 3D model may be approached to their safe radius;
        // the rest stop at 0.5 km (there is nothing to see closer).
        home: Math.max(cfg.model ? (t.safeRadius_km || 1) * 1.5 : 1, (t.viewDistance_km || 1e4) - R),
        zoom: [cfg.model ? Math.max(1e-3, t.safeRadius_km || 1) : Math.max(0.5, (t.safeRadius_km || 1) - R), 5e7],
        closeAlt: Infinity,
        base: { plain: [0, 0, 0], label: "none" },
        views: [{ label: "Live position", mode: 0, map: null, layer: null }]
      });
      pb.craft = c;
      pb.all = planetBodies2;
      planetBodies2[pk] = pb;
      S._focusable[pk] = true;
      if (pk !== cfg.key) S._alias[pk] = cfg.key;
    }
    return c;
  };
  for (const cfg of rows) S._addCraft(cfg);
  // Markers: one small bright point each (vertices relative to the camera),
  // rebuilt whenever the list changes (comets and flybys come and go).
  const dot = discTexture();
  S._markerMat = new PointsMaterial({ size: 7, sizeAttenuation: false, vertexColors: true, map: dot, transparent: true, depthWrite: false });
  S._dotMat = new PointsMaterial({ size: 4, sizeAttenuation: false, color: 14014660, map: dot, transparent: true, opacity: 0.9, depthWrite: false });
  // Labels through the moons' tiered label system.
  S._labelGroup = { key: "sc", list: [], world: [], shown: false, labelOn: (m) => !!m._on };
  S._markersBuild = () => {
    if (S._markers) {
      S._markers.parent && S._markers.parent.remove(S._markers);
      S._markers.geometry.dispose();
    }
    const N = Math.max(1, S.list.length);
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(N * 3), 3));
    const colors = new Float32Array(N * 4);
    S.list.forEach((c, i) => colors.set([...(c.cfg.color || [0.9, 0.95, 1]), 0], i * 4));
    g.setAttribute("color", new BufferAttribute(colors, 4));
    S._markers = new Points(g, S._markerMat);
    S._markers.frustumCulled = false;
    S._markers.matrixAutoUpdate = false;
    S._markers.renderOrder = 3;
    world2.add(S._markers);
    S._labelPos = S.list.map(() => new Vector3());
    S._labelGroup.list = S.list.map((c) => ({ name: c.cfg.name, tier: c.cfg.tier || 2, size: 5 - (c.cfg.tier || 2), _on: false }));
    S._labelGroup.world = S._labelPos.slice();
    S._labelsDirty = true;
  };
  S._markersBuild();
  sky2.outerMoonsMore = sky2.outerMoonsMore || [];
  sky2.outerMoonsMore.push(S._labelGroup);
  // Info panel (styled like the Sun's).
  if (!document.getElementById("sc-style")) {
    const st = document.createElement("style");
    st.id = "sc-style";
    st.textContent = `.zmenu .sc-menu-head{padding:8px 12px 2px;font:600 10px/14px "Segoe UI",system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:rgba(190,215,255,.75)}`;
    document.head.appendChild(st);
  }
  const host = document.getElementById("mainui") || document.body;
  const el = document.createElement("div");
  el.id = "craftinfo";
  el.hidden = true;
  host.appendChild(el);
  S._panelEl = el;
  if (mainPane && mainPane.hit) {
    let down = null;
    mainPane.hit.addEventListener("pointerdown", (ev) => {
      down = { x: ev.clientX, y: ev.clientY, t: performance.now() };
    });
    mainPane.hit.addEventListener("pointerup", (ev) => {
      if (down && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 5 && performance.now() - down.t < 500) S._pick(ev);
      down = null;
    });
  }
  // The caches: read now and every hour, like the moons'.
  for (const E of [SpacecraftEphem, HubbleEphem]) {
    E.load();
    liveInterval(() => E.load(), 36e5);
  }
  liveInterval(() => {
    if (SC_PATHS.wanted) scPathsLoad();
  }, 36e5);
  if (new URLSearchParams(location.search).has("dbg")) window.Spacecraft = S;
  if (typeof craftLookRegister === "function") craftLookRegister();
  return S;
};

