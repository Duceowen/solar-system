  // src/core/units.js
  let A_KM = 6378.137;
  let FLATTENING = 1 / 298.257223563;
  let B_KM = A_KM * (1 - FLATTENING);
  let STAR_RADIUS_KM = 8e6;
  let AU_KM = 1495978707e-1;
  let E2 = FLATTENING * (2 - FLATTENING);
  let deg = function deg(rad2) {
    return rad2 * 180 / Math.PI;
  };
  let rad = function rad(degrees) {
    return degrees * Math.PI / 180;
  };
  let wrap180 = function wrap180(degrees) {
    let x = ((degrees + 180) % 360 + 360) % 360 - 180;
    return x;
  };
  let clamp2 = function clamp2(v, a, b) {
    return Math.max(a, Math.min(b, v));
  };
  let geoPoint = function geoPoint(latDeg, lonDeg) {
    const lat = rad(latDeg);
    const lon = rad(lonDeg);
    const sl = Math.sin(lat);
    const cl = Math.cos(lat);
    const N = A_KM / Math.sqrt(1 - E2 * sl * sl);
    return new Vector3(
      N * cl * Math.cos(lon),
      N * (1 - E2) * sl,
      -N * cl * Math.sin(lon)
    );
  };
  let geoNormal = function geoNormal(latDeg, lonDeg) {
    const lat = rad(latDeg);
    const lon = rad(lonDeg);
    return new Vector3(
      Math.cos(lat) * Math.cos(lon),
      Math.sin(lat),
      -Math.cos(lat) * Math.sin(lon)
    );
  };
  let localNorth = function localNorth(latDeg, lonDeg) {
    if (latDeg > 89.2) return new Vector3(-1, 0, 0);
    if (latDeg < -89.2) return new Vector3(1, 0, 0);
    const p0 = geoPoint(latDeg, lonDeg);
    const p1 = geoPoint(Math.min(89.9, latDeg + 0.05), lonDeg);
    return p1.sub(p0).normalize();
  };
  let geographicFromEquatorial = function geographicFromEquatorial(eqd, gastRad) {
    const c = Math.cos(gastRad);
    const s = Math.sin(gastRad);
    return new Vector3(
      eqd.x * c + eqd.y * s,
      eqd.z,
      eqd.x * s - eqd.y * c
    );
  };
  let latLonOf = function latLonOf(point) {
    const lon = Math.atan2(-point.z, point.x);
    const pxy = Math.hypot(point.x, point.z);
    let lat = Math.atan2(point.y, pxy * (1 - E2));
    for (let i = 0; i < 5; i++) {
      const sl = Math.sin(lat);
      const N = A_KM / Math.sqrt(1 - E2 * sl * sl);
      lat = Math.atan2(point.y + E2 * N * sl, pxy);
    }
    return { lat: deg(lat), lon: deg(lon) };
  };
  let rayEllipsoid = function rayEllipsoid(origin, direction) {
    const ox = origin.x / A_KM;
    const oy = origin.y / B_KM;
    const oz = origin.z / A_KM;
    const dx = direction.x / A_KM;
    const dy = direction.y / B_KM;
    const dz = direction.z / A_KM;
    const A = dx * dx + dy * dy + dz * dz;
    const B = 2 * (ox * dx + oy * dy + oz * dz);
    const C = ox * ox + oy * oy + oz * oz - 1;
    const disc = B * B - 4 * A * C;
    if (disc < 0 || A === 0) return null;
    const s = Math.sqrt(disc);
    let t = (-B - s) / (2 * A);
    if (t < 0) t = (-B + s) / (2 * A);
    if (t < 0) return null;
    return origin.clone().addScaledVector(direction, t);
  };
  let tideAmplitude = function tideAmplitude(distanceKm, massKg) {
    const h2 = 0.6;
    const mEarth = 59722e20;
    const ratio = A_KM / distanceKm;
    return h2 * (massKg / mEarth) * ratio * ratio * ratio;
  };
  let MASS_MOON = 7342e19;
  let MASS_SUN = 19885e26;

  // src/ephemeris/ephemeris.js
  let PLANETS = [
    { body: Body.Mercury, name: "Mercury", color: "#c8b8a0" },
    { body: Body.Venus, name: "Venus", color: "#f0e2c0" },
    { body: Body.Mars, name: "Mars", color: "#e07048" },
    { body: Body.Jupiter, name: "Jupiter", color: "#e8d2a8" },
    { body: Body.Saturn, name: "Saturn", color: "#ead8a8" }
  ];
  let geoDir = function geoDir(body, date) {
    const eqj2 = GeoVector(body, date, true);
    const eqd = RotateVector(Rotation_EQJ_EQD(date), eqj2);
    const gast = SiderealTime(date) * (Math.PI / 12);
    const dir = geographicFromEquatorial(eqd, gast).normalize();
    const distAU = Math.hypot(eqj2.x, eqj2.y, eqj2.z);
    return { dir, distKm: distAU * AU_KM };
  };
  // Precession and nutation for one instant, worked out once and shared by
  // every body placed in that frame (dozens with Saturn's moons).
  let _rotEqd = { t: NaN, r: null };
  let rotationEqjEqd = function rotationEqjEqd(date) {
    const t = date.getTime();
    if (t !== _rotEqd.t) {
      _rotEqd.t = t;
      _rotEqd.r = Rotation_EQJ_EQD(date);
    }
    return _rotEqd.r;
  };
  let Ephemeris = class {
    constructor() {
      this.events = [];
      this._eventKey = "";
    }
    update(date) {
      const sun = geoDir(Body.Sun, date);
      const moon = geoDir(Body.Moon, date);
      const illum = Illumination(Body.Moon, date);
      const phase = MoonPhase(date);
      const bodies = PLANETS.map((p) => {
        const g = geoDir(p.body, date);
        let mag = 0;
        try {
          mag = Illumination(p.body, date).mag;
        } catch (err) {
          mag = 1;
        }
        return { name: p.name, color: p.color, dir: g.dir, distKm: g.distKm, mag };
      });
      bodies.push({
        name: "Moon",
        color: "#d8d4cc",
        dir: moon.dir,
        mag: -11,
        phase
      });
      return {
        date,
        gast: SiderealTime(date) * (Math.PI / 12),
        sunDir: sun.dir,
        moonDir: moon.dir,
        sunDistKm: sun.distKm,
        moonDistKm: moon.distKm,
        moonAmp: tideAmplitude(moon.distKm, MASS_MOON),
        sunAmp: tideAmplitude(sun.distKm, MASS_SUN),
        moonBright: Math.max(0, Math.min(1, illum.phase_fraction)),
        moonPhase: phase,
        subsolar: {
          lat: Math.asin(Math.max(-1, Math.min(1, sun.dir.y))) * 180 / Math.PI,
          lon: Math.atan2(-sun.dir.z, sun.dir.x) * 180 / Math.PI
        },
        bodies
      };
    }
    upcoming(date, storms) {
      const key = date.toISOString().slice(0, 13) + ":" + (storms ? storms.length : 0);
      if (key === this._eventKey) return this.events;
      this._eventKey = key;
      const events = [];
      const push = (t, title, detail) => {
        if (!t || Number.isNaN(t.getTime())) return;
        if (t.getTime() < date.getTime() - 3600 * 1e3) return;
        events.push({ t, title, detail });
      };
      try {
        const phases = [
          [0, "New Moon"],
          [90, "First quarter"],
          [180, "Full Moon"],
          [270, "Last quarter"]
        ];
        const found = [];
        for (const [lon, title] of phases) {
          const hit = SearchMoonPhase(lon, date, 40);
          if (hit) found.push({ t: hit.date, title, detail: "Moon phase" });
        }
        found.sort((a, b) => a.t - b.t);
        found.slice(0, 2).forEach((ev) => push(ev.t, ev.title, ev.detail));
      } catch (err) {
      }
      try {
        const sol = SearchGlobalSolarEclipse(date);
        if (sol && sol.peak) {
          const kind = eclipseKind(sol.kind);
          push(sol.peak.date, `Solar eclipse (${kind})`, "Global eclipse peak");
        }
      } catch (err) {
      }
      try {
        const lun = SearchLunarEclipse(date);
        if (lun && lun.peak) {
          push(lun.peak.date, `Lunar eclipse (${eclipseKind(lun.kind)})`, "Eclipse peak");
        }
      } catch (err) {
      }
      try {
        const year = date.getUTCFullYear();
        for (const y of [year, year + 1]) {
          const s = Seasons(y);
          push(s.mar_equinox.date, "March equinox", "Sun crosses the equator northward");
          push(s.jun_solstice.date, "June solstice", "Sun at its northernmost declination");
          push(s.sep_equinox.date, "September equinox", "Sun crosses the equator southward");
          push(s.dec_solstice.date, "December solstice", "Sun at its southernmost declination");
        }
      } catch (err) {
      }
      // Meteor shower peaks, worked out from the Earth's place in its orbit
      // (meteorShowerPeaks, saturn-src/74-showers.js; data/meteor_showers.json).
      try {
        if (typeof meteorShowerPeaks === "function") {
          for (const p of meteorShowerPeaks(date.getTime() - 2 * 864e5, date.getTime() + 200 * 864e5)) {
            push(new Date(p.t), `${p.shower.name} peak`, `Meteor shower, up to about ${p.shower.zhr} an hour`);
          }
        }
      } catch (err) {
      }
      for (const body of [Body.Mars, Body.Jupiter, Body.Saturn]) {
        try {
          const opp = SearchRelativeLongitude(body, 0, date);
          if (opp) push(opp.date, `${body} opposition`, "Planet opposite the Sun");
        } catch (err) {
        }
      }
      for (const body of [Body.Mercury, Body.Venus]) {
        try {
          const el = SearchMaxElongation(body, date);
          if (el && el.time) {
            push(el.time.date, `${body} greatest elongation`, `${Math.round(el.elongation)}\xB0 ${el.visibility}`);
          }
        } catch (err) {
        }
      }
      try {
        const pairs = [
          [Body.Venus, Body.Jupiter],
          [Body.Mars, Body.Jupiter],
          [Body.Venus, Body.Mars],
          [Body.Jupiter, Body.Saturn]
        ];
        for (const [a, b] of pairs) {
          let best = null;
          let prev = 999;
          for (let d = 0; d <= 100; d += 1) {
            const t = new Date(date.getTime() + d * 864e5);
            const ang = AngleBetween(GeoVector(a, t, false), GeoVector(b, t, false));
            if (prev < 4 && ang > prev && best && best.ang < 2.5 && (d === 0 || best.day > 0)) {
              push(best.t, `${a}\u2013${b} conjunction`, `${best.ang.toFixed(1)}\xB0 apart`);
              break;
            }
            if (ang < prev) best = { t, ang, day: d };
            prev = ang;
          }
        }
      } catch (err) {
      }
      if (storms) {
        for (const storm of storms) push(storm.t, storm.title, storm.detail);
      }
      events.sort((a, b) => a.t - b.t);
      const seen = /* @__PURE__ */ new Set();
      this.events = [];
      for (const ev of events) {
        const id = ev.title + formatWhen(ev.t).slice(0, 6);
        if (seen.has(id)) continue;
        seen.add(id);
        this.events.push(ev);
        if (this.events.length >= 6) break;
      }
      return this.events;
    }
  };
  let eclipseKind = function eclipseKind(kind) {
    if (typeof kind === "string") return kind.toLowerCase();
    return ["none", "penumbral", "partial", "annular", "total"][kind] || "eclipse";
  };

  // src/scene/body.js
  let Body2 = class {
    constructor(id, parent) {
      this.id = id;
      this.radiusKm = 6378.137;
      this.group = new Group();
      this.group.name = id;
      parent.add(this.group);
    }
  };

  // src/scene/deform.js
  let deform = {
    uExag: { value: 1 },
    uMoonAmp: { value: 0 },
    uSunAmp: { value: 0 },
    uMoonDir: { value: new Vector3(1, 0, 0) },
    uSunDir: { value: new Vector3(0, 0, 1) },
    uRadiusKm: { value: 6378.137 },
    // Solar eclipses: the Moon's centre (km, from the Earth's centre) and the
    // Sun's angular radius (radians), for MOON_ECLIPSE below.
    uMoonPos: { value: new Vector3(384400, 0, 0) },
    uSunAng: { value: 4.65e-3 }
  };
  // How much sunlight reaches a point on the Earth past the Moon: the share of
  // the Sun's disc the Moon leaves uncovered, seen from that point (two discs
  // overlapping, in units of the Sun's radius). The umbra (Moon wider than the
  // Sun: none left) is a small dark spot, the penumbra a wide soft shading
  // round it; at an annular eclipse a ring of Sun stays, so no spot goes dark.
  let MOON_ECLIPSE = (
    /* glsl */
    `
uniform vec3 uMoonPos;
uniform float uSunAng;
float moonEclipse(vec3 P, vec3 L) {
  vec3 c = uMoonPos - P;
  float t = dot(c, L);
  if (t <= 0.0 || uSunAng <= 0.0) return 1.0;
  float d = length(c - L * t) / t / uSunAng;
  float r = 1737.4 / t / uSunAng;
  if (d >= 1.0 + r) return 1.0;
  if (d <= abs(1.0 - r)) return 1.0 - min(r * r, 1.0);
  float a1 = acos(clamp((d * d + 1.0 - r * r) / (2.0 * d), -1.0, 1.0));
  float a2 = acos(clamp((d * d + r * r - 1.0) / (2.0 * d * r), -1.0, 1.0));
  float k = sqrt(max(0.0, (-d + 1.0 + r) * (d + 1.0 - r) * (d - 1.0 + r) * (d + 1.0 + r)));
  return clamp(1.0 - (a1 + r * r * a2 - 0.5 * k) / 3.14159265, 0.0, 1.0);
}
`
  );
  let DEFORM = (
    /* glsl */
    `
uniform float uExag;
uniform float uMoonAmp;
uniform float uSunAmp;
uniform vec3 uMoonDir;
uniform vec3 uSunDir;
uniform float uRadiusKm;
uniform float uShell;

vec3 earthNormal(float lat, float lon) {
  // lon 90\xB0E is -Z. See geoPoint in units.js.
  return normalize(vec3(cos(lat) * cos(lon), sin(lat), -cos(lat) * sin(lon)));
}

vec3 earthSurface(float lat, float lon) {
  float f = 0.00335281066;
  float e2 = f * (2.0 - f);
  float sl = sin(lat);
  float cl = cos(lat);
  float N = 1.0 / sqrt(max(1e-6, 1.0 - e2 * sl * sl));
  vec3 p = vec3(N * cl * cos(lon), N * (1.0 - e2) * sl, -N * cl * sin(lon));
  vec3 nrm = earthNormal(lat, lon);
  vec3 md = normalize(uMoonDir);
  vec3 sd = normalize(uSunDir);
  float pm = dot(nrm, md);
  float ps = dot(nrm, sd);
  float tide = uExag * (uMoonAmp * (1.5 * pm * pm - 0.5) + uSunAmp * (1.5 * ps * ps - 0.5));
  return (p * (1.0 + tide) + nrm * uShell) * uRadiusKm;
}
`
  );
  let LOG_VERT = (
    /* glsl */
    `
bool isPerspectiveMatrix(mat4 m) { return m[2][3] == -1.0; }
varying float vFragDepth;
varying float vIsPerspective;
void logVert() {
  vFragDepth = 1.0 + gl_Position.w;
  vIsPerspective = float(isPerspectiveMatrix(projectionMatrix));
}
`
  );
  let LOG_FRAG = (
    /* glsl */
    `
uniform float logDepthBufFC;
varying float vFragDepth;
varying float vIsPerspective;
void logFrag() {
  gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2(vFragDepth) * logDepthBufFC * 0.5;
}
`
  );
  let materials = [];
  let bindDeform = function bindDeform(material, shellKm) {
    material.uniforms.uExag = deform.uExag;
    material.uniforms.uMoonAmp = deform.uMoonAmp;
    material.uniforms.uSunAmp = deform.uSunAmp;
    material.uniforms.uMoonDir = deform.uMoonDir;
    material.uniforms.uSunDir = deform.uSunDir;
    material.uniforms.uRadiusKm = deform.uRadiusKm;
    material.uniforms.uMoonPos = deform.uMoonPos;
    material.uniforms.uSunAng = deform.uSunAng;
    material.uniforms.uShell.value = shellKm / 6378.137;
    material.uniforms.logDepthBufFC = { value: 1 };
    materials.push(material);
    return material;
  };
  let setLogDepth = function setLogDepth(fc) {
    for (const material of materials) material.uniforms.logDepthBufFC.value = fc;
  };
  let makeSphere = function makeSphere(segX, segY) {
    const latlon = [];
    const uv = [];
    const index = [];
    for (let y = 0; y <= segY; y++) {
      const v = y / segY;
      const lat = -Math.PI / 2 + v * Math.PI;
      for (let x = 0; x <= segX; x++) {
        const u = x / segX;
        const lon = -Math.PI + u * Math.PI * 2;
        latlon.push(lat, lon);
        uv.push(u, v);
      }
    }
    const row = segX + 1;
    for (let y = 0; y < segY; y++) {
      for (let x = 0; x < segX; x++) {
        const a = y * row + x;
        const b = a + row;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute("latlon", new Float32BufferAttribute(latlon, 2));
    geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    geo.setIndex(index);
    return geo;
  };
  let VERT = (
    /* glsl */
    `
attribute vec2 latlon;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vLat;
varying float vLon;
${DEFORM}
${LOG_VERT}
void main() {
  vLat = latlon.x;
  vLon = latlon.y;
  vUv = vec2((latlon.y + 3.14159265) / 6.2831853, (latlon.x + 1.5707963) / 3.14159265);
  vec3 nrm = earthNormal(latlon.x, latlon.y);
  vec3 p = earthSurface(latlon.x, latlon.y);
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * nrm);
  gl_Position = projectionMatrix * viewMatrix * world;
  logVert();
}
`
  );

