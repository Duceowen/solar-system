  // saturn-src/70-smallbodies.js
// ---- Small bodies: dwarf planets, big asteroids, visitors (bundle-style) ---
// Data: data/dwarf_planets.json (rows: names, Horizons commands, sizes,
// albedos, maps, shapes, tiers, info text, tour fields). Caches written by
// fetcher/fetch_smallbodies.py:
//   data/smallbody-ephem.json   daily, live Horizons vectors (makeMoonEphem
//                               format, key = row key), read hourly
//   data/smallbody-orbits.json  SBDB elements (orbit lines; two-body fallback
//                               when the live cache is days old)
//   data/smallbody-paths.json   comets, visitors, flybys (spacecraft-paths
//                               format, merged into SC_PATHS)
// Every row rides on the Spacecraft system (50-spacecraft.js): marker, tiered
// label, info panel, travel path, picker group "sb". Rows with a size (not
// dotOnly) are also PlanetBody configs (dwarfPlanetBodies, in PLANET_BODIES):
// drawn for real when close, placed from the same row each frame (cfg.helio,
// or cfg.state for a moon round its dwarf planet's system barycentre).
// No map exists past Neptune except Pluto's and Charon's: those bodies are
// smooth and plain grey at their albedo's brightness, with no spin shown
// (Haumea excepted: its shape shows its spin).
let SmallBodyEphem = makeMoonEphem("data/smallbody-ephem.json");
let SB_TABLE = null;
let sbTable = function sbTable() {
  if (SB_TABLE === null) SB_TABLE = (typeof loadJsonSync === "function" && loadJsonSync("data/dwarf_planets.json")) || { bodies: [], visitors: [] };
  return SB_TABLE;
};
let SB_ORBITS = { orbits: {}, generated: "" };
let sbOrbitsLoad = function sbOrbitsLoad(sync) {
  const take = (j) => {
    if (j && j.orbits) SB_ORBITS = j;
  };
  if (sync) return take(typeof loadJsonSync === "function" ? loadJsonSync("data/smallbody-orbits.json") : null);
  fetch("data/smallbody-orbits.json?t=" + Date.now()).then((r) => (r && r.ok ? r.json() : null)).then(take).catch(() => {});
};
let SB_CLASS = { "dwarf planet": "Dwarf planet", "likely dwarf planet": "Likely dwarf planet", asteroid: "Asteroid", moon: "" };

// Rows for the Spacecraft system: bodies, their moons, the visitors, Apophis.
let smallBodyRows = function smallBodyRows() {
  const T = sbTable();
  const rows = [];
  for (const b of T.bodies || []) {
    const R = b.R_km || 200;
    rows.push({
      key: b.key, name: b.name, horizons: b.horizons, eph: "sb", recId: b.key, liveCenter: b.center || "@10",
      group: "sb", kind: "dwarf", tier: b.tier || 3, color: [0.86, 0.86, 0.84], info: b.info, status: SB_CLASS[b.class] || "",
      focus: b.focus || null, sub: !!b.sub, parentKey: b.parent || null, orbitKey: b.sbdb ? b.key : null,
      pathAlpha: b.pathAlpha ?? 0.2, pathFade: b.dotOnly ? [50, 500] : [R * 4, R * 14],
      // Orbit lines: always (zoomed out) for tiers 1-2; tier 3 only in focus or clicked.
      show: { marker: null, path: (b.tier || 3) <= 2 ? { near: "earth", minKm: 2e6 } : null }, tour: b.tour || null
    });
  }
  for (const v of T.visitors || []) {
    rows.push({
      key: v.key, name: v.name, horizons: v.horizons, eph: "sb", recId: v.key, liveCenter: "@10",
      group: "sb", kind: "visitor", tier: v.tier || 3, color: [1, 0.8, 0.55], info: v.info, status: "Interstellar visitor",
      focus: v.focus || null, pathAlpha: 0.5, pathFade: [1e5, 1e6],
      show: { marker: null, path: (v.tier || 3) <= 2 ? { near: "earth", minKm: 2e6 } : null }, tour: v.tour || null
    });
  }
  const a = T.apophis;
  if (a) {
    rows.push({
      key: a.key, name: a.name, horizons: a.horizons, eph: "sb", recId: a.key, liveCenter: "@10",
      group: "sb", kind: "apophis", tier: a.tier || 3, color: [0.95, 0.85, 0.7], info: a.info, status: "Near-Earth asteroid",
      pathAlpha: 0.6, pathFade: [200, 2000], show: { marker: null, path: { near: "earth", km: 2e6 } }
    });
  }
  return rows;
};

// Two-body state from SBDB elements: heliocentric ICRF, km and km/s.
// key: an orbit in data/smallbody-orbits.json. Elliptic orbits only.
let _sbKep = function _sbKep(o) {
  if (!o || !(o.e < 1) || !(o.a > 0)) return null;
  const nDeg = o.n || 0.9856076686 / Math.pow(o.a, 1.5);
  return {
    a: o.a * AU_KM, e: o.e, i: o.i * Math.PI / 180, node: o.om * Math.PI / 180, w: o.w * Math.PI / 180,
    M0: o.ma * Math.PI / 180, n: nDeg * Math.PI / 180 / 86400, nDeg, epochMs: (o.epoch - 2440587.5) * 864e5 - SAT_TDB_UTC_MS
  };
};
let _sbEclRot = null;
let sbOrbitState = function sbOrbitState(key, ms) {
  const o = SB_ORBITS.orbits[key];
  const k = o && (o._k || (o._k = _sbKep(o)));
  if (!k) return null;
  const rot = _sbEclRot || (_sbEclRot = _satFrame({ frame: "ecliptic" }));
  const M = k.M0 + k.n * (ms - k.epochMs) / 1e3;
  const s = _satKepVec(k, _satKepler(M, k.e), true);
  return { p: rot(s.p), v: rot(s.v), fetched: o.fetched };
};
// A whole lap of the orbit as a travel path (2000 points, the body half way
// along), for the orbit lines (scPathRec).
let sbOrbitPath = function sbOrbitPath(key, date, day) {
  const o = SB_ORBITS.orbits[key];
  const k = o && (o._k || (o._k = _sbKep(o)));
  if (!k) return null;
  const n = 2000;
  const perMs = 360 / k.nDeg * 864e5;
  const stepMs = perMs / (n - 1);
  const t0 = date.getTime() - perMs / 2;
  const rows = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    const s = sbOrbitState(key, t0 + i * stepMs);
    rows[i * 3] = s.p[0]; rows[i * 3 + 1] = s.p[1]; rows[i * 3 + 2] = s.p[2];
  }
  return { t0, stepMs, n, rows, events: [], frame: "icrf", center: "500@10", fetched: o.fetched, day };
};

// A moon of a dwarf planet (Dysnomia): where it is round its system's
// barycentre at tl, for PlanetBody (dir J2000 unit, r km, its orbit's pole).
let sbMoonState = function sbMoonState(key, tl) {
  const c = Spacecraft.byKey(key);
  const s = c && Spacecraft._state(c, tl.getTime());
  if (!s) return null;
  const p = s.p, r = Math.hypot(p[0], p[1], p[2]);
  if (!(r > 0)) return null;
  const v = s.v || [0, 0, 1];
  let pole = [p[1] * v[2] - p[2] * v[1], p[2] * v[0] - p[0] * v[2], p[0] * v[1] - p[1] * v[0]];
  const pl = Math.hypot(...pole) || 1;
  pole = pole.map((x) => x / pl);
  return {
    dir: { x: p[0] / r, y: p[1] / r, z: p[2] / r }, r, a: r,
    pole: { x: pole[0], y: pole[1], z: pole[2] },
    // No map, no spin shown: turned to face its planet.
    prime: { x: -p[0] / r, y: -p[1] / r, z: -p[2] / r }
  };
};

