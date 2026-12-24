  // saturn-src/10-ephem.js
// Saturn's moons: where they are. All positions are Saturn-centred ICRF
// (J2000 equatorial) vectors in km, velocities in km/s, for a UTC Date
// (the caller subtracts Saturn's light time first).
// - Near "now": JPL Horizons vectors that fetcher/fetch_saturn.py caches in
//   data/saturn-ephem.json (hourly rows, smoothed with cubic Hermite curves).
// - Otherwise, offline: JPL's mean orbital elements (data/saturn_moons.json,
//   from ssd.jpl.nasa.gov/sats/elem/sep.html) with node and apse precession,
//   in each moon's local Laplace plane, plus a small mean-longitude
//   correction ("fit") fitted to Horizons for 2026 Dec - 2028 Dec.
let SAT_GM_KM3S2 = 37931206.2; // km^3/s^2
// J2000.0 = 2000 Jan 1 12:00 TDB; TDB runs 69.184 s ahead of UTC (since 2017).
let SAT_J2000_MS = Date.UTC(2000, 0, 1, 12);
let SAT_TDB_UTC_MS = 69184;
// Mean obliquity of the J2000 ecliptic (IAU 1976, as JPL uses for its
// ecliptic elements).
let SAT_OBLIQUITY_DEG = 23.4392911;

// One Horizons cache per planet system (Saturn, Uranus, Neptune): the same
// file format, written by the same fetcher.
let makeMoonEphem = function makeMoonEphem(url) {
  const E = {
    data: null,
    load() {
      let p;
      try {
        p = fetch(url + "?t=" + Date.now());
      } catch (e) {
        return Promise.resolve();
      }
      return Promise.resolve(p)
        .then((r) => (r && r.ok ? r.json() : null))
        .then((j) => {
          // Spacecraft caches (same format) call their table "records".
          if (j && !j.moons && j.records) j.moons = j.records;
          if (j && j.moons && j.stepMs > 0) E.data = j;
        })
        .catch(() => {});
    },
    // Hours since the fetcher wrote the cache (Infinity when there is none).
    ageHours() {
      const d = E.data;
      const g = d ? Date.parse(d.generated) : NaN;
      return isFinite(g) ? (Date.now() - g) / 36e5 : Infinity;
    }
  };
  return E;
};
let SaturnEphem = makeMoonEphem("data/saturn-ephem.json");
let UranusEphem = makeMoonEphem("data/uranus-ephem.json");
let NeptuneEphem = makeMoonEphem("data/neptune-ephem.json");

let _satMs = function _satMs(date) {
  return typeof date === "number" ? date : date.getTime();
};
// Days (TDB) from J2000.0.
let _satDays = function _satDays(ms) {
  return (ms + SAT_TDB_UTC_MS - SAT_J2000_MS) / 864e5;
};

// The cached Horizons state, or null when the date is outside the cache.
let _satCacheState = function _satCacheState(m, ms) {
  const EP = m._eph || SaturnEphem;
  const d = EP.data;
  if (!d || !d.moons || !(EP.ageHours() < 72)) return null;
  const rec = d.moons[String(m.id)];
  if (!rec || !rec.rows || rec.rows.length < 2) return null;
  // Each record may have its own step (spacecraft: 1 h, 10 min, 1 min).
  const step = rec.stepMs || d.stepMs;
  const k = (ms - rec.t0) / step;
  const last = rec.rows.length - 1;
  if (!(k >= 0 && k <= last)) return null;
  const i = Math.min(Math.floor(k), last - 1);
  const s = k - i;
  const a = rec.rows[i], b = rec.rows[i + 1];
  const h = step / 1e3; // seconds
  const s2 = s * s, s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
  const d00 = (6 * s2 - 6 * s) / h, d10 = 3 * s2 - 4 * s + 1, d01 = (-6 * s2 + 6 * s) / h, d11 = 3 * s2 - 2 * s;
  const p = [0, 0, 0], v = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    p[c] = h00 * a[c] + h10 * h * a[c + 3] + h01 * b[c] + h11 * h * b[c + 3];
    v[c] = d00 * a[c] + d10 * a[c + 3] + d01 * b[c] + d11 * b[c + 3];
  }
  return { p, v, src: "horizons" };
};

// Mean elements at t days (TDB from J2000): angles in radians.
let _satElements = function _satElements(el, fit, t) {
  const D2 = Math.PI / 180;
  // fit: dL = dL0 + dn u + dn2 u^2 + amp sin(2 pi u / per + ph) degrees on
  // the mean longitude, u = t - t0 days; dN = dN0 + dNn u on the node.
  let dL = 0, dn = 0, dN = 0;
  if (fit) {
    const u = t - (fit.t0 || 0);
    dL = (fit.dL0 || 0) + (fit.dn || 0) * u + (fit.dn2 || 0) * u * u;
    dn = (fit.dn || 0) + 2 * (fit.dn2 || 0) * u;
    if (fit.amp && fit.per) {
      const ph = (2 * Math.PI * u) / fit.per + (fit.ph || 0) * D2;
      dL += fit.amp * Math.sin(ph);
      dn += ((fit.amp * 2 * Math.PI) / fit.per) * Math.cos(ph);
    }
    dN = (fit.dN0 || 0) + (fit.dNn || 0) * u;
  }
  let e = el.e;
  let w = (el.w + (el.dw || 0) * t) * D2;
  // dM: rate of the mean anomaly (the sidereal rate n less the apse and
  // node drift), so that the mean longitude keeps JPL's sidereal period.
  let M = (el.M + (el.dM !== undefined ? el.dM : el.n) * t + dL) * D2;
  if (fit && (fit.dk || fit.dh)) {
    // eccentricity-vector correction (e cos w + dk, e sin w + dh); the mean
    // longitude is kept, so M takes up the change in w.
    const ec = e * Math.cos(w) + (fit.dk || 0), es = e * Math.sin(w) + (fit.dh || 0);
    const w2 = Math.atan2(es, ec);
    e = Math.hypot(ec, es);
    M -= w2 - w;
    w = w2;
  }
  return {
    a: el.a,
    e,
    i: (el.i + ((fit && fit.di) || 0)) * D2,
    node: (el.node + (el.dnode || 0) * t + dN) * D2,
    w,
    M,
    n: (el.n + dn) * D2 / 86400 // rad/s
  };
};

