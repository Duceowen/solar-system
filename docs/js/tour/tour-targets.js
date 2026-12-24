  // saturn-src/90-tour-targets.js
// Tour hooks for the objects added in Dec 2026 (Phobos and Deimos shapes, the
// spacecraft in data/spacecraft.json including the Roadster, the
// heliosphere). One entry point for the later tour job, so it never has to
// read the code behind each object:
//
//   getTourTarget(id) -> null (unknown id, or not placed yet), or
//   { id, pos: Vector3 (world frame, Earth-centred, km, right now),
//     safeRadius: km (the camera must stay at least this far from pos),
//     viewDistance: km (a good camera distance from pos),
//     viewDir: Vector3 (unit, world frame, from pos toward the camera),
//     focus: picker focus number or null, openPanel, showLabel }
//
// ids: "phobos", "deimos", "heliosphere", and every key in
// data/spacecraft.json ("voyager1", "webb", "roadster", ...).
// Small bodies (Dec 2026): every key in data/dwarf_planets.json ("ceres",
// "vesta", "haumea", "eris", "atlas3i", "apophis", ...), today's comets
// ("comet-161p", ...), flybys ("neo-2026yv", ...) and meteor-shower parents
// ("parent-8p"), plus dynamic ids that pick whatever is current, or give
// null when nothing is: "comet:brightest", "flyby:next", "shower:current",
// "belt:main", "belt:kuiper". Small-body targets may carry openPanel as a
// string: the Spacecraft.focusPanels key to show (a belt's, a shower's).
// The Sun upgrade (80-sun.js, SunX.tourTarget), ids "<domain>:<kind>[:<key>]",
// null when nothing is current: "sun:flare:latest" (the newest located flare,
// looking at its spot; extra field flare), "cme:current" (wide: the Sun, the
// storm cloud and the Earth; cme), "dsn:<craft key>" such as "dsn:voyager1"
// (the Earth and the beam heading out; dsn), "sun:magnetic" (field lines
// round the Sun; sunView: the SUN_VIEWS index to set).
// Earth and planet extras (95-planet-extras.js, PlanetX.tourTarget): "earth:snow"
// (northern winter view), "earth:lightning" (the busiest GLM area of the last
// minute, or null), "earth:volcano:<slug>" (this week's list, e.g.
// "earth:volcano:kilauea"), "io:volcano:<slug>" ("io:volcano:loki-patera"),
// "venus:uv" (Venus with the ultraviolet filter on; extra field view).
// tourTargetIds() lists the ids.
let _tourSky = null; // the latest sky state (set each frame by the main loop)
let tourTargetIds = function tourTargetIds() {
  const ids = ["phobos", "deimos", "heliosphere"];
  if (typeof Spacecraft !== "undefined" && Spacecraft.list) for (const c of Spacecraft.list) ids.push(c.key);
  ids.push("comet:brightest", "flyby:next", "shower:current", "belt:main", "belt:kuiper");
  if (typeof SunX !== "undefined") ids.push(...SunX.tourIds());
  if (typeof PlanetX !== "undefined") ids.push(...PlanetX.tourIds());
  return ids;
};
// A J2000 unit vector (RA, Dec in degrees) in the world frame.
let _tourEqj = function _tourEqj(ra, dec) {
  const B = Spacecraft._B, r = ra * Math.PI / 180, d = dec * Math.PI / 180;
  return new Vector3().addScaledVector(B[0], Math.cos(d) * Math.cos(r)).addScaledVector(B[1], Math.cos(d) * Math.sin(r)).addScaledVector(B[2], Math.sin(d)).normalize();
};
// Small bodies' views ("view" in a row's tour fields).
let sbTourTarget = function sbTourTarget(id) {
  const S = Spacecraft;
  if (!S._B) return null;
  const sunPos = S._sunW.clone();
  const eclN = S._eclN.clone();
  const tilt = (dir, deg) => {
    // dir lifted deg toward ecliptic north.
    const p = eclN.clone().addScaledVector(dir, -eclN.dot(dir));
    if (p.lengthSq() < 1e-9) return dir.clone();
    const a = deg * Math.PI / 180;
    return dir.clone().multiplyScalar(Math.cos(a)).addScaledVector(p.normalize(), Math.sin(a)).normalize();
  };
  if (id === "belt:main" || id === "belt:kuiper") {
    const kuiper = id === "belt:kuiper";
    const key = kuiper ? "tno" : "mba";
    if (typeof Belts === "undefined" || !Belts.groups || !Belts.groups.some((g) => g.key === key)) return null;
    // From above the Sun, tipped 35 deg from the ecliptic pole, toward the Earth.
    const toEarth = sunPos.clone().negate().normalize();
    const dir = eclN.clone().multiplyScalar(Math.cos(35 * Math.PI / 180)).addScaledVector(toEarth.addScaledVector(eclN, -eclN.dot(toEarth)).normalize(), Math.sin(35 * Math.PI / 180)).normalize();
    // Main belt (2.1-3.3 AU) with the Trojans (5.2 AU) in frame; the Kuiper
    // belt (30-50 AU) from about 75 AU.
    return { id, pos: sunPos, safeRadius: 3e6, viewDistance: kuiper ? 1.1e10 : 1.6e9, viewDir: dir, focus: 2, openPanel: "belt:" + key, showLabel: false };
  }
  if (id === "shower:current") {
    if (typeof Showers === "undefined" || !_tourSky) return null;
    const ms = _tourSky.date.getTime();
    let best = null, bk = 0;
    for (const s of showersTable()) {
      if (!showerActive(s, _tourSky.date)) continue;
      const k = showerStrength(s, ms) * s.zhr;
      if (k > bk) { bk = k; best = s; }
    }
    if (!best) return null;
    // Over the night side, where the radiant is up.
    const rad = Showers._dir(best, new Vector3());
    const sun = sunPos.clone().normalize();
    const dir = rad.clone().addScaledVector(sun, -1.2).normalize();
    return { id, shower: best.code, name: best.name, pos: new Vector3(), safeRadius: 6600, viewDistance: 26000, viewDir: dir, focus: 0, openPanel: "shower:" + best.code, showLabel: true };
  }
  if (id === "comet:brightest") {
    let best = null, bm = Infinity;
    for (const c of S.list) {
      if (c.cfg.kind !== "comet" || !c.placed) continue;
      const m = cometMag(c);
      if (m < bm) { bm = m; best = c; }
    }
    return best ? Object.assign(sbTourTarget(best.key) || {}, { id, key: best.key, mag: bm }) : null;
  }
  if (id === "flyby:next") {
    const now = _tourSky ? _tourSky.date.getTime() : Date.now();
    let best = null, bt = Infinity;
    for (const c of S.list) {
      if (c.cfg.kind !== "neo" || !c.placed) continue;
      const t = cadMs(c.cfg.flyby.cd_tdb);
      // The next one still to come, else the most recent.
      const score = t >= now ? t - now : 1e13 + now - t;
      if (score < bt) { bt = score; best = c; }
    }
    return best ? Object.assign(sbTourTarget(best.key) || {}, { id, key: best.key }) : null;
  }
  const c = S.byKey(id);
  if (!c || c.cfg.group !== "sb" || !c.placed) return null;
  const T = c.cfg.tour || {};
  const b = (sbTable().bodies || []).find((x) => x.key === id) || (sbTable().visitors || []).find((x) => x.key === id) || {};
  const toSun = c.sunDir.clone();
  let pos = c.world.clone(), dir = null, vd = T.viewDistance_km || 1e4;
  const look = b.look;
  const pole = look ? _tourEqj(look.ra, look.dec) : eclN.clone();
  switch (T.view) {
    case "north-day":
    case "south-day": {
      // Above the north (Ceres) or south (Vesta: Rheasilvia) pole's side, by day.
      const p = T.view === "north-day" ? pole : pole.clone().negate();
      dir = p.multiplyScalar(0.75).addScaledVector(toSun, 0.66).normalize();
      break;
    }
    case "ring-30": {
      // Haumea: 30 deg above its ring plane (its equator), on the lit side.
      const p = pole.clone().multiplyScalar(Math.sign(pole.dot(toSun)) || 1);
      const s = toSun.clone().addScaledVector(p, -toSun.dot(p));
      if (s.lengthSq() < 1e-9) s.copy(eclN);
      dir = s.normalize().multiplyScalar(Math.cos(Math.PI / 6)).addScaledVector(p, Math.sin(Math.PI / 6)).normalize();
      break;
    }
    case "with-moon": {
      // Eris and Dysnomia (Quaoar and Weywot, Orcus and Vanth) both in frame:
      // looking square to the line between them, from the Sun's side.
      const m = S.byKey(T.moon);
      if (m && m.placed) {
        const d = m.world.clone().sub(c.world);
        const u = d.clone().normalize();
        dir = toSun.clone().addScaledVector(u, -toSun.dot(u));
        if (dir.lengthSq() < 1e-9) dir.copy(eclN);
        dir.normalize();
        pos = c.world.clone().addScaledVector(d, 0.5);
        vd = Math.max(vd, d.length() * 2.4);
      } else dir = tilt(toSun, 20);
      break;
    }
    case "whole-path": {
      // 3I/ATLAS: its path seen face on (from its orbit's pole), the Sun and
      // the visitor both in frame.
      const v = c.vel ? new Vector3().addScaledVector(S._B[0], c.vel[0]).addScaledVector(S._B[1], c.vel[1]).addScaledVector(S._B[2], c.vel[2]) : null;
      const r = c.world.clone().sub(sunPos);
      dir = v ? r.clone().cross(v).normalize() : eclN.clone();
      if (dir.dot(eclN) < 0) dir.negate();
      pos = sunPos.clone().addScaledVector(r, 0.5);
      vd = Math.max(vd, r.length() * 1.3);
      break;
    }
    case "day":
      dir = tilt(toSun, 20);
      break;
    default:
      dir = typeof scViewDir === "function" ? scViewDir(c) : tilt(toSun, 20);
  }
  const R = b.R_km || 1;
  const safe = T.safeRadius_km || Math.max(1, R * 1.1);
  return { id, pos, safeRadius: safe, viewDistance: Math.max(vd, safe * 3), viewDir: dir, focus: c.cfg.focus ?? null, openPanel: !!T.openPanel, showLabel: !!T.showLabel, kind: c.cfg.kind };
};
let getTourTarget = function getTourTarget(id) {
  try {
    if (/^(sun|cme|dsn):/.test(id)) return typeof SunX !== "undefined" ? SunX.tourTarget(id) : null;
    if (/^(earth|io|venus):/.test(id)) return typeof PlanetX !== "undefined" ? PlanetX.tourTarget(id) : null;
    if (typeof Spacecraft !== "undefined" && (/^(comet|flyby|shower|belt):/.test(id) || (Spacecraft.byKey(id) && Spacecraft.byKey(id).cfg.group === "sb"))) return sbTourTarget(id);
    if (id === "phobos" || id === "deimos") {
      const pb = typeof planetBodies !== "undefined" && planetBodies[id];
      const t = pb && typeof marsMoonTourTarget === "function" ? marsMoonTourTarget(pb) : null;
      if (!t) return null;
      return { id, pos: t.position, safeRadius: t.safeRadius, viewDistance: t.viewDistance, viewDir: t.viewDir, viewDirBody: t.viewDirBody, focus: id === "phobos" ? 11 : 12, openPanel: false, showLabel: false };
    }
    if (id === "heliosphere") {
      const h = typeof sky !== "undefined" && sky.heliosphere;
      if (!h || !_tourSky || !_tourSky.sunDir) return null;
      const t = h.tourTarget(_tourSky);
      return { id, pos: t.pos, safeRadius: t.safeRadius, viewDistance: t.viewDistance, viewDir: t.viewDir, focus: 2, openPanel: false, showLabel: false, info: h.info && h.info.debate };
    }
    if (typeof Spacecraft !== "undefined" && typeof spacecraftTourTarget === "function") {
      const c = Spacecraft.byKey(id);
      const t = c ? spacecraftTourTarget(id) : null;
      if (!t) return null;
      const T = c.cfg.tour || {};
      return { id, pos: t.pos, safeRadius: t.safeRadius, viewDistance: Math.max(t.viewDistance, t.safeRadius * 3), viewDir: t.viewDir, focus: c.cfg.focus ?? null, openPanel: !!T.openPanel, showLabel: !!T.showLabel };
    }
  } catch (err) {
    if (typeof note === "function") note(err);
  }
  return null;
};