// Offline for days: a moon's place round its dwarf planet by two-body motion
// from the cached row nearest in time. The parent's GM comes from the cached
// rows themselves (the pull measured over 12 hours: GM = |dv/dt| r^2), so no
// mass is assumed. rec: a live record (rows [x,y,z,vx,vy,vz], km, km/s).
let sbMoonKepler = function sbMoonKepler(rec, stepMs, ms) {
  const R = rec.rows, n = R.length;
  const i = Math.max(6, Math.min(n - 7, Math.round((ms - rec.t0) / stepMs)));
  const s = R[i], a0 = R[i - 6], a1 = R[i + 6];
  const r = [s[0], s[1], s[2]], v = [s[3], s[4], s[5]];
  const rl = Math.hypot(...r);
  const acc = Math.hypot(a1[3] - a0[3], a1[4] - a0[4], a1[5] - a0[5]) / (12 * stepMs / 1e3);
  const mu = acc * rl * rl;
  if (!(mu > 0) || !(rl > 0)) return null;
  const v2 = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
  const a = 1 / (2 / rl - v2 / mu);
  if (!(a > 0)) return null;
  const h = [r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]];
  const rv = r[0] * v[0] + r[1] * v[1] + r[2] * v[2];
  // Eccentricity vector, the perifocal axes P (to periapsis) and Q.
  const ev = [0, 1, 2].map((k) => ((v2 - mu / rl) * r[k] - rv * v[k]) / mu);
  let e = Math.hypot(...ev);
  const hl = Math.hypot(...h);
  let P = e > 1e-8 ? ev.map((x) => x / e) : r.map((x) => x / rl);
  if (e < 1e-8) e = 0;
  const W = h.map((x) => x / hl);
  const Q = [W[1] * P[2] - W[2] * P[1], W[2] * P[0] - W[0] * P[2], W[0] * P[1] - W[1] * P[0]];
  // Eccentric anomaly now, then moved on by the mean motion.
  const nm = Math.sqrt(mu / (a * a * a));
  const x0 = r[0] * P[0] + r[1] * P[1] + r[2] * P[2], y0 = r[0] * Q[0] + r[1] * Q[1] + r[2] * Q[2];
  const E0 = Math.atan2(y0 / (a * Math.sqrt(1 - e * e)), x0 / a + e);
  const M = E0 - e * Math.sin(E0) + nm * (ms - (rec.t0 + i * stepMs)) / 1e3;
  let E = M;
  for (let it = 0; it < 30; it++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const px = a * (Math.cos(E) - e), py = a * Math.sqrt(1 - e * e) * Math.sin(E);
  return [0, 1, 2].map((k) => px * P[k] + py * Q[k]);
};

// Haumea's ring (Ortiz et al. 2017): radius about 2287 km, 70 km wide, in its
// equator; faint and grey, with Saturn's ring shader in its narrow mode.
let sbRingCfg = function sbRingCfg(b) {
  const g = b.ring;
  const ax = b.axes_km || [b.R_km, b.R_km, b.R_km];
  return { narrow: true, req: b.R_km, rpol: ax[1], rIn: g.a_km - 300, rOut: g.a_km + 300, rings: [{ name: "Ring", a: g.a_km, w: g.w_km, op: 0.35, min: 0.12 }] };
};

// PlanetBody configs for the rows with a size (in PLANET_BODIES, after
// Pluto and Charon). Registers each body's pole and spin in PLANET_LOOK.
let dwarfPlanetBodies = function dwarfPlanetBodies(T) {
  const out = {};
  T = T || sbTable();
  const ECL_POLE = { ra: 270, dec: 66.560708 };
  for (const b of T.bodies || []) {
    if (b.dotOnly || !b.R_km) continue;
    const L = b.look || { ra: ECL_POLE.ra, dec: ECL_POLE.dec, w: [0, 0] };
    if (typeof PLANET_LOOK !== "undefined" && !b.parent) PLANET_LOOK[b.name] = { map: null, deg: 0.03, ra: [L.ra, 0], dec: [L.dec, 0], w: L.w };
    // Brightness as for Saturn's icy moons (SATURN_MOON_GAIN): in step with
    // the albedo, capped at a linear 0.4 (albedo 0.25 and up), as bright as a
    // screen allows without burning out; so Eris, Makemake and Haumea all
    // meet the cap, and the dark ones (Quaoar 0.11) stay darker.
    const grey = Math.round(255 * Math.pow(Math.min(0.4, (b.albedo || 0.2) * 1.6), 1 / 2.2));
    const cfg = {
      key: b.key, name: b.name, R: b.R_km, tier: b.tier || 3,
      home: b.home_km || 5 * b.R_km, zoom: b.zoom_km || [b.R_km * 0.05, 4e5], closeAlt: Infinity,
      views: b.map ? [{ label: "Dawn", mode: 0, map: b.map, layer: null }] : [{ label: "No map exists", mode: 0, map: null, layer: null }],
      mapCredit: b.mapCredit, info: b.info, smallBody: true
    };
    if (!b.map) cfg.base = { plain: [grey, grey, grey], smooth: true, label: `${b.name}: no map exists; plain grey at its albedo (${b.albedo ?? "unknown"})` };
    if (b.mapHi) cfg.tex = { hi: b.mapHi, near: b.mapNear_km || 10 * b.R_km };
    if (b.tint) cfg.tint = b.tint;
    if (b.axes_km) cfg.axes = b.axes_km;
    if (b.shape && b.shape.lo) cfg.shape = { lo: b.shape.lo, hi: b.shape.hi || null, near: b.shape.near_km || 4 * b.R_km, credit: b.shape.credit };
    if (b.ring) cfg.ring = sbRingCfg(b);
    if (b.parent) {
      cfg.parent = b.parent;
      cfg.lazy = true;
      cfg.state = (tl) => sbMoonState(b.key, tl);
    } else {
      // Placed where its row is (live Horizons, seen one light-time ago).
      cfg.helio = (sky3) => {
        Spacecraft._compute(sky3);
        const c = Spacecraft.byKey(b.key);
        if (!c || !c.placed) return null;
        const d = c.world.length();
        return { dir: c.world.clone().divideScalar(d), distKm: d };
      };
    }
    out[b.key] = cfg;
  }
  return out;
};

// How far zoomed out the camera is from whatever is in focus, as a 0..1 fade:
// 0 within 10 radii (and 200,000 km) of it, 1 past 40 radii (and 4 million
// km), so a close view of any body stays clean. The Sun's widest view (6.6
// solar radii out) is the overview of the planets: there it fades in from 3
// radii.
let sbZoomedOut = function sbZoomedOut(cam, rig2) {
  const b = rig2 && rig2.body;
  let pos = null, R = 6378, lo = 10, hi = 40;
  const pb = b && Spacecraft._pb && Spacecraft._pb[b];
  if (pb && pb.placed) {
    pos = pb.pos;
    R = Math.max(pb.cfg.R || 1, pb.craft ? 50 : 1);
  } else if (b === "sun" && Spacecraft._sunW) {
    pos = Spacecraft._sunW;
    R = 695700;
    lo = 3;
    hi = 6.4;
  } else if (b === "moon" && rig2.moon && rig2.moon.pos) {
    pos = rig2.moon.pos;
    R = 1737.4;
  }
  const d = pos ? cam.distanceTo(pos) : cam.length();
  const a = b === "sun" ? lo * R : Math.max(lo * R, 2e5), z = b === "sun" ? hi * R : Math.max(hi * R, 4e6);
  const x = Math.max(0, Math.min(1, (d - a) / (z - a)));
  return x * x * (3 - 2 * x);
};
// Per-row hooks once a row is in the Spacecraft list (70-74 modules add theirs).
let SB_ATTACH = [
  (c) => {
    if (["dwarf", "visitor", "comet", "parent"].includes(c.cfg.kind)) c.pathK = (c2, cam, rig2) => sbZoomedOut(cam, rig2);
  }
];
let smallBodyAttach = function smallBodyAttach(c) {
  for (const f of SB_ATTACH) f(c);
};