// Orbit-plane ellipse point at eccentric anomaly E -> reference-plane xyz
// (x toward the reference plane's node, z along its pole).
let _satKepVec = function _satKepVec(k, E, withV) {
  const cE = Math.cos(E), sE = Math.sin(E);
  const q = Math.sqrt(1 - k.e * k.e);
  const xv = k.a * (cE - k.e), yv = k.a * q * sE;
  const cw = Math.cos(k.w), sw = Math.sin(k.w), cn = Math.cos(k.node), sn = Math.sin(k.node);
  const ci = Math.cos(k.i), si = Math.sin(k.i);
  const P = [cw * cn - sw * sn * ci, cw * sn + sw * cn * ci, sw * si];
  const Q = [-sw * cn - cw * sn * ci, -sw * sn + cw * cn * ci, cw * si];
  const p = [xv * P[0] + yv * Q[0], xv * P[1] + yv * Q[1], xv * P[2] + yv * Q[2]];
  if (!withV) return { p };
  const f = k.a * k.n / (1 - k.e * cE);
  const vx = -f * sE, vy = f * q * cE;
  return { p, v: [vx * P[0] + vy * Q[0], vx * P[1] + vy * Q[1], vx * P[2] + vy * Q[2]] };
};

let _satKepler = function _satKepler(M, e) {
  M = ((M % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
  let E = e < 0.8 ? M : Math.PI * Math.sign(M || 1);
  for (let k = 0; k < 30; k++) {
    const dE = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= dE;
    if (Math.abs(dE) < 1e-13) break;
  }
  return E;
};

// Rotation from a moon's reference plane to ICRF.
let _satFrame = function _satFrame(el) {
  const D2 = Math.PI / 180;
  if (el.frame === "ecliptic") {
    const ce = Math.cos(SAT_OBLIQUITY_DEG * D2), se = Math.sin(SAT_OBLIQUITY_DEG * D2);
    return (v) => [v[0], ce * v[1] - se * v[2], se * v[1] + ce * v[2]];
  }
  // Laplace plane: pole (RA, Dec) in ICRF; x toward its ascending node on
  // the ICRF equator (RA + 90 deg), z along the pole.
  const a = el.ra * D2, d = el.dec * D2;
  const X = [-Math.sin(a), Math.cos(a), 0];
  const Z = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
  const Y = [Z[1] * X[2] - Z[2] * X[1], Z[2] * X[0] - Z[0] * X[2], Z[0] * X[1] - Z[1] * X[0]];
  return (v) => [
    X[0] * v[0] + Y[0] * v[1] + Z[0] * v[2],
    X[1] * v[0] + Y[1] * v[1] + Z[1] * v[2],
    X[2] * v[0] + Y[2] * v[1] + Z[2] * v[2]
  ];
};

let _satMeanState = function _satMeanState(m, ms, withV) {
  const el = m.el;
  const k = _satElements(el, m.fit, _satDays(ms));
  const E = _satKepler(k.M, k.e);
  const s = _satKepVec(k, E, withV);
  const rot = m._rot || (m._rot = _satFrame(el));
  return { p: rot(s.p), v: withV ? rot(s.v) : null };
};

let saturnMoonState = function saturnMoonState(m, date) {
  const ms = _satMs(date);
  const c = _satCacheState(m, ms);
  if (c) return c;
  const s = _satMeanState(m, ms, true);
  return { p: s.p, v: s.v, src: "mean" };
};

// n + 1 points (the last repeats the first) round the mean orbit as it is
// at `date`, starting half a period before the moon.
let _satOrbitLoop = function _satOrbitLoop(m, date, n) {
  const el = m.el;
  const k = _satElements(el, m.fit, _satDays(_satMs(date)));
  const E0 = _satKepler(k.M, k.e);
  const rot = m._rot || (m._rot = _satFrame(el));
  const pts = [];
  n = Math.max(3, n | 0);
  for (let j = 0; j < n; j++) pts.push(rot(_satKepVec(k, E0 - Math.PI + (2 * Math.PI * j) / n, false).p));
  pts.push(pts[0].slice());
  return pts;
};

let saturnMoonOrbit = function saturnMoonOrbit(m, date, n) {
  return _satOrbitLoop(m, date, n);
};

let saturnOuterMoonPos = function saturnOuterMoonPos(o, date) {
  return _satMeanState(o, _satMs(date), false).p;
};

let saturnOuterMoonOrbit = function saturnOuterMoonOrbit(o, date, n) {
  return _satOrbitLoop(o, date, n);
};

  // saturn-src/20-rings.js
// ---- Saturn's rings (bundle-style: no import/export) -----------------------
// Texture: Solar System Scope, CC BY 4.0 (2k/8k_saturn_ring_alpha), reduced to a
// 4-row radial strip. u = (r - rIn) / (rOut - rIn) along the strip.
// rIn/rOut come from a least-squares fit of the strip's features to PDS Rings
// Node radii (C inner edge, B inner/outer, A inner/outer, Encke gap, F ring):
// worst residual about +/-0.5k km except the A-ring inner edge (-1.6k km); the
// Cassini Division lands at ~118,000-120,400 km (true 117,570-122,050).
let SATURN_RING = {
  rIn: 70600,
  rOut: 141150,
  req: 60268,
  rpol: 54364,
  lo: "textures/saturn/ring-2k.png",
  hi: "textures/saturn/ring-8k.png"
};

// Pasted into the planet's fragment shader after its uniforms. P: surface point
// in the planet's local frame (equatorial radius 1, +y north); L: unit vector to
// the Sun in that frame. Returns the share of sunlight that gets through the
// rings. The texture is sampled unconditionally (no derivatives in branches).
// The strip's opacity as an optical depth (looking straight down), fitted to
// what Cassini's occultations measured: B ring 1.5 and up, A ring about 0.5, C
// ring and Cassini Division about 0.1. How solid a ring looks then follows
// from the angle it is seen or lit at.
let RING_TAU_GLSL = (
  /* glsl */
  `
float ringTau(float a) {
  return 0.37 * pow(-log(1.0 - min(a, 0.985)), 2.16);
}
`
);
let RING_SHADOW_GLSL = (
  /* glsl */
  `
uniform sampler2D uRingTex;
uniform vec2 uRingR;
uniform float uRingOn;
${RING_TAU_GLSL}
float ringTransmit(vec3 P, vec3 L) {
  float ly = abs(L.y) < 1e-5 ? 1e-5 : L.y;
  float t = -P.y / ly;
  vec3 Q = P + L * t;
  float r = length(Q.xz);
  float u = (r - uRingR.x) / max(uRingR.y - uRingR.x, 1e-6);
  float a = texture2D(uRingTex, vec2(clamp(u, 0.0, 1.0), 0.5)).a;
  float tr = exp(-ringTau(a) / max(abs(L.y), 0.02));
  bool hit = uRingOn > 0.5 && t > 0.0 && u >= 0.0 && u <= 1.0;
  return hit ? tr : 1.0;
}
`
);

let SAT_RING_VERT = (
  /* glsl */
  `
varying vec3 vLocal;
${LOG_VERT}
void main() {
  vLocal = position; // planet-local, equatorial radii: no world positions
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  logVert();
}
`
);

let SAT_RING_FRAG = (
  /* glsl */
  `
precision highp float;
uniform sampler2D uRingTex;
uniform vec2 uRingR;     // r_in, r_out in equatorial radii
uniform float uFlat;     // rpol / req
uniform vec3 uSunL;      // Sun direction, planet-local frame
uniform vec3 uCamL;      // camera relative to the planet, local frame, equatorial radii
uniform float uGain;
// Narrow rings (Uranus, Neptune): no texture, each ring from its radius and
// width. uNR[i] = (radius, true width, opacity, smallest opacity when it is
// thinner than a pixel), all radii in equatorial radii; uNArc = arcs on ring
// uArcRing: (centre longitude, half length) in radians, planet-local east
// longitude; uArcB their brightness. uNarrow 0 = Saturn's textured rings.
uniform float uNarrow;
uniform vec4 uNR[16];
uniform float uNCount;
uniform vec4 uNArc[3];
uniform float uArcRing;
varying vec3 vLocal;
${LOG_FRAG}
${RING_TAU_GLSL}
float rhash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float rnoise(vec2 x, float wrap) {
  vec2 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  float y1 = mod(i.y + 1.0, wrap);
  return mix(mix(rhash(i), rhash(i + vec2(1.0, 0.0)), f.x), mix(rhash(vec2(i.x, y1)), rhash(vec2(i.x + 1.0, y1)), f.x), f.y);
}
vec4 narrowRings(float r) {
  float pw = max(fwidth(r), 1e-7);
  float a = 0.0;
  float lon = atan(-vLocal.z, vLocal.x);
  for (int i = 0; i < 16; i++) {
    if (float(i) >= uNCount) break;
    vec4 R = uNR[i];
    if (R.z <= 0.0) continue;
    float hw = max(R.y * 0.5, 0.75 * pw);
    float inside = 1.0 - smoothstep(hw - 0.5 * pw, hw + 0.5 * pw, abs(r - R.x));
    float k = R.z * inside * max(min(1.0, R.y / (1.5 * pw)), R.w);
    if (abs(float(i) - uArcRing) < 0.5) {
      // A faint ring with its brighter arcs.
      float arc = 0.0;
      for (int j = 0; j < 3; j++) {
        vec4 A = uNArc[j];
        if (A.y <= 0.0) continue;
        float d = abs(mod(lon - A.x + 3.14159265, 6.2831853) - 3.14159265);
        arc = max(arc, A.z * (1.0 - smoothstep(A.y * 0.85, A.y * 1.15, d)));
      }
      k *= 0.3 + 2.7 * arc;
    }
    a = 1.0 - (1.0 - a) * (1.0 - clamp(k, 0.0, 1.0));
  }
  // Dark, sooty material, not Saturn's bright ice.
  return vec4(0.45, 0.43, 0.41, a);
}
void main() {
  float r = length(vLocal.xz);
  float u = (r - uRingR.x) / (uRingR.y - uRingR.x);
  vec4 t = texture2D(uRingTex, vec2(clamp(u, 0.0, 1.0), 0.5));
  if (uNarrow > 0.5) t = narrowRings(r);
  if (u < 0.0 || u > 1.0) discard;
  vec3 L = normalize(uSunL);
  vec3 V = normalize(uCamL - vLocal);

  // Saturn's shadow: ray from here toward the Sun against the oblate spheroid
  // (in space squashed so it is a unit sphere); soft edge about 600 km.
  vec3 O = vec3(vLocal.x, vLocal.y / uFlat, vLocal.z);
  vec3 D = vec3(L.x, L.y / uFlat, L.z);
  float A = dot(D, D);
  float B = dot(O, D);
  float miss = sqrt(max(dot(O, O) - B * B / A, 0.0));
  float shadow = (-B / A) > 0.0 ? 1.0 - smoothstep(1.0 - 0.01, 1.0 + 0.01, miss) : 0.0;

  float sinE = abs(L.y);                       // Sun's elevation over the ring plane
  float gate = smoothstep(0.0, 0.03, sinE);    // no glow with the Sun in the plane
  vec3 base = pow(t.rgb, vec3(2.2));
  vec3 c;
  if (V.y * L.y > 0.0) {
    // camera and Sun on the same side: reflected light
    float elev = 0.35 + 0.65 * smoothstep(0.0, 0.25, sinE);
    float phase = 0.8 + 0.2 * max(dot(V, L), 0.0);
    c = base * (1.4 * elev * phase * gate);
  } else {
    // opposite sides: only what filters through, most where the ring is thin
    c = base * (0.25 * (1.0 - t.a * 0.7) * gate);
  }
  float alpha = t.a * 0.95;
  if (uNarrow < 0.5) {
    // Saturn's rings. The strip's colours are already dimmed by its opacity:
    // undo that, and take off its bluish cast (the ice is cream-coloured).
    vec3 ice = pow(clamp(t.rgb / max(t.a, 0.12), 0.0, 1.0), vec3(2.2));
    ice = mix(vec3(dot(ice, vec3(0.3, 0.6, 0.1))), ice, 0.6) * vec3(1.1, 0.98, 0.8);
    float tau = ringTau(t.a);
    // The ringlets' own light and dark, brought out against their surroundings.
    vec4 wide = textureLod(uRingTex, vec2(clamp(u, 0.0, 1.0), 0.5), log2(float(textureSize(uRingTex, 0).x)) - 5.6);
    float line = clamp((t.a - wide.a) * 2.4 + (dot(t.rgb, vec3(0.33)) - dot(wide.rgb, vec3(0.33))) * 2.4, -0.5, 0.4);
    ice *= 1.0 + line;
    // The A ring is a little darker and greyer than the thick B ring.
    ice *= mix(vec3(0.76, 0.78, 0.82), vec3(1.0), smoothstep(0.55, 1.6, tau));
    // Close in: faint clumps drawn out along the orbits (modelled).
    float pr = max(fwidth(r), 1e-7), az = (atan(vLocal.z, vLocal.x) / 6.2831853 + 0.5);
    float g1 = 1.0 - smoothstep(0.0006, 0.002, pr), g2 = 1.0 - smoothstep(0.00018, 0.0006, pr);
    ice *= 1.0 + ((rnoise(vec2(r * 420.0, az * 220.0), 220.0) - 0.5) * 0.22 * g1 + (rnoise(vec2(r * 1500.0, az * 900.0), 900.0) - 0.5) * 0.24 * g2) * smoothstep(0.1, 0.5, tau);
    // The A ring's particles gather in slanted wakes, so its brightness
    // changes round the ring with the angle you see them at (measured: about
    // a tenth, twice round).
    vec2 rd2 = normalize(vLocal.xz), vd2 = V.xz / max(length(V.xz), 1e-4);
    float an = atan(rd2.x * vd2.y - rd2.y * vd2.x, dot(rd2, vd2));
    float wake = smoothstep(2.02, 2.05, r) * smoothstep(0.02, 0.2, length(V.xz));
    ice *= 1.0 + 0.11 * wake * cos(2.0 * (an - 1.15));
    float mu = max(abs(V.y), 0.02), mu0 = max(sinE, 0.004);
    // The C ring and the Cassini Division are darker, dirtier ice.
    ice *= mix(0.45, 1.0, smoothstep(0.08, 0.5, tau));
    alpha = 1.0 - exp(-tau / mu);
    if (V.y * L.y > 0.0) {
      // Lit side: single scattering, brightest with the Sun behind you.
      float s = 2.0 * mu0 / (mu + mu0) * (1.0 - exp(-tau * (1.0 / mu + 1.0 / mu0)));
      float ph = 0.5 + 0.5 * dot(V, L);
      c = ice * 2.7 * clamp(s, 0.0, 1.25) * (0.45 + 0.55 * ph * ph) * gate / max(alpha, 0.05);
    } else {
      // Unlit side: what filters through. Thin rings glow, thick ones are dark.
      float d = mu - mu0;
      float s = abs(d) < 0.004 ? tau / mu * exp(-tau / mu) : mu0 / d * (exp(-tau / mu) - exp(-tau / mu0));
      c = ice * (2.2 * max(s, 0.0) + 0.012) * gate / max(alpha, 0.05);
    }
  }
  c *= (1.0 - shadow) * uGain;
  if (uNarrow < 0.5) {
    // Saturnshine: the planet's sunlit face lights the rings beside it, so
    // the part in its shadow is dim, not black.
    vec3 toP = -normalize(vLocal);
    float face = 0.5 - 0.5 * dot(toP, L);
    c += pow(clamp(t.rgb / max(t.a, 0.12), 0.0, 1.0), vec3(2.2)) * vec3(1.0, 0.86, 0.6) * 0.06 * face * face / (r * r) * smoothstep(0.02, 0.4, t.a);
  }
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(pow(min(c, vec3(1.0)), vec3(1.0 / 2.2)), alpha);
  logFrag();
}
`
);

let ringAnnulusGeometry = function ringAnnulusGeometry(r1, r2, seg) {
  const P = [], I = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg * Math.PI * 2;
    const c = Math.cos(t), s = Math.sin(t);
    P.push(c * r1, 0, s * r1, c * r2, 0, s * r2);
    if (i < seg) {
      const k = i * 2;
      I.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(P, 3));
  g.setIndex(I);
  return g;
};

class SaturnRings {
  // C: SATURN_RING, or a narrow-ring set (Uranus, Neptune: C.narrow true,
  // C.rings [{a, w, op, min, close}] in km, rIn/rOut/req/rpol in km).
  constructor(parent, C) {
    C = C || SATURN_RING;
    this.cfg = C;
    this.texLo = null;
    this.texHi = null;
    this.wantHi = false;
    this.loadingHi = false;
    this.texture = null; // the strip in use now (planet shader can share it)
    this._d = new Vector3();
    this.material = new ShaderMaterial({
      uniforms: {
        uRingTex: { value: null },
        uRingR: { value: { x: C.rIn / C.req, y: C.rOut / C.req } },
        uFlat: { value: C.rpol / C.req },
        uSunL: { value: new Vector3(1, 0, 0) },
        uCamL: { value: new Vector3(0, 0, 10) },
        uGain: { value: 1 },
        uNarrow: { value: C.narrow ? 1 : 0 },
        uNR: { value: Array.from({ length: 16 }, () => new Vector4()) },
        uNCount: { value: 0 },
        uNArc: { value: [new Vector4(), new Vector4(), new Vector4()] },
        uArcRing: { value: -1 },
        logDepthBufFC: { value: 1 }
      },
      vertexShader: SAT_RING_VERT,
      fragmentShader: SAT_RING_FRAG,
      transparent: true,
      depthWrite: false,
      side: DoubleSide
    });
    materials.push(this.material);
    this.mesh = new Mesh(ringAnnulusGeometry(C.rIn / C.req, C.rOut / C.req, 1024), this.material);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
    parent.add(this.mesh);
    if (C.narrow) this._narrowSetup();
    else this._load(C.lo, false);
  }
  _narrowSetup() {
    const C = this.cfg, u = this.material.uniforms;
    const list = C.rings.slice(0, 16);
    u.uNCount.value = list.length;
    list.forEach((g, i) => u.uNR.value[i].set(g.a / C.req, g.w / C.req, g.op, g.min || 0));
    u.uArcRing.value = list.findIndex((g) => g.arcs);
  }
  // Each frame: the faintest dust rings only up close (closeK 0..1), and the
  // arcs where they are now (centres in planet-local east longitude, radians).
  setNarrow(closeK, arcs) {
    const C = this.cfg, u = this.material.uniforms;
    C.rings.slice(0, 16).forEach((g, i) => {
      u.uNR.value[i].z = g.close ? g.op * closeK : g.op;
    });
    for (let j = 0; j < 3; j++) {
      const a = arcs && arcs[j];
      if (a) u.uNArc.value[j].set(a.lon, a.half, a.b, 0);
      else u.uNArc.value[j].set(0, 0, 0, 0);
    }
  }
  _prep(tex) {
    tex.wrapS = ClampToEdgeWrapping;
    tex.wrapT = ClampToEdgeWrapping;
    tex.minFilter = LinearMipmapLinearFilter;
    tex.magFilter = LinearFilter;
    tex.generateMipmaps = true;
    tex.colorSpace = NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  }
  async _load(url, hi) {
    try {
      const tex = await textureFromUrl(url);
      if (!tex) return;
      if (hi) {
        this.loadingHi = false;
        if (!this.wantHi) {
          tex.dispose();
          return;
        }
        this.texHi = this._prep(tex);
      } else {
        this.texLo = this._prep(tex);
      }
      this._pick();
    } catch (err) {
      if (hi) this.loadingHi = false;
      note(err);
    }
  }
  _pick() {
    this.texture = this.wantHi && this.texHi ? this.texHi : this.texLo;
    this.material.uniforms.uRingTex.value = this.texture;
  }
  // true: load the 8K strip (close up); false: drop it, fall back to the 2K.
  setDetail(hi) {
    if (this.cfg.narrow) return;
    hi = !!hi;
    this.wantHi = hi;
    if (hi) {
      if (!this.texHi && !this.loadingHi) {
        this.loadingHi = true;
        this._load(this.cfg.hi, true);
      }
    } else if (this.texHi) {
      const old = this.texHi;
      this.texHi = null;
      this._pick();
      old.dispose();
    }
  }
  // pb: PlanetBody-like (visible, pos, rot, radius, mat.uniforms.uSun)
  update(pb, camera) {
    const m = this.mesh;
    if (!pb || !pb.visible || !(this.texture || this.cfg.narrow)) {
      m.visible = false;
      return;
    }
    const R = pb.radius, p = pb.pos, e = pb.rot.elements;
    m.matrix.set(
      e[0] * R, e[3] * R, e[6] * R, p.x,
      e[1] * R, e[4] * R, e[7] * R, p.y,
      e[2] * R, e[5] * R, e[8] * R, p.z,
      0, 0, 0, 1
    );
    m.matrixWorldNeedsUpdate = true;
    // camera and Sun in the planet's local frame, in doubles
    const u = this.material.uniforms, d = this._d;
    d.x = camera.position.x - p.x;
    d.y = camera.position.y - p.y;
    d.z = camera.position.z - p.z;
    u.uCamL.value.set(
      (d.x * e[0] + d.y * e[1] + d.z * e[2]) / R,
      (d.x * e[3] + d.y * e[4] + d.z * e[5]) / R,
      (d.x * e[6] + d.y * e[7] + d.z * e[8]) / R
    );
    const s = pb.mat.uniforms.uSun.value;
    u.uSunL.value.set(
      s.x * e[0] + s.y * e[1] + s.z * e[2],
      s.x * e[3] + s.y * e[4] + s.z * e[5],
      s.x * e[6] + s.y * e[7] + s.z * e[8]
    ).normalize();
    m.visible = true;
  }
}

  // saturn-src/30-ice-giants.js
// ---- Uranus and Neptune (bundle-style: no import/export) --------------------
// Rings: PDS Rings Node tables (data/outer_rings.json has the full rows).
// Narrow rings are drawn from radius and width with Saturn's ring shader in
// its narrow mode; op = how opaque at full width, min = the faint line left
// when the ring is thinner than a pixel, close = drawn only up close.
let URANUS_RING = {
  narrow: true,
  req: 25559,
  rpol: 24973,
  rIn: 37000,
  rOut: 107000,
  rings: [
    { name: "Zeta", a: 39600, w: 3500, op: 0.05, min: 0 },
    { name: "6", a: 41838, w: 1.5, op: 0.5, min: 0.18 },
    { name: "5", a: 42234, w: 2.3, op: 0.5, min: 0.2 },
    { name: "4", a: 42571, w: 2.3, op: 0.5, min: 0.2 },
    { name: "Alpha", a: 44718, w: 8.5, op: 0.55, min: 0.26 },
    { name: "Beta", a: 45661, w: 9.5, op: 0.55, min: 0.26 },
    { name: "Eta", a: 47176, w: 1.6, op: 0.45, min: 0.16 },
    { name: "Gamma", a: 47627, w: 2.2, op: 0.5, min: 0.2 },
    { name: "Delta", a: 48300, w: 4.6, op: 0.55, min: 0.22 },
    { name: "Lambda", a: 50024, w: 2.3, op: 0.2, min: 0.08 },
    // By far the brightest. Eccentric (e 0.00794, width 20-96 km round the
    // ring); its orientation is not in the PDS table, so drawn at its mean
    // radius and width.
    { name: "Epsilon", a: 51149, w: 58.1, op: 0.85, min: 0.42 },
    { name: "Nu", a: 67300, w: 3800, op: 0.035, min: 0, close: true },
    { name: "Mu", a: 97700, w: 17000, op: 0.025, min: 0, close: true }
  ]
};
let NEPTUNE_RING = {
  narrow: true,
  req: 24764,
  rpol: 24341,
  rIn: 40500,
  rOut: 63500,
  rings: [
    { name: "Galle", a: 42000, w: 2000, op: 0.06, min: 0 },
    { name: "Le Verrier", a: 53200, w: 100, op: 0.3, min: 0.12 },
    { name: "Lassell", a: 55200, w: 4000, op: 0.045, min: 0 },
    // No width in the PDS table: a narrow brightening at Lassell's outer edge.
    { name: "Arago", a: 57200, w: 100, op: 0.14, min: 0.06 },
    { name: "Adams", a: 62933, w: 15, op: 0.22, min: 0.1, arcs: true }
  ]
};

// The Adams ring arcs (Souami et al. 2022, arXiv 2110.12669): the centre of
// Fraternite at 217.43 deg on 2016-08-23 05:33:51.96 UT (MJD 57623.23185137),
// moving 820.11178 deg a day; longitude in Neptune's equator plane from the
// ascending node of that plane on the J2000 Earth equator, prograde. Only
// Fraternite and Egalite remain (Courage and Liberte have faded away).
// Fraternite ~9.6 deg long; Egalite 2 centred 10.7 deg ahead (PDS); Egalite 1
// a little further ahead (its extent is not tabulated: Voyager-era spacing).
let ADAMS_ARCS = [
  { name: "Fraternite", off: 0, half: 4.8, b: 1.0 },
  { name: "Egalite 2", off: 10.7, half: 1.0, b: 0.9 },
  { name: "Egalite 1", off: 12.7, half: 0.6, b: 0.9 }
];
let adamsFraterniteLon = function adamsFraterniteLon(date) {
  const mjd = date.getTime() / 864e5 + 40587;
  return (((217.43 + 820.11178 * (mjd - 57623.23185137)) % 360) + 360) % 360;
};

// Pole and spin (IAU WGCCRE / NAIF pck00011), J2000 equatorial.
// Uranus: pole RA 257.311, Dec -15.175, W = 203.81 - 501.1600928 d (it spins
// backwards about this pole; axis tipped 97.77 deg to its orbit).
// Neptune: N = 357.85 + 52.316 T; RA = 299.36 + 0.70 sin N,
// Dec = 43.46 - 0.51 cos N, W = 249.978 + 541.1397757 d - 0.48 sin N.
let neptuneAxesEqj = function neptuneAxesEqj(date) {
  const d = (date.getTime() - Date.UTC(2000, 0, 1, 12)) / 864e5;
  const N = (357.85 + 52.316 * d / 36525) * Math.PI / 180;
  const ra = 299.36 + 0.7 * Math.sin(N);
  const dec = 43.46 - 0.51 * Math.cos(N);
  const W = 249.978 + 541.1397757 * d - 0.48 * Math.sin(N);
  return planetAxesEqj({ ra: [ra, 0], dec: [dec, 0], w: [W % 360, 0] }, date);
};
// A body with NAIF nutation terms (Triton, BODY801): spin = {ra0, dec0, w0,
// wd, nut: {angles: [[a0, a1 per century]], ra: [], dec: [], pm: []}}.
let iauNutAxesEqj = function iauNutAxesEqj(spin, date) {
  const d = (date.getTime() - Date.UTC(2000, 0, 1, 12)) / 864e5;
  const T = d / 36525;
  const D2 = Math.PI / 180;
  let ra = spin.ra0, dec = spin.dec0, W = spin.w0 + spin.wd * d;
  const n = spin.nut || {};
  (n.angles || []).forEach((ang, k) => {
    const A = (ang[0] + ang[1] * T) * D2;
    ra += (n.ra && n.ra[k] || 0) * Math.sin(A);
    dec += (n.dec && n.dec[k] || 0) * Math.cos(A);
    W += (n.pm && n.pm[k] || 0) * Math.sin(A);
  });
  return planetAxesEqj({ ra: [ra, 0], dec: [dec, 0], w: [((W % 360) + 360) % 360, 0] }, date);
};

// Zonal winds, m/s, by planetographic latitude (deg), positive = in the
// direction the planet spins (prograde).
// Neptune: Sromovsky et al. (1993) fit to Voyager cloud tracking,
// u = -398 + 0.188 lat^2 - 1.2e-5 lat^4 (about -398 at the equator, 0 near
// 50 deg, +235 at 70 deg); no data past ~80 deg, so it tapers to 0 there.
// Uranus: a smooth symmetric profile through the Hubble/Keck values of
// Sromovsky et al. (2015): about -40 at the equator, +58 at 30 deg, a
// +260 m/s jet near 58-60 deg, falling to 0 at the poles.
let iceWindMs = function iceWindMs(planet, latg) {
  const a = Math.abs(latg);
  if (planet === "neptune") {
    const u = -398 + 0.188 * a * a - 1.2e-5 * a * a * a * a;
    const t = Math.min(1, Math.max(0, (90 - a) / 12));
    return u * t * t * (3 - 2 * t);
  }
  const s = Math.sin(a * Math.PI / 180), s2 = s * s;
  return Math.cos(a * Math.PI / 180) * (-40 + 264.1 * s2 + 655.3 * s2 * s2);
};
// The same as drift: degrees a day of east longitude (right-handed about the
// IAU north pole, as the maps are), at planetographic latitude latg.
// Uranus spins backwards about that pole, so its prograde winds run west.
// frame: Neptune's winds were measured against the Voyager radio period
// (16.11 h, the IAU 2009 System III, which OPAL's maps also use); the app
// turns Neptune with the IAU 2015 period (15.97 h, W 541.1397757 deg/day),
// 4.8269 deg/day faster, so in the app's frame everything drifts that much
// further west. Uranus's winds and W both use the Voyager 17.24 h period.
let ICE_SHAPE = { uranus: { re: 25559, rp: 24973, sign: -1, frame: 0 }, neptune: { re: 24764, rp: 24341, sign: 1, frame: -4.8269265 } };
let iceDriftDegDay = function iceDriftDegDay(planet, latg) {
  const S = ICE_SHAPE[planet];
  const beta = Math.atan(S.rp / S.re * Math.tan(latg * Math.PI / 180));
  const rAxis = S.re * 1e3 * Math.max(Math.cos(beta), 0.02);
  return S.sign * iceWindMs(planet, latg) * 86400 / rAxis * 180 / Math.PI + S.frame;
};
// Parametric latitude of the maps' rows -> planetographic, degrees.
let iceLatG = function iceLatG(planet, betaDeg) {
  const S = ICE_SHAPE[planet];
  return Math.atan(S.re / S.rp * Math.tan(betaDeg * Math.PI / 180)) * 180 / Math.PI;
};

// GLSL for the planet shader: the same winds, for mode 9 (Uranus, Neptune).
let ICE_WIND_GLSL = (
  /* glsl */
  `
uniform vec4 uIce; // (sign, equatorial radius km, days since the map was taken, 0 Uranus / 1 Neptune)
uniform float uIceFlat; // rpol / req
uniform vec4 uSpot[4]; // Neptune's dark spots: (lat beta, lon now, half size lon, half size lat), degrees
uniform vec4 uSpotA;   // how strongly each shows (fades out about two years after it was seen)
float iceWind(float latg) {
  float a = abs(latg);
  if (uIce.w > 0.5) {
    float u = -398.0 + 0.188 * a * a - 1.2e-5 * a * a * a * a;
    float t = clamp((90.0 - a) / 12.0, 0.0, 1.0);
    return u * t * t * (3.0 - 2.0 * t);
  }
  float s = sin(radians(a));
  float s2 = s * s;
  return cos(radians(a)) * (-40.0 + 264.1 * s2 + 655.3 * s2 * s2);
}
// Degrees of map longitude the clouds at parametric latitude beta have moved.
float iceShift(float beta) {
  float latg = degrees(atan(tan(radians(clamp(beta, -89.9, 89.9))) / uIceFlat));
  float rAxis = uIce.y * 1000.0 * max(cos(radians(beta)), 0.02);
  float degDay = uIce.x * iceWind(latg) * 86400.0 / rAxis * 57.2957795 + (uIce.w > 0.5 ? -4.8269265 : 0.0);
  return mod(degDay * uIce.z, 360.0);
}
`
);

// Notes shown while one of these is in focus.
let ICE_NOTES = {
  uranus: "Uranus \xB7 day 17 h 14 min 52 s \xB7 tipped 97.8\xB0, spins backwards \xB7 colour and clouds measured by Hubble; finest wisps are modelled",
  neptune: "Neptune \xB7 day 15 h 58 min \xB7 tilted 28.3\xB0 \xB7 colour and clouds measured by Hubble; finest wisps are modelled",
  triton: "Triton \xB7 orbits backwards \xB7 Only part of Triton has been photographed (Voyager 2, 1989)",
  miranda: "Miranda \xB7 Voyager 2 saw only the southern hemisphere (1986); the rest is unmapped",
  ariel: "Ariel \xB7 Voyager 2 saw only the southern hemisphere (1986); the rest is unmapped",
  umbriel: "Umbriel \xB7 Voyager 2 saw only the southern hemisphere (1986); the rest is unmapped",
  titania: "Titania \xB7 Voyager 2 saw only the southern hemisphere (1986); the rest is unmapped",
  oberon: "Oberon \xB7 Voyager 2 saw only the southern hemisphere (1986); the rest is unmapped",
  nereid: "Nereid \xB7 a very stretched orbit, 360 days round \xB7 no map exists"
};

// How bright each moon map is drawn (like SATURN_MOON_GAIN): set from the
// maps' own mean and the moons' albedos. All of these (geometric albedo
// Miranda 0.32, Ariel 0.39, Umbriel 0.21, Titania 0.27, Oberon 0.23, Triton
// 0.76) reach the same cap as Saturn's icy moons: a linear mean of 0.4.
let ICE_MOON_GAIN = { miranda: 1.81, ariel: 1.75, umbriel: 1.3, titania: 1.07, oberon: 1.94, triton: 1.3 };
// Moons with no map (none now: Ariel's came from the zip on its NASA 3D
// Resources page, uranus---ariel/Uranus - Ariel.zip, after the bare
// ariel/Ariel.tif link went dead).
let ICE_MISSING_MAPS = {};

// Small JSON files read once at start-up.
let loadJsonSync = function loadJsonSync(url) {
  try {
    const x = new XMLHttpRequest();
    x.open("GET", url, false);
    x.send();
    if ((x.status === 200 || x.status === 0) && x.responseText) return JSON.parse(x.responseText);
  } catch (err) {
  }
  return null;
};

  // saturn-src/40-marsmoons.js
// Phobos and Deimos: their real shapes and maps.
// Configs come from data/mars_moons.json (marsMoonBodies). Shapes: Ernst,
// Daly, Gaskell et al. 2023 (Earth Planets Space 75:103), stereophotoclinometry
// models from the JHU APL Small Body Mapping Tool, in km in the IAU body-fixed
// frame (+X, longitude 0, faces Mars). They are drawn instead of the unit
// sphere once loaded (PlanetBody: cfg.shape, this._shapeOn, define SHAPE):
// the low one whenever the moon is in view, the fine one only within
// cfg.shape.near km; both are let go with the maps (PlanetBody._release).
//
// Mesh files (textures/marsmoons/*.bin), little-endian:
//   0  "MMSH"   4 uint32 version 1   8 uint32 nVerts   12 uint32 nTris
//   16 uint32 index bytes (2 or 4)   20 float32 km per Int16 step
//   24 float32 largest vertex radius, km   28 uint32 0
//   32 Int16[3 nVerts] positions, in the shader's local frame (x = body +X
//      toward Mars, y = body +Z north, z = -body +Y), padded to 4 bytes
//   .. Int8[3 nVerts] unit normals * 127, same frame, padded to 4 bytes
//   .. Uint16 or Uint32 [3 nTris] indices, counter-clockwise from outside
let marsMoonBodies = function marsMoonBodies(table) {
  const out = {};
  const moons = (table && table.moons) || {};
  for (const key of Object.keys(moons)) {
    const m = moons[key];
    if (!m || !m.circ || !m.R_km) continue;
    const cfg = {
      key,
      name: m.name,
      parent: m.parent || "mars",
      circ: m.circ,
      R: m.R_km,
      axes: m.axes_km,
      home: m.home_km,
      zoom: m.zoom_km,
      closeAlt: Infinity,
      views: [{ label: m.mapLabel || "Viking", mode: 0, map: m.map, layer: null }],
      mapCredit: m.mapCredit,
      tour: m.tour || null,
      info: m.info || null
    };
    if (m.tint) cfg.tint = m.tint;
    if (m.mapHi) cfg.tex = { hi: m.mapHi, near: m.mapNear_km || 10 * m.R_km };
    if (m.shape && m.shape.lo) cfg.shape = { lo: m.shape.lo, hi: m.shape.hi || null, near: m.shape.near_km || 4 * m.R_km, credit: m.shape.credit };
    // Shown in the HUD's note line while the moon is in focus.
    if (m.info && typeof ICE_NOTES !== "undefined") ICE_NOTES[key] = `${m.name} \xB7 ${m.info}`;
    out[key] = cfg;
  }
  return out;
};

let mmParseMesh = function mmParseMesh(buf) {
  const dv = new DataView(buf);
  if (buf.byteLength < 32 || String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== "MMSH") throw new Error("not a moon mesh");
  const nV = dv.getUint32(8, true), nT = dv.getUint32(12, true), ib = dv.getUint32(16, true);
  const sc = dv.getFloat32(20, true), rmax = dv.getFloat32(24, true);
  let o = 32;
  const q = new Int16Array(buf, o, nV * 3);
  o += (nV * 6 + 3) & ~3;
  const qn = new Int8Array(buf, o, nV * 3);
  o += (nV * 3 + 3) & ~3;
  const idx = ib === 2 ? new Uint16Array(buf, o, nT * 3) : new Uint32Array(buf, o, nT * 3);
  const pos = new Float32Array(nV * 3);
  for (let i = 0; i < pos.length; i++) pos[i] = q[i] * sc;
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new BufferAttribute(qn, 3, true));
  geo.setIndex(new BufferAttribute(idx, 1));
  geo.boundingSphere = new Sphere(new Vector3(), rmax);
  geo.userData.maxR = rmax;
  geo.userData.tris = nT;
  return geo;
};

// Draw the moon with geometry g (a shape), or the shared sphere again (g null).
let mmSetGeo = function mmSetGeo(pb, g) {
  if (!pb._sphereGeo) pb._sphereGeo = pb.mesh.geometry;
  const on = !!g;
  pb.mesh.geometry = g || pb._sphereGeo;
  if (on !== !!pb._shapeOn) {
    pb._shapeOn = on;
    if (on) pb.mat.defines.SHAPE = 1;
    else delete pb.mat.defines.SHAPE;
    pb.mat.needsUpdate = true;
  }
};

// Called each frame while the moon is in view (PlanetBody.update), with the
// camera's distance from its centre in km.
let mmShapeLod = function mmShapeLod(pb, dist) {
  const S = pb.cfg.shape;
  const st = pb._shape || (pb._shape = { lo: null, hi: null, busy: false, hiWant: false, gen: 0, failed: 0 });
  st.hiWant = !!S.hi && (dist < S.near || (st.hiWant && dist < S.near * 1.6));
  if (!st.busy && performance.now() > st.failed) {
    const level = !st.lo ? "lo" : st.hiWant && !st.hi ? "hi" : null;
    if (level) {
      st.busy = true;
      const gen = st.gen;
      const url = S[level];
      fetch(url).then((r) => {
        if (!r.ok) throw new Error(`${pb.cfg.name} shape: HTTP ${r.status}`);
        return r.arrayBuffer();
      }).then((buf) => {
        st.busy = false;
        const g = mmParseMesh(buf);
        if (gen !== st.gen || (level === "hi" && !st.hiWant)) {
          g.dispose();
          return;
        }
        st[level] = g;
        sources[pb.cfg.key + (level === "hi" ? "ShapeHD" : "Shape")] = `${S.credit || url}, ${g.userData.tris.toLocaleString("en-US")} triangles`;
      }).catch((err) => {
        st.busy = false;
        st.failed = performance.now() + 6e4;
        note(err);
      });
    }
  }
  if (st.hi && !st.hiWant) {
    if (pb.mesh.geometry === st.hi) mmSetGeo(pb, st.lo);
    st.hi.dispose();
    st.hi = null;
    delete sources[pb.cfg.key + "ShapeHD"];
  }
  const g = (st.hiWant && st.hi) || st.lo;
  if (g && pb.mesh.geometry !== g) mmSetGeo(pb, g);
};

// Out of view for a while (PlanetBody._release): back to the sphere, meshes freed.
let mmShapeRelease = function mmShapeRelease(pb) {
  const st = pb._shape;
  if (!st) return;
  st.gen++;
  mmSetGeo(pb, null);
  for (const k of ["lo", "hi"]) {
    if (st[k]) st[k].dispose();
    st[k] = null;
  }
  st.hiWant = false;
  delete sources[pb.cfg.key + "Shape"];
  delete sources[pb.cfg.key + "ShapeHD"];
};

// A direction given in a moon's body-fixed frame (lat, lon in degrees,
// positive east), as a world vector at the moon's current orientation.
// For the tour: getTourTarget can place the camera at pb.pos + this * distance.
let mmBodyDirToWorld = function mmBodyDirToWorld(pb, latDeg, lonDeg) {
  const a = latDeg * Math.PI / 180, o = lonDeg * Math.PI / 180;
  const v = new Vector3(Math.cos(a) * Math.cos(o), Math.sin(a), -Math.cos(a) * Math.sin(o));
  return v.applyMatrix3(pb.rot).normalize();
};

// The tour fields for a moon from data/mars_moons.json, at this moment.
let marsMoonTourTarget = function marsMoonTourTarget(pb) {
  const T = pb && pb.cfg && pb.cfg.tour;
  if (!T || !pb.placed) return null;
  const vd = T.viewDir || { lat: 0, lon: 0 };
  return {
    id: T.id,
    position: pb.pos.clone(),
    safeRadius: T.safeRadius_km,
    viewDistance: T.viewDistance_km,
    viewDir: mmBodyDirToWorld(pb, vd.lat, vd.lon),
    viewDirBody: { lat: vd.lat, lon: vd.lon }
  };
};