// Is there anything real to see or read at a stop? One check for both tours
// (the random Tour and GuidedTour), from what is true right now: the setting
// that shows it is on, its position is known, its map has loaded, the side in
// view is sunlit and was ever photographed, and its live data is fresh.
//   TourCheck.body(key, settings, view, load), TourCheck.target(id, settings, load)
//     -> { s: "ok" | "wait" | "no", real: true|false, why }
// "wait": its map is still loading. real: false = no picture of it exists, but
// its info panel has something to say. view: { lat, lon } to look from (else
// the home view). load: start loading its map now (kept for two minutes).
let TourCheck = {
  LIT: 0.12, // least part of the disc in view that must be sunlit
  BLANK: 0.35, // most of the sunlit part that may never have been photographed
  FACTS: 40, // fewest letters of info that count as something to read
  _grids: {},
  no(why) {
    return { s: "no", real: false, why };
  },
  // Which parts of a map are flat fill (never photographed): 32 x 16 cells,
  // true = no detail at all. null while loading, false if the file is missing.
  grid(url) {
    if (url in this._grids) return this._grids[url];
    this._grids[url] = null;
    fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
      return r.blob();
    }).then((b) => createImageBitmap(b)).then((bmp) => {
      const c = document.createElement("canvas");
      c.width = 512;
      c.height = 256;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(bmp, 0, 0, 512, 256);
      if (bmp.close) bmp.close();
      const d = g.getImageData(0, 0, 512, 256).data;
      const out = [];
      for (let k = 0; k < 512; k++) {
        const x0 = (k % 32) * 16, y0 = (k >> 5) * 16;
        let a = 0, b2 = 0;
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
          const i = ((y0 + y) * 512 + x0 + x) * 4;
          const l = (d[i] + d[i + 1] + d[i + 2]) / 3;
          a += l;
          b2 += l * l;
        }
        out.push(Math.sqrt(Math.max(0, b2 / 256 - (a / 256) ** 2)) < 1.2);
      }
      this._grids[url] = out;
    }).catch((err) => {
      // Tried again in a minute.
      this._grids[url] = false;
      setTimeout(() => delete this._grids[url], 6e4);
      if (typeof note === "function") note(err);
    });
    return null;
  },
  // The body's map: "ready", "loading", "failed" or "unloaded".
  map(pb, load) {
    const T = pb._tourMap || (pb._tourMap = { t: 0 });
    const now = performance.now();
    if (load) pb._offSince = 0; // (out of view maps are freed two minutes after this)
    if (pb.ready) {
      T.t = 0;
      return "ready";
    }
    if (pb._mapWanted) {
      if (!load) return "unloaded";
      T.t = now;
      pb._loadMap();
      return pb.ready ? "ready" : "loading";
    }
    if (!T.t) T.t = now;
    if (pb._baseBusy || now - T.t < 2e4) return "loading";
    // It did not load: once more after a minute.
    if (now - T.t > 8e4) pb._mapWanted = true;
    return "failed";
  },
  // Directions in the body's own frame: { sun, out (from its planet), r (km
  // from its planet), earth }. Works too for the moons that are only placed
  // when the camera is near their planet. null: no position.
  geom(pb) {
    const par = pb.parentBody;
    if (pb.placed) {
      const inv = pb.rot.clone().transpose();
      const loc = (v) => v.applyMatrix3(inv).normalize();
      const rel = par ? pb.pos.clone().sub(par.pos) : null;
      return { sun: loc(pb.mat.uniforms.uSun.value.clone()), r: rel ? rel.length() : 0, out: rel ? loc(rel) : null, earth: loc(pb.pos.clone().negate()) };
    }
    if (!par || !par.placed || !pb.cfg.state || !_tourSky) return null;
    const date = new Date(_tourSky.date.getTime() - (par.lightSec || 0) * 1e3);
    const st = pb.cfg.state(date);
    if (!st || !(st.r > 0)) return null;
    const vec = (v) => new Vector3(v.x, v.y, v.z);
    let sun = null;
    const body = Body[par.cfg.name];
    if (body) sun = vec(HelioVector(body, date)).negate();
    else {
      const c = Spacecraft.byKey(par.cfg.key);
      if (c && c.helio) sun = new Vector3(-c.helio[0], -c.helio[1], -c.helio[2]);
    }
    if (!sun) return null;
    const Y = vec(st.pole).normalize(), X = vec(st.prime);
    X.addScaledVector(Y, -X.dot(Y)).normalize();
    const Z = new Vector3().crossVectors(X, Y);
    const loc = (v) => new Vector3(v.dot(X), v.dot(Y), v.dot(Z)).normalize();
    return { sun: loc(sun), out: loc(vec(st.dir)), r: st.r, earth: null };
  },
  // What the side in view shows: "" when it is worth seeing, else why not.
  side(pb, G, v, grid) {
    // In its planet's shadow (an eclipse): black, whichever side.
    const par = pb.parentBody;
    if (par && G.out) {
      const along = G.r * G.out.dot(G.sun);
      if (along < 0 && Math.sqrt(Math.max(0, G.r * G.r - along * along)) < par.cfg.R + pb.cfg.R) return "in its planet's shadow";
    }
    let disc = 0, lit = 0, blank = 0;
    const c = new Vector3();
    for (let k = 0; k < 512; k++) {
      const lat = (90 - ((k >> 5) + 0.5) * 11.25) * Math.PI / 180, lon = (-180 + (k % 32 + 0.5) * 11.25) * Math.PI / 180;
      c.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon));
      const w = Math.max(0, v.dot(c)) * Math.cos(lat);
      disc += w;
      if (G.sun.dot(c) < 0.05) continue;
      lit += w;
      if (grid && grid[k]) blank += w;
    }
    if (lit < this.LIT * disc) return "only its night side in view";
    if (blank > this.BLANK * lit) return "the sunlit side was never photographed";
    return "";
  },
  // Something to read: the info panel's own text.
  facts(key) {
    const c = typeof Spacecraft !== "undefined" && Spacecraft.byKey && Spacecraft.byKey(key);
    const pb = typeof planetBodies !== "undefined" && planetBodies[key];
    return !!c && c.placed && String(c.cfg.info || pb && pb.cfg.info || "").length >= this.FACTS;
  },
  body(key, settings, view, load) {
    const st = settings || state;
    if (key === "earth") return { s: "ok", real: true, why: "" };
    if (key === "sun") return st.showSun === false ? this.no("switched off") : { s: "ok", real: true, why: "" };
    if (key === "moon") {
      if (st.showMoon3d === false || typeof moonBody === "undefined") return this.no("switched off");
      if (!moonBody.ready) return { s: "wait", real: true, why: "map loading" };
      // Near new Moon the side facing the Earth is dark.
      const sky2 = _tourSky;
      if (!sky2 || !sky2.moonDir || !sky2.sunDir) return this.no("no position");
      return (1 - sky2.moonDir.dot(sky2.sunDir)) / 2 < 0.04 ? this.no("only its night side in view") : { s: "ok", real: true, why: "" };
    }
    const pb = typeof planetBodies !== "undefined" && planetBodies[key];
    if (!pb || st.showPlanets3d === false) return this.no(pb ? "switched off" : "not loaded");
    // The driver's seat: the cockpit and the live trip figures.
    if (key === "roadster") return pb.placed && pb.trip ? { s: "ok", real: true, why: "" } : this.no("no position");
    // A spacecraft has no globe: its panel is what there is.
    if (pb.cfg.craft || pb.craft) return this.facts(key) ? { s: "ok", real: false, why: "" } : this.no("no position or info");
    const G = this.geom(pb);
    if (!G) return this.no("no position");
    const v0 = pb.cfg.views && pb.cfg.views[0] || {};
    let why = pb.cfg.base && pb.cfg.base.plain ? "no map exists" : "";
    if (!why) {
      const m = this.map(pb, load);
      if (m === "failed") return this.no("its map did not load");
      // Solid worlds with a map file: which parts of it are only fill.
      const grid = v0.mode === 0 && v0.map ? this.grid(v0.map) : void 0;
      if (grid === false) return this.no("its map did not load");
      view = view && view.lat !== void 0 ? view : pb.cfg.tourView;
      let v;
      if (view) v = CameraRig.dirOf(view.lat, view.lon);
      else v = (G.out ? G.out.clone().multiplyScalar(1.2) : G.earth.clone()).add(G.sun); // (as PlanetBody.homeDir)
      if (v.lengthSq() < 1e-6) v.copy(G.sun);
      why = this.side(pb, G, v.normalize(), grid);
      if (!why) return m === "ready" && grid !== null ? { s: "ok", real: true, why } : { s: "wait", real: true, why: "map loading" };
      if (!/never/.test(why)) return this.no(why);
    }
    return this.facts(key) ? { s: "ok", real: false, why } : this.no(why);
  },
  // A getTourTarget id. (Ids of live things give null when nothing is current.)
  target(id, settings, load) {
    const st = settings || state;
    const t = getTourTarget(id);
    if (!t) return this.no("nothing current");
    if (!t.pos || ![t.pos.x, t.pos.y, t.pos.z, t.viewDir.x, t.viewDir.y, t.viewDir.z, t.viewDistance].every(Number.isFinite)) return this.no("no position");
    const now = Date.now(), ok = { s: "ok", real: true, why: "" };
    if (/^dsn:/.test(id)) {
      if (st.showDsn === false || state.showDsn === false) return this.no("switched off");
      const D = SunX.dsn;
      return D && !D.stale && now - D.fetched < 6e5 ? ok : this.no("no fresh data");
    }
    if (/^(sun|cme):/.test(id)) {
      if (st.showSun === false) return this.no("switched off");
      const D = SunX.donki;
      return id !== "cme:current" || D && now - D.fetched < 864e5 ? ok : this.no("no fresh data");
    }
    if (id === "earth:lightning") {
      const b = lightning.busiest;
      return st.showLightning === false ? this.no("switched off") : b && now - b.at < 3e5 && !offsetActive() ? ok : this.no("no fresh data");
    }
    if (id === "earth:snow") return typeof sources !== "undefined" && sources.snow && sources.snow.time ? ok : this.no("no fresh data");
    // (The belts' dots are drawn with the orbit lines.)
    if (/^belt:/.test(id)) return st.showOrbits === false ? this.no("switched off") : ok;
    const c = Spacecraft.byKey(t.key || id);
    if (c && !c.placed) return this.no("no position");
    if (/^(comet|flyby):/.test(id)) {
      if (!c || c.stale) return this.no("no fresh data");
      if (id === "comet:brightest" && !Number.isFinite(t.mag)) return this.no("no fresh data");
      // A flyby's dot is only drawn near the Earth: is it, from this view?
      const cam = t.pos.clone().addScaledVector(t.viewDir, t.viewDistance);
      if (!Spacecraft._rule((c.cfg.show || {}).marker, cam)) return this.no("too far off to be drawn");
      return this.facts(c.key) ? ok : this.no("no info");
    }
    // A world, or a place on one: seen from the target's own side.
    const key = /^io:/.test(id) ? "io" : id;
    const pb = typeof planetBodies !== "undefined" && planetBodies[key];
    if (pb && !pb.cfg.craft && !pb.craft) {
      const ll = pb.placed ? pb.latLonOfDir(t.viewDir) : void 0;
      const r = this.body(key, st, ll, load);
      if (r.s !== "no" && /^io:/.test(id) && t.viewDir.dot(pb.mat.uniforms.uSun.value) < 0.05) return this.no("the volcano is on the night side");
      return r;
    }
    if (c) return st.showPlanets3d === false && c.cfg.focus > 0 ? this.no("switched off") : this.facts(c.key) ? { s: "ok", real: false, why: "" } : this.no("no info");
    return ok;
  },
  // The info panel a target goes with (a comet's, a belt's, a volcano's).
  openPanel(id, t) {
    if (typeof Spacecraft === "undefined" || !t) return;
    const c = Spacecraft.byKey(t.key || id);
    this.closePanel();
    if (typeof t.openPanel === "string") Spacecraft._clickedPanel = t.openPanel;
    else if (c) Spacecraft._clicked = c.key;
    else return;
    Spacecraft._panelAt = 0;
    this._opened = [Spacecraft._clicked, Spacecraft._clickedPanel];
  },
  // Closed again on leaving (unless something else was clicked since).
  closePanel() {
    const o = this._opened;
    this._opened = null;
    if (!o || Spacecraft._clicked !== o[0] || Spacecraft._clickedPanel !== o[1]) return;
    Spacecraft._clicked = Spacecraft._clickedPanel = null;
    Spacecraft._panelAt = 0;
  },
  // The body the picker is on at a target with no focus number of its own
  // (else the last place's info panel would stay up): the Earth for flybys,
  // the Sun for comets.
  focusFor(t) {
    return t.focus != null ? t.focus : t.kind === "neo" ? 0 : 2;
  },
  // The random tour's next stop, chosen while still at this one so its map is
  // in before the camera leaves. Only places with real pictures.
  plan(tour) {
    const now = performance.now();
    if (!tour.state.tour || now < (tour._planAt || 0)) return;
    tour._planAt = now + 1e3;
    for (let n = 0; n < 80; n++) {
      if (tour._plan == null) {
        tour._plan = tour._draw();
        tour._planFrom = now;
        if (tour._plan == null) return;
      }
      const r = this.focus(tour._plan, tour.state, true);
      if (r.s === "ok" && r.real) return;
      if (r.s === "wait" && now - tour._planFrom < 25e3) return;
      tour._plan = null;
    }
  },
  focus(f, settings, load) {
    return this.body(f === 0 ? "earth" : f === 1 ? "moon" : f === 2 ? "sun" : FOCUS_PLANETS[f], settings, void 0, load);
  }
};