// Start-up (after spacecraftInit): orbits, the live cache, hourly re-reads.
let SmallBodies = { inited: false };
let smallBodiesInit = function smallBodiesInit(world2, planetBodies2, sky2, mainPane) {
  const S = SmallBodies;
  S.world = world2;
  S.pb = planetBodies2;
  S.sky = sky2;
  S.main = mainPane;
  sbOrbitsLoad(true);
  SmallBodyEphem.load();
  liveInterval(() => SmallBodyEphem.load(), 36e5);
  liveInterval(() => sbOrbitsLoad(false), 864e5);
  for (const f of SB_INIT) {
    try {
      f(S);
    } catch (err) {
      note(err);
    }
  }
  S.inited = true;
  if (new URLSearchParams(location.search).has("dbg")) {
    window.SmallBodies = S;
    // For the checks: two-body from SBDB elements, and the Horizons cache.
    S.orbitState = sbOrbitState;
    S.moonKepler = sbMoonKepler;
    S.cacheState = (key, ms) => _satCacheState({ id: key, _eph: SmallBodyEphem }, ms);
  }
  return S;
};
let SB_INIT = [];
// Each frame, per pane (after Spacecraft.update): belts, tails, showers.
let SB_UPDATE = [];
let smallBodiesUpdate = function smallBodiesUpdate(sky2, settings, camera2, rig2) {
  if (!SmallBodies.inited) return;
  for (const f of SB_UPDATE) f(sky2, settings, camera2, rig2);
};

  // saturn-src/71-belts.js
