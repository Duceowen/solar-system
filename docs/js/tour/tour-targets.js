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