// ---- The belts: a faint dusting of real asteroids and Kuiper-belt objects --
// Data: data/belts.json + data/belts.bin (fetcher/fetch_smallbodies.py,
// monthly from the SBDB Query API): per object float32 [a AU, e, i, node,
// peri, M (deg at epochJD), H]. Groups: main belt (numbered, H < 14),
// Jupiter Trojans (same filter), trans-Neptunian objects.
// Each object is moved to "now" by two-body Kepler motion
// (n = 0.9856076686 / a^1.5 deg/day), turned from the J2000 ecliptic into
// ICRF, at most every 10 minutes (simulated time), into one buffer per group:
// one draw call per group. Points are tiny and faint (a touch brighter for
// low H), drawn only when zoomed out (sbZoomedOut), and pulled in along the
// line of sight past 3e9 km (the far plane is 4e9; the Kuiper belt is 6e9+).
let BELT_FAR_KM = 3e9;
let BELT_VERT = `
attribute float aMag;
uniform float uAlpha;
uniform float uSize;
varying float vA;
${LOG_VERT}
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float L = length(mv.xyz);
  if (L > ${BELT_FAR_KM.toExponential()}) mv.xyz *= ${BELT_FAR_KM.toExponential()} / L;
  gl_Position = projectionMatrix * mv;
  // Brighter (and a little bigger) for the big ones: H 4 -> 1, H 14 -> 0.35.
  float b = clamp(1.0 - (aMag - 4.0) * 0.065, 0.3, 1.0);
  vA = uAlpha * b;
  gl_PointSize = uSize * (0.8 + 0.5 * b);
  logVert();
}`;
let BELT_FRAG = `
uniform vec3 uColor;
varying float vA;
${LOG_FRAG}
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  if (r > 1.0) discard;
  gl_FragColor = vec4(uColor, vA * (1.0 - r * r));
  logFrag();
}`;
let BELT_INFO = {
  mba: { title: "Main asteroid belt", alpha: 0.12, text: "Each dot is a real asteroid at its real position today. The dots are drawn much bigger than the asteroids. These are the {n} numbered asteroids brighter than magnitude 14, most of them between Mars and Jupiter." },
  tjn: { title: "Jupiter Trojans", alpha: 0.15, text: "These asteroids share Jupiter's orbit, 60 degrees ahead of and behind it. Each dot is a real asteroid at its real position today ({n} of them, the numbered ones brighter than magnitude 14). The dots are drawn much bigger than the asteroids." },
  tno: { title: "Kuiper belt", alpha: 0.17, text: "Icy worlds beyond Neptune. Pluto is one of them. Each dot is a real object at its real position today ({n} of them). The dots are drawn much bigger than the objects." }
};
let Belts = {
  meta: null, data: null, groups: [], computedFor: NaN, computedAt: 0, loadedAt: 0,
  load() {
    const t = Date.now();
    this.loadedAt = t;
    return Promise.all([
      fetch("data/belts.json?t=" + t).then((r) => (r && r.ok ? r.json() : null)),
      fetch("data/belts.bin?t=" + t).then((r) => (r && r.ok ? r.arrayBuffer() : null))
    ]).then(([m, b]) => {
      if (!m || !b || !m.groups || (this.meta && this.meta.generated === m.generated)) return;
      this.meta = m;
      this.data = new Float32Array(b);
      this._build();
    }).catch(() => {});
  },
  _build() {
    for (const g of this.groups) {
      g.points.parent && g.points.parent.remove(g.points);
      g.points.geometry.dispose();
    }
    this.groups = [];
    const D = this.data, m = this.meta;
    for (const G of m.groups) {
      const n = G.count;
      if (!(n > 0)) continue;
      const geo = new BufferGeometry();
      geo.setAttribute("position", new BufferAttribute(new Float32Array(n * 3), 3));
      const mag = new Float32Array(n);
      for (let i = 0; i < n; i++) mag[i] = D[(G.offset + i) * 7 + 6];
      geo.setAttribute("aMag", new BufferAttribute(mag, 1));
      const info = BELT_INFO[G.key] || { alpha: 0.3 };
      const mat = new ShaderMaterial({
        uniforms: { uAlpha: { value: 0 }, uSize: { value: 1.8 }, uColor: { value: new Vector3(0.8, 0.8, 0.78) }, logDepthBufFC: { value: 1 } },
        vertexShader: BELT_VERT, fragmentShader: BELT_FRAG, transparent: true, depthWrite: false, blending: AdditiveBlending
      });
      materials.push(mat);
      const pts = new Points(geo, mat);
      pts.frustumCulled = false;
      pts.matrixAutoUpdate = false;
      pts.renderOrder = 0;
      pts.visible = false;
      pts.name = "belt:" + G.key;
      SmallBodies.world.add(pts);
      this.groups.push({ key: G.key, name: G.name, offset: G.offset, count: n, points: pts, mat, alpha: info.alpha, sample: null });
    }
    this.computedFor = NaN;
  },
  // Kepler for every object at ms (UTC), heliocentric ICRF km, into each
  // group's buffer. About 32,000 objects: a few milliseconds.
  _compute(ms) {
    const D = this.data, m = this.meta;
    const D2 = Math.PI / 180;
    const days = (ms + SAT_TDB_UTC_MS) / 864e5 + 2440587.5 - m.epochJD;
    const ce = Math.cos(SAT_OBLIQUITY_DEG * D2), se = Math.sin(SAT_OBLIQUITY_DEG * D2);
    for (const g of this.groups) {
      const P = g.points.geometry.attributes.position.array;
      for (let j = 0; j < g.count; j++) {
        const o = (g.offset + j) * 7;
        const a = D[o], e = D[o + 1], inc = D[o + 2] * D2, node = D[o + 3] * D2, peri = D[o + 4] * D2;
        let M = (D[o + 5] + 0.9856076686 / (a * Math.sqrt(a)) * days) * D2;
        M = ((M % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
        let E = e < 0.8 ? M : Math.PI * Math.sign(M || 1);
        for (let k = 0; k < 12; k++) {
          const dE = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
          E -= dE;
          if (Math.abs(dE) < 1e-9) break;
        }
        const xv = a * (Math.cos(E) - e), yv = a * Math.sqrt(1 - e * e) * Math.sin(E);
        const cw = Math.cos(peri), sw = Math.sin(peri), cn = Math.cos(node), sn = Math.sin(node), ci = Math.cos(inc), si = Math.sin(inc);
        const x = xv * (cw * cn - sw * sn * ci) + yv * (-sw * cn - cw * sn * ci);
        const y = xv * (cw * sn + sw * cn * ci) + yv * (-sw * sn + cw * cn * ci);
        const z = xv * (sw * si) + yv * (cw * si);
        // Ecliptic -> ICRF, AU -> km.
        P[j * 3] = x * AU_KM;
        P[j * 3 + 1] = (ce * y - se * z) * AU_KM;
        P[j * 3 + 2] = (se * y + ce * z) * AU_KM;
      }
      g.points.geometry.attributes.position.needsUpdate = true;
      g.sample = null;
    }
    this.computedFor = ms;
    this.computedAt = performance.now();
  },
  update(sky2, settings, camera2, rig2) {
    if (!this.groups.length) return;
    const ms = sky2.date.getTime();
    // At most every 10 minutes of simulated time (and 2 s of real time).
    if (!(Math.abs(ms - this.computedFor) < 6e5) && performance.now() - this.computedAt > 2e3) this._compute(ms);
    if (!isFinite(this.computedFor)) return;
    const k = settings.showOrbits === false ? 0 : sbZoomedOut(camera2.position, rig2);
    const B = Spacecraft._B, sun = Spacecraft._sunW;
    for (const g of this.groups) {
      const on = k > 0.01 && !!B && !!sun;
      g.points.visible = on;
      if (!on) continue;
      g.mat.uniforms.uAlpha.value = g.alpha * k * (Spacecraft._clickedPanel === "belt:" + g.key ? 2.2 : 1); // brighter while its panel is open
      // ICRF -> world, centred on the Sun.
      g.points.matrix.set(B[0].x, B[1].x, B[2].x, sun.x, B[0].y, B[1].y, B[2].y, sun.y, B[0].z, B[1].z, B[2].z, sun.z, 0, 0, 0, 1);
      g.points.matrixWorldNeedsUpdate = true;
    }
  },
  // A click: on a belt if within 8 px of any of a sample of its dots.
  pick(x, y, rect, cam) {
    const v = new Vector3();
    let best = null, bd = 8;
    for (const g of this.groups) {
      if (!g.points.visible) continue;
      const P = g.points.geometry.attributes.position.array;
      const M = g.points.matrix;
      const step = Math.max(1, Math.floor(g.count / 3000));
      for (let j = 0; j < g.count; j += step) {
        v.set(P[j * 3], P[j * 3 + 1], P[j * 3 + 2]).applyMatrix4(M);
        const d = v.clone().sub(cam.position);
        const L = d.length();
        if (L > BELT_FAR_KM) v.copy(cam.position).addScaledVector(d, BELT_FAR_KM / L);
        v.project(cam);
        if (v.z > 1) continue;
        const sx = (v.x * 0.5 + 0.5) * rect.width, sy = (-v.y * 0.5 + 0.5) * rect.height;
        const dd = Math.hypot(sx - x, sy - y);
        if (dd < bd) {
          bd = dd;
          best = g.key;
        }
      }
    }
    return best ? "belt:" + best : null;
  },
  panel(key) {
    const g = this.groups.find((x) => x.key === key);
    const I = BELT_INFO[key];
    if (!g || !I) return null;
    if (!g._node) {
      g._node = document.createElement("div");
      g._node._p = g._node.appendChild(document.createElement("p"));
      g._node._d = g._node.appendChild(document.createElement("p"));
      g._node._d.className = "sc-stale";
    }
    g._node._p.textContent = I.text.replace("{n}", g.count.toLocaleString("en-US"));
    const gen = this.meta && this.meta.generated ? String(this.meta.generated).slice(0, 10) : "";
    const age = this.meta ? (Date.now() - Date.parse(this.meta.generated)) / 864e5 : 0;
    g._node._d.textContent = gen ? `Orbits from JPL's Small-Body Database, ${gen}${age > 45 ? " (no newer data)" : ""}.` : "";
    return { title: I.title, node: g._node };
  }
};
SB_INIT.push((S) => {
  Belts.load();
  liveInterval(() => Belts.load(), 864e5);
  for (const k of Object.keys(BELT_INFO)) Spacecraft.focusPanels["belt:" + k] = () => Belts.panel(k);
  const prev = Spacecraft.pickExtra;
  Spacecraft.pickExtra = (x, y, rect, cam) => (prev && prev(x, y, rect, cam)) || Belts.pick(x, y, rect, cam);
  S.belts = Belts;
});
SB_UPDATE.push((sky2, settings, camera2, rig2) => Belts.update(sky2, settings, camera2, rig2));

  // saturn-src/72-comets.js
// ---- Comets and the daily lists (bundle-style) -----------------------------
// data/smallbody-lists.json (fetch_smallbodies.py, daily): the 25 comets near
// perihelion predicted brightest (SBDB), and the CAD flyby list. Read here
// once at start and every 6 hours; SB_LISTS_HOOKS turn it into rows
// (comets here, flybys in 73-flybys.js) through Spacecraft.setDynamic.
// Positions: live Horizons rows (smallbody-ephem.json), else the weekly
// +-1 year path (smallbody-paths.json). Tails while within 4 AU of the Sun:
// the ion tail straight away from the Sun, the dust tail curving back along
// the orbit. Their directions are real; their length is drawn to show them.
let SB_LISTS = { comets: [], flybys: [], apophis: null, generated: "" };
let SB_LISTS_HOOKS = [];
let sbListsLoad = function sbListsLoad() {
  fetch("data/smallbody-lists.json?t=" + Date.now()).then((r) => (r && r.ok ? r.json() : null)).then((j) => {
    if (!j || j.generated === SB_LISTS.generated) return;
    SB_LISTS = {
      comets: (j.comets && j.comets.kept) || [], flybys: (j.flybys && j.flybys.list) || [],
      apophis: j.apophis || null, generated: j.generated || "", cadSignature: j.flybys && j.flybys.signature
    };
    for (const f of SB_LISTS_HOOKS) {
      try {
        f(SB_LISTS);
      } catch (err) {
        note(err);
      }
    }
  }).catch(() => {});
};
// Dates for panels: a Julian date (TDB, near enough UTC for a day) as text.
let sbJdText = function sbJdText(jd, withTime) {
  const d = new Date((jd - 2440587.5) * 864e5);
  const s = d.toLocaleDateString(I18N.dateLocale("en-US"), { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return withTime ? s + " " + d.toISOString().slice(11, 16) + " UTC" : s;
};

// The predicted brightness: m = M1 + 5 log10(distance from Earth) + K1
// log10(distance from Sun), both in AU (the comet's own M1, K1 from SBDB).
let cometMag = function cometMag(c) {
  const k = c.cfg.comet;
  if (!c.placed || !isFinite(c.sunKm) || !k || !isFinite(k.M1)) return NaN;
  const r = c.sunKm / AU_KM, d = c.earthRangeKm / AU_KM;
  return k.M1 + 5 * Math.log10(d) + (k.K1 || 10) * Math.log10(r);
};
let cometTier = function cometTier(m) {
  return m < 6 ? 1 : m < 12 ? 2 : 3;
};
let cometRows = function cometRows(L) {
  return (L.comets || []).map((k) => ({
    key: k.key, name: k.name, horizons: k.cmd, eph: "sb", recId: k.key, liveCenter: "@10",
    group: "sb", kind: "comet", tier: cometTier(k.mag), color: [0.72, 0.88, 1], status: "Comet",
    info: "A comet: a lump of ice and dust a few kilometres across. Near the Sun its ice turns to gas, which carries dust off into tails that point away from the Sun.",
    comet: { M1: k.M1, K1: k.K1, tp: k.tp, q: k.q, e: k.e, mag: k.mag, des: k.des },
    pathAlpha: 0.35, pathFade: [1e5, 1e6],
    // Tier 1-2: its path whenever zoomed out; tier 3 in focus or clicked.
    show: { marker: null, path: cometTier(k.mag) <= 2 ? { near: "earth", minKm: 2e6 } : null },
    tour: { safeRadius_km: 50, viewDistance_km: 3e7, viewDir: { from: "antiSun", elev: 25 } }
  }));
};
let cometSeeText = function cometSeeText(m) {
  if (!isFinite(m)) return "";
  const how = m < 6 ? "bright enough to see without a telescope from a dark place" : m < 10 ? "bright enough for binoculars" : m < 14 ? "only seen through a telescope" : "so faint that only big telescopes can see it";
  return `Predicted brightness: magnitude ${m.toFixed(1)}, ${how}.`;
};
let COMET_TAIL_NOTE = "Tail direction is real. Its length is drawn to show it, not measured.";
let cometInfoExtra = function cometInfoExtra(c) {
  const k = c.cfg.comet || {};
  const lines = [];
  if (isFinite(k.tp)) {
    const past = (k.tp - 2440587.5) * 864e5 < (Spacecraft._sky ? Spacecraft._sky.date.getTime() : Date.now());
    lines.push(`${past ? "Was" : "Will be"} closest to the Sun on ${sbJdText(k.tp)}, ${k.q.toFixed(2)} times as far from the Sun as the Earth.`);
  }
  lines.push(cometSeeText(cometMag(c)));
  if (c._tailOn) lines.push(COMET_TAIL_NOTE);
  lines.push("Orbit and position: NASA JPL (SBDB, Horizons).");
  return lines.filter(Boolean).map((s) => `<p>${s}</p>`).join("");
};
let visitorInfoExtra = function visitorInfoExtra(c) {
  const o = SB_ORBITS.orbits[c.key];
  const lines = [];
  if (o && isFinite(o.tp)) lines.push(`Closest to the Sun on ${sbJdText(o.tp)}, ${o.q.toFixed(2)} times as far from the Sun as the Earth.`);
  if (c.vel) lines.push(`Speed now: ${Math.hypot(...c.vel).toFixed(1)} km/s round the Sun, too fast for the Sun's gravity to hold it.`);
  lines.push("Orbit and position: NASA JPL (SBDB, Horizons).");
  return lines.map((s) => `<p>${s}</p>`).join("");
};

// Tails: two path meshes per comet (makePathMesh, the travel paths' shader),
// built once along +x as unit length and turned and scaled each frame: x =
// away from the Sun, y = behind the comet's motion (the dust tail's curve).
let CometTails = {
  _proto: null,
  _make() {
    const n = 24;
    const ion = [], dust = [];
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      ion.push([u, 0, 0]);
      dust.push([0.8 * u, 0.35 * u * u, 0]);
    }
    const fadeA = (i, m) => Math.pow(1 - i / (m - 1), 1.4);
    return {
      ion: () => makePathMesh([{ pts: ion, color: [0.55, 0.75, 1], alpha: fadeA }], 2.2, 0, null),
      dust: () => makePathMesh([{ pts: dust, color: [1, 0.93, 0.8], alpha: fadeA }], 5, 0, null)
    };
  },
  // Per pane, after Spacecraft.update.
  update(sky2, settings, camera2, rig2) {
    const S = Spacecraft;
    if (!S._B) return;
    const cam = camera2.position;
    const B = S._B;
    for (const c of S.list) {
      if (c.cfg.kind !== "comet") continue;
      const r = c.sunKm / AU_KM;
      const near = c.placed && r < 4;
      // Shown for tiers 1-2, and for any comet in focus, clicked, or close.
      const show = near && ((c.cfg.tier || 3) <= 2 || S._clicked === c.key || (rig2 && rig2.body === c.key) || c.camDist < 5e7);
      c._tailOn = near;
      let T = c._tails;
      if (!show) {
        if (T) T.group.visible = false;
        continue;
      }
      if (!T) {
        const P = this._proto || (this._proto = this._make());
        T = c._tails = { group: new Group(), ion: P.ion(), dust: P.dust() };
        T.group.matrixAutoUpdate = false;
        T.group.add(T.dust, T.ion);
        T.ion.renderOrder = T.dust.renderOrder = 1;
        S._world.add(T.group);
      }
      // x: away from the Sun; y: against the motion, square to x.
      const X = this._x || (this._x = new Vector3());
      X.copy(c.sunDir).negate();
      const Y = this._y || (this._y = new Vector3());
      const v = c.vel || [0, 0, 0];
      Y.set(0, 0, 0).addScaledVector(B[0], -v[0]).addScaledVector(B[1], -v[1]).addScaledVector(B[2], -v[2]);
      Y.addScaledVector(X, -Y.dot(X));
      if (Y.lengthSq() < 1e-12) Y.set(0, 1, 0).addScaledVector(X, -X.y);
      Y.normalize();
      const Z = this._z || (this._z = new Vector3()).set(0, 0, 0);
      Z.crossVectors(X, Y);
      // Drawn length: longer nearer the Sun (about 15 million km at 1 AU).
      const L = 1.5e7 * Math.min(4, Math.pow(Math.max(r, 0.1), -1.5));
      const k = Math.max(0, Math.min(1, (4 - r) / 1.5));
      // Pulled in toward the camera past the far plane, as the paths.
      const D = cam.distanceTo(c.world) + L;
      const s = (D > SC_FAR_KM ? SC_FAR_KM / D : 1);
      const A = this._a || (this._a = new Vector3());
      A.copy(c.world).sub(cam).multiplyScalar(s).add(cam);
      const q = L * s;
      T.group.matrix.set(X.x * q, Y.x * q, Z.x * q, A.x, X.y * q, Y.y * q, Z.y * q, A.y, X.z * q, Y.z * q, Z.z * q, A.z, 0, 0, 0, 1);
      T.group.matrixWorldNeedsUpdate = true;
      T.group.visible = true;
      // Fainter for the faint comets; fading out as it nears 4 AU.
      const m = cometMag(c);
      const b = isFinite(m) ? Math.max(0.25, Math.min(1, (16 - m) / 8)) : 0.4;
      T.ion.material.uniforms.uOpacity.value = 0.55 * k * b;
      T.dust.material.uniforms.uOpacity.value = 0.45 * k * b;
    }
  },
  // For the checks: each shown tail's angle from the anti-Sun direction (deg).
  angles() {
    const out = {};
    for (const c of Spacecraft.list) {
      const T = c._tails;
      if (!T || !T.group.visible) continue;
      const e = T.group.matrix.elements;
      const ion = new Vector3(e[0], e[1], e[2]).normalize();
      const dust = new Vector3(e[0] * 0.8 + e[4] * 0.35, e[1] * 0.8 + e[5] * 0.35, e[2] * 0.8 + e[6] * 0.35).normalize();
      const anti = c.sunDir.clone().negate();
      out[c.key] = { ion: ion.angleTo(anti) * 180 / Math.PI, dust: dust.angleTo(anti) * 180 / Math.PI, r: c.sunKm / AU_KM };
    }
    return out;
  },
  remove(c) {
    const T = c._tails;
    if (!T) return;
    T.group.parent && T.group.parent.remove(T.group);
    T.ion.geometry.dispose();
    T.dust.geometry.dispose();
    c._tails = null;
  }
};

SB_LISTS_HOOKS.push((L) => {
  const S = Spacecraft;
  for (const c of S.list) if (c.cfg.kind === "comet") CometTails.remove(c);
  S.setDynamic("comet", cometRows(L));
  for (const c of S.list) if (c.cfg.kind === "comet") S.infoExtras[c.key] = cometInfoExtra;
});
SB_INIT.push((SB) => {
  for (const c of Spacecraft.list) if (c.cfg.kind === "visitor") Spacecraft.infoExtras[c.key] = visitorInfoExtra;
  sbListsLoad();
  liveInterval(sbListsLoad, 6 * 36e5);
  SB.tails = CometTails;
  SB.lists = () => SB_LISTS;
});
SB_UPDATE.push((sky2, settings, camera2, rig2) => CometTails.update(sky2, settings, camera2, rig2));

  // saturn-src/73-flybys.js
// ---- Near-Earth asteroid flybys and Apophis (bundle-style) -----------------
// The CAD list in data/smallbody-lists.json (72-comets.js loads it): every
// asteroid passing within 10 lunar distances in the next 60 days (and the
// last 3). Those within 3 days of their closest approach have Earth-centred
// Horizons rows every 10 minutes (smallbody-ephem.json, centre @399) and a
// +-3 day path with a dot at the closest approach (smallbody-paths.json):
// rows of kind "neo", drawn only near the Earth and Moon. The Earth's info
// panel (a click on the Earth) lists the coming ones and counts down to
// Apophis (13 April 2029).
let SB_LD_KM = 384400;
// Size from brightness when no measured size: D = 1329 km / sqrt(p) x
// 10^(-H/5), for a dark (p = 0.05) to a bright (p = 0.25) surface.
let neoSizeText = function neoSizeText(f) {
  if (f.diameter_km > 0) return `about ${neoMeters(f.diameter_km * 1000)} across`;
  if (!isFinite(f.h)) return "";
  const D = (p) => 1329 / Math.sqrt(p) * Math.pow(10, -f.h / 5) * 1000;
  return `about ${neoMeters(D(0.25))} to ${neoMeters(D(0.05))} across`;
};
let neoMeters = function neoMeters(m) {
  if (m >= 1000) return `${(m / 1000).toFixed(m < 1e4 ? 1 : 0)} km`;
  const r = m < 10 ? 1 : m < 100 ? 5 : 10;
  return `${Math.max(1, Math.round(m / r) * r)} m`;
};
// CAD's "2026-Dec-16 05:10" (TDB) -> UTC ms.
let cadMs = function cadMs(s) {
  const t = Date.parse(String(s).replace(/-(\w{3})-/, " $1 ") + " UTC");
  return t - SAT_TDB_UTC_MS;
};
let neoLocal = function neoLocal(ms, year) {
  return new Date(ms).toLocaleString(I18N.dateLocale(void 0), { month: "short", day: "numeric", year: year ? "numeric" : undefined, hour: "2-digit", minute: "2-digit" });
};
let neoRows = function neoRows(L) {
  const have = SmallBodyEphem.data && SmallBodyEphem.data.moons || {};
  return (L.flybys || []).filter((f) => f.key !== "apophis" && have[f.key] && have[f.key].center === "@399").map((f) => ({
    key: f.key, name: f.name.replace(/^\((.*)\)$/, "$1"), horizons: f.cmd, eph: "sb", recId: f.key, liveCenter: "@399",
    group: "sb", kind: "neo", tier: 2, color: [1, 0.86, 0.6], status: "Near-Earth asteroid",
    info: `A small asteroid passing by the Earth, ${neoSizeText(f)}${f.diameter_km > 0 ? "" : " (worked out from how bright it looks)"}.`,
    flyby: f, pathAlpha: 0.6, pathFade: [200, 2000],
    // Near the Earth and Moon only (the Earth's and the Moon's views).
    show: { marker: { near: "earth", km: 2e6 }, path: { near: "earth", km: 2e6 } },
    tour: { safeRadius_km: 1, viewDistance_km: 1.5e5, viewDir: { from: "earth", elev: 20 } }
  }));
};
let neoInfoExtra = function neoInfoExtra(c) {
  const f = c.cfg.flyby;
  const t = cadMs(f.cd_tdb);
  const now = Spacecraft._sky ? Spacecraft._sky.date.getTime() : Date.now();
  const km = f.dist_au * AU_KM;
  return `<p>${t < now ? "Passed" : "Passes"} closest to the Earth on ${neoLocal(t)} (your time): ${Math.round(km).toLocaleString("en-US")} km from the Earth's centre, ${(km / SB_LD_KM).toFixed(2)} times the Moon's distance, at ${f.v_rel.toFixed(1)} km/s.</p><p class="sc-stale">Close approach data: NASA JPL CNEOS. Position: JPL Horizons.</p>`;
};
// The Earth's panel: the next close approaches, and Apophis.
let NeoPanel = {
  _node: null,
  _key: "",
  build(now) {
    const L = SB_LISTS;
    const ahead = (L.flybys || []).map((f) => ({ f, t: cadMs(f.cd_tdb) })).filter((x) => x.t > now - 36e5).sort((a, b) => a.t - b.t).slice(0, 3);
    const key = ahead.map((x) => x.f.key).join(",") + "|" + Math.floor(now / 6e4);
    if (this._node && key === this._key) return this._node;
    this._key = key;
    // One row each: name and time, then how close and how big. (The credits
    // for the whole panel are one line at its end: SunX._earthNode.)
    const el = document.createElement("div");
    const add = (tag, cls, text, to = el) => {
      const e = to.appendChild(document.createElement(tag));
      if (cls) e.className = cls;
      if (text) e.textContent = text;
      return e;
    };
    add("h4", "", "Asteroids passing by");
    if (!ahead.length) add("p", "dim", "No asteroid is known to pass closer than 10 times the Moon's distance in the next 60 days.");
    for (const { f, t } of ahead) {
      const row = add("div", "pn-row");
      add("b", "", f.name.replace(/^\((.*)\)$/, "$1"), row);
      add("span", "", neoLocal(t), row);
      add("div", "pn-sub", `${(f.dist_au * AU_KM / SB_LD_KM).toFixed(1)} Moon distances · ${neoSizeText(f)}`);
    }
    const a = L.apophis;
    if (a) {
      const t = cadMs(a.cd_tdb.replace(/^(\d{4})-(\d\d)-/, (m, y, mo) => `${y}-${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][+mo - 1]}-`));
      const d = t - now;
      // Only when it is near: the last 30 days, and 3 days after.
      const p = d > 30 * 864e5 || d < -3 * 864e5 ? document.createElement("p") : el.appendChild(document.createElement("p"));
      p.className = "sc-status";
      const km = Math.round(a.dist_au * AU_KM / 1000) * 1000;
      if (d > 0) {
        const days = Math.floor(d / 864e5), hours = Math.floor(d % 864e5 / 36e5);
        p.textContent = `Apophis (about ${Math.round(a.diameter_km * 1000)} m across) passes by the Earth in ${days.toLocaleString("en-US")} days ${hours} hours: ${neoLocal(t, true)} (your time), about ${km.toLocaleString("en-US")} km from the Earth's centre. That close approach will be seen without a telescope from Europe, Africa and western Asia.`;
      } else p.textContent = `Apophis passed by the Earth on ${neoLocal(t, true)}, about ${km.toLocaleString("en-US")} km from the Earth's centre.`;
    }
    this._node = el;
    return el;
  }
};
// Where the panels on screen are, so labels in the sky (a flyby's long
// "closest approach" text above all) are not drawn underneath their text.
// Measured twice a second on a timer, never while a frame is being built;
// Sky._placeTiered asks hits() for each label. box: [x0, y0, x1, y1] in the
// label layer's own pixels (a layer is one pane, placed by main.js).
let HudRects = {
  ids: ["events", "zoom", "clock", "solar", "craftinfo", "learn", "tourcap"],
  list: [],
  measure() {
    const out = [];
    for (const id of this.ids) {
      const el = document.getElementById(id);
      if (!el || el.hidden) continue;
      // (#learn itself has no height: its cards do.)
      for (const e of el.offsetHeight ? [el] : el.children) {
        const r = e.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) out.push([r.left - 6, r.top - 4, r.right + 6, r.bottom + 4]);
      }
    }
    this.list = out;
  },
  hits(box, layer) {
    if (!this.list.length) return false;
    const x = parseFloat(layer.style.left) || 0, y = parseFloat(layer.style.top) || 0;
    return this.list.some((r) => box[0] + x < r[2] && box[2] + x > r[0] && box[1] + y < r[3] && box[3] + y > r[1]);
  }
};
SB_INIT.push(() => setInterval(() => {
  if (!isWallpaperPaused()) HudRects.measure();
}, 500));
SB_LISTS_HOOKS.push((L) => {
  const S = Spacecraft;
  // The flyby rows need the live cache (read hourly): try now and after it.
  const apply = () => {
    S.setDynamic("neo", neoRows(SB_LISTS));
    for (const c of S.list) if (c.cfg.kind === "neo") S.infoExtras[c.key] = neoInfoExtra;
  };
  apply();
  if (!SmallBodyEphem.data) setTimeout(apply, 5000);
  NeoPanel._node = null;
});
SB_INIT.push((SB) => {
  // Opened by a click on the Earth (not on its own: the Earth is the
  // wallpaper's home view and stays clear); a click elsewhere closes it.
  Spacecraft.focusPanels["earth:flybys"] = () => ({ title: "Close approaches", node: NeoPanel.build(Spacecraft._sky ? Spacecraft._sky.date.getTime() : Date.now()) });
  const prev = Spacecraft.pickExtra;
  Spacecraft.pickExtra = (x, y, rect, cam) => {
    const hit = prev && prev(x, y, rect, cam);
    if (hit) return hit;
    const v = new Vector3(0, 0, 0).project(cam);
    if (v.z > 1) return null;
    const sx = (v.x * 0.5 + 0.5) * rect.width, sy = (-v.y * 0.5 + 0.5) * rect.height;
    const d = cam.position.length();
    const rPx = 6371 / Math.sqrt(Math.max(1, d * d - 6371 * 6371)) * rect.height / 2 / Math.tan(cam.fov * Math.PI / 360);
    return Math.hypot(sx - x, sy - y) < Math.max(8, rPx) ? "earth:flybys" : null;
  };
  setInterval(() => {
    if (SB_LISTS.generated) {
      Spacecraft.setDynamic("neo", neoRows(SB_LISTS));
      for (const c of Spacecraft.list) if (c.cfg.kind === "neo") Spacecraft.infoExtras[c.key] = neoInfoExtra;
    }
  }, 36e5 + 6e4);
  SB.neoPanel = NeoPanel;
});

  // saturn-src/74-showers.js
// ---- Meteor showers (bundle-style) ------------------------------------------
// data/meteor_showers.json (IMO 2027 calendar; parents from JPL's meteor
// streams list). The peak is worked out, never a fixed date: the moment the
// solar longitude (the Earth's heliocentric ecliptic longitude + 180 deg,
// J2000) equals the shower's. During its active dates a shower has a marker
// at its radiant, brightest at the peak; on the peak night (+-1 day), when
// the camera is at the Earth, meteors streak across the night side where the
// radiant is up, more for a richer shower. Its parent's orbit (SBDB, cached
// for good) is drawn faint and dotted when zoomed out, with a dot where the
// Earth crosses it.
let SHOWERS = null;
let showersTable = function showersTable() {
  if (SHOWERS === null) {
    const j = typeof loadJsonSync === "function" && loadJsonSync("data/meteor_showers.json");
    SHOWERS = (j && j.showers) || [];
  }
  return SHOWERS;
};
// Solar longitude (deg, J2000 ecliptic) at ms.
let solarLongitude = function solarLongitude(ms) {
  const e = HelioVector(Body.Earth, new Date(ms));
  const eps = 23.4392911 * Math.PI / 180;
  const y = Math.cos(eps) * e.y + Math.sin(eps) * e.z;
  return ((Math.atan2(y, e.x) * 180 / Math.PI + 180) % 360 + 360) % 360;
};
// The first moment at or after fromMs when the solar longitude is lam.
let solarLongitudeTime = function solarLongitudeTime(lam, fromMs) {
  const wrap = (d) => ((d % 360) + 540) % 360 - 180;
  let d = ((lam - solarLongitude(fromMs)) % 360 + 360) % 360;
  let t = fromMs + d / 0.98565 * 864e5;
  for (let it = 0; it < 4; it++) t += wrap(lam - solarLongitude(t)) / 0.98565 * 864e5;
  return t;
};
// Peaks between fromMs and toMs: [{shower, t}].
let meteorShowerPeaks = function meteorShowerPeaks(fromMs, toMs) {
  const out = [];
  for (const s of showersTable()) {
    let t = solarLongitudeTime(s.peakSolLon, fromMs);
    while (t < toMs) {
      out.push({ shower: s, t });
      t = solarLongitudeTime(s.peakSolLon, t + 300 * 864e5);
    }
  }
  return out.sort((a, b) => a.t - b.t);
};
// Is the date inside the shower's active dates (which may wrap the year)?
let showerActive = function showerActive(s, date) {
  const md = (date.getUTCMonth() + 1) * 100 + date.getUTCDate();
  const a = s.active[0][0] * 100 + s.active[0][1], b = s.active[1][0] * 100 + s.active[1][1];
  return a <= b ? md >= a && md <= b : md >= a || md <= b;
};
// 0..1: how near the peak (solar longitude), for the radiant's brightness.
let showerStrength = function showerStrength(s, ms) {
  const d = Math.abs(((solarLongitude(ms) - s.peakSolLon) % 360 + 540) % 360 - 180);
  return Math.exp(-d / 2);
};
let showerKey = function showerKey(sstr) {
  return "parent-" + String(sstr).toLowerCase().replace(/[^a-z0-9]/g, "");
};
// Where the Earth crosses the parent's orbit: the orbit point nearest the
// Earth at the shower's peak (heliocentric ICRF km), and how near (AU).
let showerCrossing = function showerCrossing(s, peakMs) {
  const key = showerKey(s.parent);
  const o = SB_ORBITS.orbits[key];
  const k = o && (o._k || (o._k = _sbKep(o)));
  if (!k) return null;
  const e = HelioVector(Body.Earth, new Date(peakMs));
  const E = [e.x * AU_KM, e.y * AU_KM, e.z * AU_KM];
  const rot = _sbEclRot || (_sbEclRot = _satFrame({ frame: "ecliptic" }));
  let best = null;
  // By eccentric anomaly over the whole orbit, then finer near the best.
  const at = (Ecc) => rot(_satKepVec(k, Ecc, true).p);
  const dist = (p) => Math.hypot(p[0] - E[0], p[1] - E[1], p[2] - E[2]);
  let bE = 0, bd = Infinity;
  for (let i = 0; i < 3600; i++) {
    const Ecc = i / 3600 * 2 * Math.PI, d = dist(at(Ecc));
    if (d < bd) { bd = d; bE = Ecc; }
  }
  for (let span = 2 * Math.PI / 3600; span > 1e-9; span /= 4) {
    for (let j = -4; j <= 4; j++) {
      const Ecc = bE + j * span / 4, d = dist(at(Ecc));
      if (d < bd) { bd = d; bE = Ecc; }
    }
  }
  best = { p: at(bE), au: bd / AU_KM, earth: E };
  return best;
};
let parentRows = function parentRows(date) {
  const by = {};
  const ms = date.getTime();
  for (const s of showersTable()) {
    if (!s.parent || !showerActive(s, date)) continue;
    const key = showerKey(s.parent);
    if (!SB_ORBITS.orbits[key]) continue;
    const row = by[key] || (by[key] = {
      key, name: s.parentName.replace(/^Comet |^Asteroid /, ""), horizons: null, eph: "sb", recId: key, liveCenter: "@10",
      group: "sb", kind: "parent", tier: 3, color: [0.8, 0.8, 0.95], status: "", orbitKey: key, dotted: true,
      info: "", showers: [], crossings: [], comet: /P$|^C\//.test(s.parent), pathAlpha: 0.28, pathFade: [1e5, 1e6],
      show: { marker: null, path: { near: "earth", minKm: 2e6 } }
    });
    row.showers.push(s.name);
    const peak = solarLongitudeTime(s.peakSolLon, ms - 182 * 864e5);
    const x = showerCrossing(s, peak);
    if (x) row.crossings.push({ kind: "crossing", name: `nearest the Earth at the ${s.name} peak`, t: peak, date: new Date(peak).toISOString().slice(0, 10), au: x.au.toFixed(3), p: x.p });
  }
  return Object.values(by).map((r) => {
    r.status = `Parent of the ${r.showers.join(" and the ")}`;
    r.info = `${r.comet ? "A comet" : "An asteroid"} that left dust along its orbit (the dotted line); the dot is the part of that orbit nearest the Earth at the peak. Each year the Earth passes through the dust: the specks burn up in the air as the ${r.showers.join(" and the ")}.`;
    return r;
  });
};

let Showers = {
  points: null,
  labels: null,
  rows: [],
  init(SB) {
    const N = showersTable().length;
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(N * 3), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(N * 4), 4));
    this.points = new Points(g, new PointsMaterial({ size: 11, sizeAttenuation: false, vertexColors: true, map: discTexture(), transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending }));
    this.points.frustumCulled = false;
    this.points.matrixAutoUpdate = false;
    this.points.renderOrder = 3;
    SB.world.add(this.points);
    this.world = showersTable().map(() => new Vector3());
    this.labels = { key: "showers", list: showersTable().map((s) => ({ name: s.name + " radiant", tier: 2, size: 3, _on: false })), world: this.world, shown: true, labelOn: (m) => !!m._on };
    SB.sky.outerMoonsMore = SB.sky.outerMoonsMore || [];
    SB.sky.outerMoonsMore.push(this.labels);
    // Meteors: up to 48 short streaks, drawn over the globe.
    const M = 48;
    const mg = new BufferGeometry();
    mg.setAttribute("position", new BufferAttribute(new Float32Array(M * 6), 3));
    mg.setAttribute("color", new BufferAttribute(new Float32Array(M * 8), 4));
    this.streaks = new LineSegments(mg, new LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending }));
    this.streaks.frustumCulled = false;
    this.streaks.renderOrder = 4;
    this.streaks.visible = false;
    SB.world.add(this.streaks);
    this.live = [];
    this._spawnAcc = 0;
    this._lastT = performance.now();
  },
  // The radiant's direction in the world frame (J2000 RA/Dec, turned).
  _dir(s, out) {
    const B = Spacecraft._B;
    const ra = s.radiant[0] * Math.PI / 180, de = s.radiant[1] * Math.PI / 180;
    const x = Math.cos(de) * Math.cos(ra), y = Math.cos(de) * Math.sin(ra), z = Math.sin(de);
    return out.set(0, 0, 0).addScaledVector(B[0], x).addScaledVector(B[1], y).addScaledVector(B[2], z).normalize();
  },
  // Rows for the parents' orbits, when the day changes.
  _rowsFor(date) {
    const day = Math.floor(date.getTime() / 864e5);
    if (day === this._day) return;
    this._day = day;
    const rows = parentRows(date);
    this.rows = rows;
    Spacecraft.setDynamic("parent", rows);
  },
  update(sky2, settings, camera2, rig2) {
    if (!this.points || !Spacecraft._B) return;
    const date = sky2.date, ms = date.getTime();
    this._rowsFor(date);
    const cam = camera2.position;
    const pos = this.points.geometry.attributes.position.array;
    const col = this.points.geometry.attributes.color.array;
    const d = this._d || (this._d = new Vector3());
    const R = 1e9;
    this.peakNight = null;
    showersTable().forEach((s, i) => {
      const on = showerActive(s, date);
      this._dir(s, d);
      pos[i * 3] = d.x * R; pos[i * 3 + 1] = d.y * R; pos[i * 3 + 2] = d.z * R;
      const k = on ? showerStrength(s, ms) : 0;
      const a = on ? 0.35 + 0.65 * k : 0;
      col.set([0.75 + 0.25 * k, 0.9, 1, a], i * 4);
      this.world[i].copy(cam).addScaledVector(d, R);
      this.labels.list[i]._on = on;
      s._on = on;
      // The peak night: within a day of the peak.
      if (on) {
        const pk = solarLongitudeTime(s.peakSolLon, ms - 182 * 864e5);
        const near = Math.abs(pk - ms) < 864e5 ? pk : null;
        if (near && (!this.peakNight || s.zhr > this.peakNight.zhr)) this.peakNight = s;
      }
    });
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
    this.points.matrix.makeTranslation(cam.x, cam.y, cam.z);
    this.points.matrixWorldNeedsUpdate = true;
    if (!Spacecraft._main || camera2 === Spacecraft._main.camera) this._streaks(sky2, cam, rig2);
  },
  // Meteors on the peak night, seen from near the Earth: each one a straight
  // streak 110 to 80 km up, moving away from the radiant, on the night side
  // where the radiant is above the horizon. About one a second for each 20
  // of the shower's ZHR (a symbol of the rate, not a count).
  _streaks(sky2, cam, rig2) {
    const now = performance.now();
    const dt = Math.min(0.25, (now - this._lastT) / 1e3);
    this._lastT = now;
    const s = this.peakNight;
    const atEarth = rig2 && rig2.body === "earth";
    if (s && atEarth) this._spawnAcc += dt * s.zhr / 20;
    else this._spawnAcc = 0;
    const RE = 6371;
    const rad = this._dir(s || showersTable()[0], new Vector3());
    const sun = sky2.sunDir;
    while (this._spawnAcc >= 1 && this.live.length < 48) {
      this._spawnAcc -= 1;
      for (let tries = 0; tries < 24; tries++) {
        const u = new Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
        if (u.lengthSq() > 1 || u.lengthSq() < 1e-4) continue;
        u.normalize();
        const up = u.dot(rad);
        if (up < 0.17 || u.dot(sun) > -0.1) continue;
        const a = u.clone().multiplyScalar(RE + 110);
        if (a.dot(cam) < (RE + 110) * (RE + 110)) continue;
        const L = Math.min(150, 30 / up);
        const b = a.clone().addScaledVector(rad, -L);
        this.live.push({ a, b, t0: now, life: 350 + Math.random() * 450 });
        break;
      }
    }
    this.live = this.live.filter((m) => now - m.t0 < m.life);
    const P = this.streaks.geometry.attributes.position.array, C = this.streaks.geometry.attributes.color.array;
    P.fill(0);
    C.fill(0);
    this.live.forEach((m, i) => {
      const f = (now - m.t0) / m.life;
      // The head runs from a to b; the tail follows, fading.
      const head = m.a.clone().lerp(m.b, Math.min(1, f * 1.4));
      const tail = m.a.clone().lerp(m.b, Math.max(0, f * 1.4 - 0.45));
      P.set([tail.x, tail.y, tail.z, head.x, head.y, head.z], i * 6);
      const al = Math.sin(Math.PI * Math.min(1, f));
      C.set([0.8, 0.9, 1, 0, 0.95, 1, 0.9, al], i * 8);
    });
    this.streaks.geometry.attributes.position.needsUpdate = true;
    this.streaks.geometry.attributes.color.needsUpdate = true;
    this.streaks.visible = this.live.length > 0;
  },
  pick(x, y, rect, cam) {
    const v = new Vector3();
    let best = null, bd = 12;
    showersTable().forEach((s, i) => {
      if (!s._on) return;
      v.copy(this.world[i]).project(cam);
      if (v.z > 1) return;
      const d = Math.hypot((v.x * 0.5 + 0.5) * rect.width - x, (-v.y * 0.5 + 0.5) * rect.height - y);
      if (d < bd) { bd = d; best = "shower:" + s.code; }
    });
    return best;
  },
  panel(code) {
    const s = showersTable().find((x) => x.code === code);
    if (!s) return null;
    const now = Spacecraft._sky ? Spacecraft._sky.date.getTime() : Date.now();
    const pk = solarLongitudeTime(s.peakSolLon, now - 182 * 864e5);
    const M0 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    // Month names in the chosen language (js/core/i18n.js).
    const M = I18N.lang === "en" ? M0 : M0.map((_, i) => new Date(Date.UTC(2027, i, 15)).toLocaleDateString(I18N.locale(), { month: "short", timeZone: "UTC" }));
    const lines = [
      `Up to about ${s.zhr} meteors an hour at the peak, for one person under a perfectly dark sky with the radiant overhead; most places see fewer.`,
      `Peak: ${new Date(pk).toLocaleString(I18N.dateLocale(void 0), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })} (your time), worked out from where the Earth is in its orbit. Active ${M[s.active[0][0] - 1]} ${s.active[0][1]} to ${M[s.active[1][0] - 1]} ${s.active[1][1]}.`,
      `The meteors seem to come from this point in the sky, the radiant, and hit the air at about ${s.speed} km/s.`,
      s.parent ? `The dust comes from ${s.parentName}.` : "Where its dust comes from is not known for sure."
    ];
    const el = document.createElement("div");
    for (const t of lines) el.appendChild(document.createElement("p")).textContent = t;
    const cr = el.appendChild(document.createElement("p"));
    cr.className = "sc-stale";
    cr.textContent = "Data: International Meteor Organization 2027 calendar; parent orbits: NASA JPL SBDB.";
    return { title: `${s.name} meteor shower`, node: el };
  }
};
SB_INIT.push((SB) => {
  Showers.init(SB);
  for (const s of showersTable()) Spacecraft.focusPanels["shower:" + s.code] = () => Showers.panel(s.code);
  const prev = Spacecraft.pickExtra;
  Spacecraft.pickExtra = (x, y, rect, cam) => Showers.pick(x, y, rect, cam) || (prev && prev(x, y, rect, cam)) || null;
  SB.showers = Showers;
  SB.showerPeaks = meteorShowerPeaks;
  SB.showerCrossing = showerCrossing;
  SB.showerTable = showersTable;
});
SB_UPDATE.push((sky2, settings, camera2, rig2) => Showers.update(sky2, settings, camera2, rig2));

