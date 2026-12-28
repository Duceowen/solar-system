  // saturn-src/80-sun.js
// ---- The Sun, upgraded (Dec 2026) ------------------------------------------
// SunX (global): extends SunBody (src/scene/sun.js in app.js) with
//   1. filter views as a disc "as seen from Earth" (SDO via Helioviewer, the
//      last 6 hours looped), drawn on a camera-facing quad that matches the 3D
//      Sun's outline exactly, while the camera looks from near the Earth's side
//   2. the magnetic field: HMI magnetogram disc, and 3D field lines from a
//      PFSS model of the newest NSO GONG hourly map (Web Worker, hourly at most)
//   3. flares: a bright patch, glow and ring where HEK / DONKI place them,
//      following the GOES X-ray curve; 4. steady flare boxes (label system)
//   5. solar storms (CMEs) from NASA CCMC DONKI; 6. Deep Space Network beams
//      (DSN Now); 7. tour targets (sunTourTarget, from getTourTarget).
// Data the wallpaper cannot fetch itself (no CORS: Helioviewer, HEK, GONG)
// comes from fetcher/fetch_sun.py: data/sun/frames.json + frames/*.jpg,
// hek.json, gong.fits + gong.json. DONKI and DSN Now send CORS headers and are
// fetched here; their last answers are kept in IndexedDB (kvGet/kvSet), the
// browser's per-user store, for offline use.
// app.js hooks: SunBody.update -> SunX.sunUpdate (after its own work), the
// frame loop -> SunX.update (after the Sun), _labels -> SunX.labels, the solar
// panel -> SunX.panelHtml, fill() -> SunX.auroraNote, SUN_VIEWS entries carry
// the Helioviewer source id (hv).
let SUNX_R1AU = 959.63; // Helioviewer scales every image to the Sun's size from 1 AU (arcsec)
let SUNX_D = Math.PI / 180;
// The Sun-Earth vector in ICRF (unit, Sun -> Earth), the Earth's distance in
// AU, and the TDB Julian date. Low-precision Sun (Meeus ch. 25), precessed to
// J2000: good to about 0.01 degrees.
let sunxEarthIcrf = function sunxEarthIcrf(ms) {
  const D = SUNX_D;
  const jde = ms / 864e5 + 2440587.5 + 69.2 / 86400;
  const T = (jde - 2451545) / 36525;
  const L0s = 280.46646 + 36000.76983 * T;
  const M = 357.52911 + 35999.05029 * T;
  const C = (1.914602 - 0.004817 * T) * Math.sin(M * D) + (0.019993 - 0.000101 * T) * Math.sin(2 * M * D) + 289e-6 * Math.sin(3 * M * D);
  const e = 0.016708634 - 42037e-9 * T;
  const R = 1.000001018 * (1 - e * e) / (1 + e * Math.cos((M + C) * D));
  const lam = L0s + C - 1.396971 * T - 3086e-7 * T * T;
  const le = (lam + 180) * D, eps = 23.4392911 * D;
  return { v: [Math.cos(le), Math.sin(le) * Math.cos(eps), Math.sin(le) * Math.sin(eps)], R, jde };
};
let SUNX_POLE = (() => {
  const a0 = 286.13 * SUNX_D, d0 = 63.87 * SUNX_D;
  return [Math.cos(d0) * Math.cos(a0), Math.cos(d0) * Math.sin(a0), Math.sin(d0)];
})();
// Carrington longitude of the centre of the disc as seen from the Earth (L0),
// from the IAU rotation model (W = 84.176 + 14.1844 d, at the time the light
// left the Sun). Checked against SDO's CRLN_OBS: within 0.02 degrees.
let sunCarringtonL0 = function sunCarringtonL0(ms) {
  const { v, R, jde } = sunxEarthIcrf(ms);
  const d = jde - 2451545 - 0.0057755183 * R;
  const W = 84.176 + 14.1844 * d;
  const a0 = 286.13 * SUNX_D;
  const node = [Math.cos(a0 + Math.PI / 2), Math.sin(a0 + Math.PI / 2), 0];
  const p = SUNX_POLE;
  const q = [p[1] * node[2] - p[2] * node[1], p[2] * node[0] - p[0] * node[2], p[0] * node[1] - p[1] * node[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const ang = Math.atan2(dot(v, q), dot(v, node)) / SUNX_D;
  return ((ang - W) % 360 + 360) % 360;
};
// A Stonyhurst direction (lat, lon west-positive, degrees) as it was at time
// ms, in ICRF: fixed in space from then on (a CME's path).
let sunxStonyIcrf = function sunxStonyIcrf(lat, lon, ms) {
  const { v } = sunxEarthIcrf(ms);
  const P = SUNX_POLE;
  const pv = v[0] * P[0] + v[1] * P[1] + v[2] * P[2];
  let X = [v[0] - pv * P[0], v[1] - pv * P[1], v[2] - pv * P[2]];
  const n = Math.hypot(...X);
  X = X.map((c) => c / n);
  const Wst = [P[1] * X[2] - P[2] * X[1], P[2] * X[0] - P[0] * X[2], P[0] * X[1] - P[1] * X[0]];
  const a = lat * SUNX_D, o = lon * SUNX_D;
  const ca = Math.cos(a);
  return [0, 1, 2].map((i) => ca * (Math.cos(o) * X[i] + Math.sin(o) * Wst[i]) + Math.sin(a) * P[i]);
};
let sunxIcrfToWorld = function sunxIcrfToWorld(v, sky) {
  return geographicFromEquatorial(RotateVector(Rotation_EQJ_EQD(sky.date), { x: v[0], y: v[1], z: v[2] }), sky.gast).normalize();
};
// GOES class -> peak flux (W/m^2); and a size step on a log scale (C1 = 1, M1 = 2, X1 = 3).
let sunxClassFlux = function sunxClassFlux(c) {
  const m = /^([ABCMX])(\d+(?:\.\d+)?)/.exec(String(c || "").trim().toUpperCase());
  if (!m) return 0;
  return { A: 1e-8, B: 1e-7, C: 1e-6, M: 1e-5, X: 1e-4 }[m[1]] * Number(m[2]);
};
let sunxEsc = function sunxEsc(s) {
  return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
};
let sunxLocal = function sunxLocal(ms) {
  // Shown in the computer's local time, with the day.
  return new Date(ms).toLocaleString(I18N.dateLocale(void 0), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
let sunxUtc = function sunxUtc(ms) {
  return new Date(ms).toISOString().slice(11, 16) + " UTC";
};
let sunxDate = function sunxDate(ms) {
  return new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";
};
let sunxParse = function sunxParse(s) {
  if (!s) return NaN;
  s = String(s).trim().replace(" ", "T");
  if (!/[zZ]|[+-]\d\d:?\d\d$/.test(s)) s += "Z";
  return Date.parse(s);
};
// Stonyhurst from DONKI's "N15W74" (lon west-positive).
let sunxParseLoc = function sunxParseLoc(s) {
  const m = /^([NS])(\d+)([EW])(\d+)$/.exec(String(s || "").trim().toUpperCase());
  if (!m) return null;
  return { lat: (m[1] === "N" ? 1 : -1) * Number(m[2]), lon: (m[3] === "W" ? 1 : -1) * Number(m[4]) };
};

// ---- shaders -----------------------------------------------------------------
let SUNX_DISC_VERT = `
varying vec2 vUv;
${LOG_VERT}
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  logVert();
}`;
let SUNX_DISC_FRAG = `
uniform sampler2D uA;
uniform sampler2D uB;
uniform float uMix;
uniform float uHasB;
uniform float uW;
uniform float uF;
varying vec2 vUv;
${LOG_FRAG}
void main() {
  // The corona round the limb, from the film (its face is laid on the globe
  // itself: sun.js SUN_FRAG). p: solar radii from the disc centre (uF: disc
  // radius / half the frame). It fades out well inside the frame: no square
  // border.
  vec2 p = (vUv - 0.5) * 2.0 / uF;
  float r = length(p);
  float aa = fwidth(r) * 1.5;
  if (r < 1.0 - aa) discard;
  vec2 t = vec2(vUv.x, 1.0 - vUv.y);
  vec3 c = texture2D(uA, t).rgb;
  if (uHasB > 0.5) c = mix(c, texture2D(uB, t).rgb, uMix);
  float fade = (1.0 - smoothstep(1.26, 1.5, r)) * smoothstep(1.0 - aa, 1.0, r);
  gl_FragColor = vec4(c * fade * uW, 1.0);
  logFrag();
}`;
let SUNX_LINE_VERT = `
attribute vec3 color;
varying vec3 vCol;
varying float vCam;
${LOG_VERT}
void main() {
  vCol = color;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vCam = -mv.z;
  gl_Position = projectionMatrix * mv;
  logVert();
}`;
let SUNX_LINE_FRAG = `
uniform vec2 uNear;
uniform float uA;
varying vec3 vCol;
varying float vCam;
${LOG_FRAG}
void main() {
  // Fade out in front of the camera, so it can fly through the lines.
  float f = smoothstep(uNear.x, uNear.y, vCam);
  gl_FragColor = vec4(vCol * f * uA, 1.0);
  logFrag();
}`;
let SUNX_GLOW_FRAG = `
uniform float uI;
uniform float uRing;
uniform float uRingA;
uniform vec3 uCol;
varying vec2 vUv;
${LOG_FRAG}
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float g = exp(-r * r * 9.0) * 0.9 + exp(-r * 3.2) * 0.25;
  float ring = uRingA * exp(-pow((r - uRing) / 0.05, 2.0));
  float a = (g * uI + ring) * (1.0 - smoothstep(0.92, 1.0, r));
  gl_FragColor = vec4(uCol * a, 1.0);
  logFrag();
}`;
let SUNX_CME_VERT = `
varying vec3 vN;
varying vec3 vW;
${LOG_VERT}
void main() {
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  logVert();
}`;
// Storm cloud brightness: very faint, so several overlapping clouds stay in
// the background.
let SUNX_CME_A = 0.02;
let SUNX_CME_FRAG = `
uniform float uA;
uniform vec3 uCol;
uniform vec2 uNear;
varying vec3 vN;
varying vec3 vW;
${LOG_FRAG}
void main() {
  vec3 V = normalize(cameraPosition - vW);
  // Brighter where the shell is seen edge-on, like a real halo CME.
  float rim = 1.0 - abs(dot(normalize(vN), V));
  float a = uA * (0.1 + 0.9 * pow(rim, 3.0));
  a *= smoothstep(uNear.x, uNear.y, length(cameraPosition - vW));
  gl_FragColor = vec4(uCol * a, 1.0);
  logFrag();
}`;
// The beams are soft screen-space quads like every other line (LINE_GLSL in
// js/core/sky.js: at least 2 screen pixels wide, dimmed by opacity only).
// aS: log10 km from the dish at this end and at the other.
let SUNX_BEAM_VERT = `
attribute vec3 aOther;
attribute float aSide;
attribute vec2 aS;
attribute float aDir;
attribute float aB;
uniform vec2 uRes;
uniform float uWidth;
uniform float uPx;
varying float vSide;
varying float vS;
varying float vDir;
varying float vB;
varying vec3 vW;
${LOG_VERT}
${LINE_GLSL}
// Trims a-b to what is in front of the camera and near the screen (as the
// sky's lines do); returns how far along the trimmed first end lies.
float clipBeam(inout vec4 a, inout vec4 b) {
  float t0 = 0.0, t1 = 1.0;
  vec4 d = b - a;
  for (int i = 0; i < 5; i++) {
    float fa, fd;
    if (i == 0) { fa = a.w - 1e-3 * max(abs(a.w), abs(b.w)) - 1e-6; fd = d.w; }
    else if (i == 1) { fa = 4.0 * a.w - a.x; fd = 4.0 * d.w - d.x; }
    else if (i == 2) { fa = 4.0 * a.w + a.x; fd = 4.0 * d.w + d.x; }
    else if (i == 3) { fa = 4.0 * a.w - a.y; fd = 4.0 * d.w - d.y; }
    else { fa = 4.0 * a.w + a.y; fd = 4.0 * d.w + d.y; }
    if (abs(fd) < 1e-20) {
      if (fa < 0.0) return -1.0;
    } else {
      float t = -fa / fd;
      if (fd > 0.0) t0 = max(t0, t); else t1 = min(t1, t);
    }
  }
  if (t0 >= t1) return -1.0;
  vec4 a2 = a + d * t0;
  b = a + d * t1;
  a = a2;
  return t0;
}
void main() {
  vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vec4 b = projectionMatrix * modelViewMatrix * vec4(aOther, 1.0);
  vSide = sign(aSide);
  vDir = aDir;
  vB = aB;
  float t = clipBeam(a, b);
  vS = mix(aS.x, aS.y, max(t, 0.0));
  vW = (modelMatrix * vec4(mix(position, aOther, max(t, 0.0)), 1.0)).xyz;
  if (t < 0.0) {
    gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
    logVert();
    return;
  }
  vec2 sa = a.xy / a.w * uRes * 0.5;
  vec2 sb = b.xy / b.w * uRes * 0.5;
  vec2 d = (sb - sa) * (abs(aSide) > 1.5 ? -1.0 : 1.0);
  float len = length(d);
  vec2 n = len > 1e-4 ? vec2(-d.y, d.x) / len : vec2(0.0);
  // Seen end-on a piece is a dot whose sideways direction flips: fade it.
  vB *= smoothstep(0.75, 3.0, len / max(uPx, 1.0));
  gl_Position = a;
  gl_Position.xy += n * sign(aSide) * lineHalf(uWidth, uPx) / (uRes * 0.5) * a.w;
  logVert();
}`;
let SUNX_BEAM_FRAG = `
uniform float uTime;
uniform float uWidth;
uniform float uPx;
uniform float uHome;
uniform vec2 uNear;
varying float vSide;
varying float vS;
varying float vDir;
varying float vB;
varying vec3 vW;
${LOG_FRAG}
${LINE_GLSL}
void main() {
  // vS: log10 of the distance from the dish in km, so the dashes keep a
  // visible spacing at every zoom. vDir +1: downlink (toward the Earth).
  float ph = fract(vS * 6.0 + vDir * uTime * 0.6);
  float dash = 0.35 + 0.65 * smoothstep(0.0, 0.15, ph) * (1.0 - smoothstep(0.45, 0.6, ph));
  vec3 v = vW - cameraPosition;
  float L = length(v);
  float a = lineProfile(vSide, uWidth, uPx) * dash * vB * smoothstep(uNear.x, uNear.y, L);
  // At the Earth (uHome 1) the beams stay clear of the globe: nothing over
  // its disc, coming in softly outside the limb, and gentler overall. How
  // far this line of sight passes from the Earth's centre, in Earth radii:
  vec3 dir = v / max(L, 1e-6);
  float miss = dot(cameraPosition, dir) < 0.0 ? length(cross(cameraPosition, dir)) / 6378.0 : 1e3;
  a *= mix(0.8, 0.42 * smoothstep(1.01, 1.7, miss), uHome);
  if (a < 0.003) discard;
  // Normal alpha (not additive): beams from neighbouring dishes overlap
  // near the Earth without stacking into a bright bundle.
  gl_FragColor = vec4(vec3(0.6, 0.83, 1.0), min(a, 1.0));
  logFrag();
}`;

// ---- the PFSS worker (run as its own source text in a Blob worker) ------------
let sunxPfssWorker = function sunxPfssWorker() {
  const L = 20, RS = 2.5;
  const idx = (l, m) => l * (l + 1) / 2 + m;
  const NP = idx(L, L) + 1;
  function header(buf) {
    const u8 = new Uint8Array(buf);
    const H = {};
    let off = 0;
    for (;;) {
      if (off + 80 > u8.length) throw new Error("FITS: no END card");
      const card = String.fromCharCode.apply(null, u8.subarray(off, off + 80));
      off += 80;
      const key = card.slice(0, 8).trim();
      if (key === "END") break;
      if (card[8] !== "=") continue;
      let v = card.slice(10);
      const q = v.indexOf("'");
      if (q >= 0 && q < 4) H[key] = v.slice(q + 1, v.indexOf("'", q + 1)).trim();
      else {
        v = v.split("/")[0].trim();
        H[key] = v === "T" ? true : v === "F" ? false : Number(v);
      }
    }
    H._data = Math.ceil(off / 2880) * 2880;
    return H;
  }
  function legendre(x, P) {
    const s = Math.sqrt(Math.max(0, 1 - x * x));
    P[0] = 1 / Math.sqrt(4 * Math.PI);
    for (let m = 1; m <= L; m++) P[idx(m, m)] = -Math.sqrt((2 * m + 1) / (2 * m)) * s * P[idx(m - 1, m - 1)];
    for (let m = 0; m < L; m++) P[idx(m + 1, m)] = Math.sqrt(2 * m + 3) * x * P[idx(m, m)];
    for (let m = 0; m <= L; m++) for (let l = m + 2; l <= L; l++) {
      const a = Math.sqrt((4 * l * l - 1) / (l * l - m * m));
      const b = Math.sqrt(((l - 1) * (l - 1) - m * m) / (4 * (l - 1) * (l - 1) - 1));
      P[idx(l, m)] = a * (x * P[idx(l - 1, m)] - b * P[idx(l - 2, m)]);
    }
  }
  const SQ2 = Math.SQRT2;
  let AC, AS;
  const den = new Float64Array(L + 1);
  for (let l = 1; l <= L; l++) den[l] = l * Math.pow(RS, -l) + (l + 1) * Math.pow(RS, l + 1);
  const P = new Float64Array(NP), cm = new Float64Array(L + 1), sm = new Float64Array(L + 1);
  // B (Cartesian, Carrington frame: x lon 0, y north, z = -lon 90) at p.
  function field(px, py, pz, out) {
    const r = Math.hypot(px, py, pz);
    const x = py / r;
    const st = Math.max(1e-6, Math.sqrt(Math.max(0, 1 - x * x)));
    const ph = Math.atan2(-pz, px);
    legendre(x, P);
    for (let m = 0; m <= L; m++) {
      cm[m] = Math.cos(m * ph);
      sm[m] = Math.sin(m * ph);
    }
    let br = 0, bt = 0, bp = 0;
    for (let l = 1; l <= L; l++) {
      const rl = Math.pow(r, l), Rl = Math.pow(RS, l);
      const g = rl / Rl - Rl * RS / (rl * r);
      const gp = l * rl / (r * Rl) + (l + 1) * Rl * RS / (rl * r * r);
      const fr = gp / den[l], ft = g / (r * den[l]);
      let sr = 0, stt = 0, sp = 0;
      for (let m = 0; m <= l; m++) {
        const k = idx(l, m), w = m ? SQ2 : 1;
        const pl = P[k];
        const plm1 = l > m ? P[idx(l - 1, m)] : 0;
        const dp = (l * x * pl - Math.sqrt((2 * l + 1) * (l * l - m * m) / (2 * l - 1)) * plm1) / st;
        const cs = AC[k] * cm[m] + AS[k] * sm[m];
        sr += w * pl * cs;
        stt += w * dp * cs;
        if (m) sp += w * pl * m * (-AC[k] * sm[m] + AS[k] * cm[m]);
      }
      br += fr * sr;
      bt += ft * stt;
      bp += ft * sp / st;
    }
    const ct = x, cp = Math.cos(ph), sp2 = Math.sin(ph);
    out[0] = br * st * cp + bt * ct * cp - bp * sp2;
    out[1] = br * ct - bt * st;
    out[2] = -br * st * sp2 - bt * ct * sp2 - bp * cp;
    return br;
  }
  const k1 = new Float64Array(3), k2 = new Float64Array(3), k3 = new Float64Array(3), k4 = new Float64Array(3), tmp = new Float64Array(3);
  function unit(p, sgn, out) {
    field(p[0], p[1], p[2], out);
    const n = Math.hypot(out[0], out[1], out[2]) || 1;
    out[0] *= sgn / n; out[1] *= sgn / n; out[2] *= sgn / n;
  }
  // Follows the field one way from p until the surface or the source surface.
  function trace(p0, sgn) {
    const pts = [];
    const p = [p0[0], p0[1], p0[2]];
    let end = "steps";
    for (let i = 0; i < 900; i++) {
      const r = Math.hypot(p[0], p[1], p[2]);
      if (r < 1) { end = "surface"; break; }
      if (r > RS) { end = "source"; break; }
      pts.push(p[0], p[1], p[2]);
      const h = 0.01 + 0.025 * (r - 1);
      unit(p, sgn, k1);
      for (let j = 0; j < 3; j++) tmp[j] = p[j] + k1[j] * h / 2;
      unit(tmp, sgn, k2);
      for (let j = 0; j < 3; j++) tmp[j] = p[j] + k2[j] * h / 2;
      unit(tmp, sgn, k3);
      for (let j = 0; j < 3; j++) tmp[j] = p[j] + k3[j] * h;
      unit(tmp, sgn, k4);
      for (let j = 0; j < 3; j++) p[j] += h / 6 * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j]);
    }
    // The last point clamped onto the boundary it crossed.
    const r = Math.hypot(p[0], p[1], p[2]);
    const c = end === "surface" ? 1 / r : end === "source" ? RS / r : 1;
    pts.push(p[0] * c, p[1] * c, p[2] * c);
    return { pts, end };
  }
  function run(buf) {
    const t0 = Date.now();
    const H = header(buf);
    const nx = H.NAXIS1, ny = H.NAXIS2;
    if (H.BITPIX !== -32) throw new Error("FITS: BITPIX " + H.BITPIX);
    if (!/CRLN/.test(H.CTYPE1) || !/CRLT-CEA/.test(H.CTYPE2)) throw new Error(`FITS: axes ${H.CTYPE1} / ${H.CTYPE2}, not Carrington longitude by sine latitude`);
    const keys = { NAXIS1: nx, NAXIS2: ny, CTYPE1: H.CTYPE1, CTYPE2: H.CTYPE2, CRPIX1: H.CRPIX1, CRVAL1: H.CRVAL1, CDELT1: H.CDELT1, CRPIX2: H.CRPIX2, CRVAL2: H.CRVAL2, CDELT2: H.CDELT2, CAR_ROT: H.CAR_ROT, DATE: H.DATE, BUNIT: H.BUNIT };
    const dv = new DataView(buf, H._data, nx * ny * 4);
    const B = new Float64Array(nx * ny);
    let sum = 0, bad = 0;
    for (let i = 0; i < nx * ny; i++) {
      let v = dv.getFloat32(i * 4, false);
      if (!isFinite(v)) { v = 0; bad++; }
      B[i] = v;
      sum += v;
    }
    // Remove the net monopole (equal-area grid: a plain mean).
    const mono = sum / (nx * ny);
    for (let i = 0; i < nx * ny; i++) B[i] -= mono;
    const lon = (i) => (H.CRVAL1 + (i + 1 - H.CRPIX1) * H.CDELT1) * Math.PI / 180;
    const sl = (j) => H.CRVAL2 + (j + 1 - H.CRPIX2) * H.CDELT2;
    const dOm = Math.abs(H.CDELT1 * Math.PI / 180 * H.CDELT2);
    // Spherical-harmonic fit to degree L (equal-area grid: plain sums).
    AC = new Float64Array(NP);
    AS = new Float64Array(NP);
    const C = new Float64Array(L + 1), S = new Float64Array(L + 1);
    for (let j = 0; j < ny; j++) {
      C.fill(0);
      S.fill(0);
      for (let i = 0; i < nx; i++) {
        const b = B[j * nx + i];
        if (!b) continue;
        const ph = lon(i);
        for (let m = 0; m <= L; m++) {
          C[m] += b * Math.cos(m * ph);
          S[m] += b * Math.sin(m * ph);
        }
      }
      legendre(sl(j), P);
      for (let l = 1; l <= L; l++) for (let m = 0; m <= l; m++) {
        const k = idx(l, m), w = (m ? SQ2 : 1) * P[k] * dOm;
        AC[k] += w * C[m];
        AS[k] += w * S[m];
      }
    }
    // Seeds: ~300 footpoints where the field is strong (weighted by |B|),
    // and a sparse even grid. A fixed random sequence: same map, same lines.
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
    const cum = new Float64Array(nx * ny);
    let acc = 0;
    for (let i = 0; i < nx * ny; i++) cum[i] = acc += Math.abs(B[i]) > 20 ? Math.abs(B[i]) : 0;
    const seeds = [];
    const at = (lonR, s) => {
      const c = Math.sqrt(Math.max(0, 1 - s * s)), r = 1.002;
      return [r * c * Math.cos(lonR), r * s, -r * c * Math.sin(lonR)];
    };
    for (let n = 0; n < 300 && acc > 0; n++) {
      const u = rnd() * acc;
      let lo = 0, hi = cum.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] < u) lo = mid + 1;
        else hi = mid;
      }
      const i = lo % nx, j = (lo / nx) | 0;
      seeds.push(at(lon(i) + (rnd() - 0.5) * H.CDELT1 * Math.PI / 180, Math.max(-0.999, Math.min(0.999, sl(j) + (rnd() - 0.5) * H.CDELT2))));
    }
    const NG = 90, ga = Math.PI * (3 - Math.sqrt(5));
    for (let n = 0; n < NG; n++) {
      const s = 1 - 2 * (n + 0.5) / NG;
      seeds.push(at(n * ga, s));
    }
    // Trace both ways; classify; one LineSegments buffer.
    const pos = [], col = [];
    const st = { closed: 0, open: 0, openPolar: 0, closedPolar: 0, openLowLat: 0, loops: [] };
    const tmpB = new Float64Array(3);
    for (const s of seeds) {
      const a = trace(s, -1), b = trace(s, 1);
      const pts = [];
      for (let i = a.pts.length - 3; i >= 0; i -= 3) pts.push(a.pts[i], a.pts[i + 1], a.pts[i + 2]);
      for (let i = 3; i < b.pts.length; i++) pts.push(b.pts[i]);
      const n = pts.length / 3;
      if (n < 3) continue;
      const rA = Math.hypot(pts[0], pts[1], pts[2]), rB = Math.hypot(pts[pts.length - 3], pts[pts.length - 2], pts[pts.length - 1]);
      const inA = rA < 1.01, inB = rB < 1.01, outA = rA > RS - 0.01, outB = rB > RS - 0.01;
      let kind;
      if (inA && inB) kind = "closed";
      else if ((inA && outB) || (inB && outA)) kind = "open";
      else continue;
      const foot = inA ? 0 : (n - 1) * 3;
      const flat = Math.asin(Math.max(-1, Math.min(1, pts[foot + 1] / Math.hypot(pts[foot], pts[foot + 1], pts[foot + 2])))) * 180 / Math.PI;
      let rgb, k;
      if (kind === "closed") {
        rgb = [1.0, 0.82, 0.5];
        k = 0.5;
        st.closed++;
        if (Math.abs(flat) > 60) st.closedPolar++;
        let top = 0;
        for (let i = 0; i < n; i++) top = Math.max(top, Math.hypot(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]));
        const flon = (Math.atan2(-pts[foot + 2], pts[foot]) * 180 / Math.PI + 360) % 360;
        st.loops.push({ top, lat: flat, lon: flon });
      } else {
        const br = field(pts[foot], pts[foot + 1], pts[foot + 2], tmpB);
        rgb = br > 0 ? [0.35, 1.0, 0.45] : [0.72, 0.42, 1.0];
        k = 0.26;
        st.open++;
        if (Math.abs(flat) > 60) st.openPolar++;
        else st.openLowLat++;
      }
      // Thin the points (about every 0.02 radii) into segment pairs.
      let lx = pts[0], ly = pts[1], lz = pts[2];
      for (let i = 1; i < n; i++) {
        const x = pts[i * 3], y = pts[i * 3 + 1], z = pts[i * 3 + 2];
        if (i < n - 1 && Math.hypot(x - lx, y - ly, z - lz) < 0.02) continue;
        const rr = Math.hypot(x, y, z);
        const f = k * (1 - 0.55 * (rr - 1) / (RS - 1));
        pos.push(lx, ly, lz, x, y, z);
        col.push(rgb[0] * f, rgb[1] * f, rgb[2] * f, rgb[0] * f, rgb[1] * f, rgb[2] * f);
        lx = x; ly = y; lz = z;
      }
    }
    st.loops.sort((a, b) => b.top - a.top);
    st.loops = st.loops.slice(0, 12);
    // The measured field itself as a small grey map: longitude 0 to 360 across,
    // latitude up, mid-grey for none.
    const mag = new Uint8Array(360 * 180);
    for (let y = 0; y < 180; y++) {
      const fj = Math.min(ny - 1, Math.max(0, (Math.sin((y - 89.5) * Math.PI / 180) - H.CRVAL2) / H.CDELT2 + H.CRPIX2 - 1));
      const j0 = Math.min(ny - 2, Math.floor(fj)), tj = fj - j0;
      for (let x = 0; x < 360; x++) {
        const i = ((Math.round((x + 0.5 - H.CRVAL1) / H.CDELT1 + H.CRPIX1 - 1) % nx) + nx) % nx;
        const b = B[j0 * nx + i] * (1 - tj) + B[(j0 + 1) * nx + i] * tj;
        mag[y * 360 + x] = Math.round(127.5 + 127.5 * Math.tanh(b / 60));
      }
    }
    return { mag, pos: new Float32Array(pos), col: new Float32Array(col), stats: st, keys, monopole: mono, bad, ms: Date.now() - t0 };
  }
  self.onmessage = (ev) => {
    try {
      const out = run(ev.data.buf);
      out.time = ev.data.time;
      self.postMessage(out, [out.pos.buffer, out.col.buffer]);
    } catch (err) {
      self.postMessage({ error: String(err && err.message || err) });
    }
  };
};

// ---- SunX --------------------------------------------------------------------
let SunX = {
  frames: null, // data/sun/frames.json
  _next: {},
  _busy: {},
  _loop: null, // { src, list, A, B, ... } the playing time-lapse
  disc: null,
  w: 0, // how much the disc view shows (0: the 3D Sun, 1: the disc)
  pfss: null, // { time, pos, col, stats }
  hek: [],
  donki: null, // { cme, ips, flr, fetched }
  dsn: null, // { contacts, time, fetched, stale }
  dsnConfig: null,
  flares: [],
  shown: new Map(), // label key -> visible (limb hysteresis)
  view: null,
  _t0: performance.now(),

  init(scene) {
    if (this._init) return;
    this._init = true;
    this.scene = scene;
    // Offline: what the last session had.
    kvGet("sunx-donki").then((d) => { if (d && !this.donki) this.donki = Object.assign(d, { cached: true }); });
    kvGet("sunx-dsn").then((d) => { if (d && !this.dsn) this.dsn = Object.assign(d, { stale: true }); });
    kvGet("sunx-dsnconfig").then((d) => { if (d && !this.dsnConfig) this.dsnConfig = d; });
    kvGet("sunx-pfss").then((d) => { if (d && !this.pfss) this._takePfss(d, true); });
    this._readFrames();
    this._readHek();
  },
  // ---- data ----------------------------------------------------------------
  async _json(url) {
    const r = await fetch(url + (url.includes("?") ? "&" : "?") + "t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.json();
  },
  async _readFrames() {
    try {
      this.frames = await this._json("data/sun/frames.json");
    } catch (err) {
      note(err);
    }
  },
  async _readHek() {
    try {
      const j = await this._json("data/sun/hek.json");
      this.hek = j.flares || [];
      this.hekAt = sunxParse(j.generated);
    } catch (err) {
      note(err);
    }
  },
  // DONKI (CCMC, no key): CMEs and Earth arrivals every 3 hours, flare reports too.
  async _loadDonki() {
    if (this._busy.donki) return;
    this._busy.donki = true;
    const days = Number(new URLSearchParams(location.search).get("donkiDays")) || 7;
    const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
    const now = Date.now();
    const base = "https://ccmc.gsfc.nasa.gov/DONKI/WS/get/";
    const q = `startDate=${ymd(now - days * 864e5)}&endDate=${ymd(now + 864e5)}`;
    try {
      // One request at a time to the same host.
      const get = async (p) => {
        const r = await fetch(base + p, { cache: "no-store" });
        if (!r.ok) throw new Error(`DONKI ${p.split("?")[0]}: HTTP ${r.status}`);
        const t = await r.text();
        return t.trim() ? JSON.parse(t) : [];
      };
      const cme = await get(`CME?${q}`);
      const ips = await get(`IPS?startDate=${ymd(now - Math.max(days, 18) * 864e5)}&endDate=${ymd(now + 864e5)}&location=Earth`);
      const flr = await get(`FLR?${q}`);
      this.donki = { cme, ips, flr, fetched: now };
      kvSet("sunx-donki", this.donki);
      this._donkiFails = 0;
      sources.sun_donki = { label: "NASA CCMC DONKI", detail: `${cme.length} CMEs, ${flr.length} flare reports, last ${days} days`, time: new Date(now), license: "NASA Community Coordinated Modeling Center, DONKI (experimental research information; NOAA SWPC issues official forecasts)" };
    } catch (err) {
      this._donkiFails = (this._donkiFails || 0) + 1;
      this._next.donki = now + Math.min(3 * 36e5, 5 * 60e3 * 2 ** (this._donkiFails - 1));
      note(err);
    } finally {
      this._busy.donki = false;
    }
  },
  // DSN Now: who is talking to which dish, every 60 s; the sites daily.
  async _loadDsn() {
    if (this._busy.dsn) return;
    this._busy.dsn = true;
    const now = Date.now();
    try {
      if (!this.dsnConfig || now - (this.dsnConfig.fetched || 0) > 864e5) {
        const r = await fetch("https://eyes.nasa.gov/dsn/config.xml", { cache: "no-store" });
        if (!r.ok) throw new Error("DSN config: HTTP " + r.status);
        const x = new DOMParser().parseFromString(await r.text(), "text/xml");
        const sites = {}, craft = {};
        for (const s of x.querySelectorAll("site")) sites[s.getAttribute("name")] = { name: s.getAttribute("friendlyName"), lat: +s.getAttribute("latitude"), lon: +s.getAttribute("longitude") };
        for (const s of x.querySelectorAll("spacecraftMap spacecraft")) craft[s.getAttribute("name")] = s.getAttribute("friendlyName");
        this.dsnConfig = { sites, craft, fetched: now };
        kvSet("sunx-dsnconfig", this.dsnConfig);
      }
      const r = await fetch("https://eyes.nasa.gov/dsn/data/dsn.xml?r=" + Math.floor(now / 5e3), { cache: "no-store" });
      if (!r.ok) throw new Error("DSN Now: HTTP " + r.status);
      const x = new DOMParser().parseFromString(await r.text(), "text/xml");
      const contacts = [];
      let station = null;
      for (const el of x.documentElement.children) {
        if (el.tagName === "station") station = { key: el.getAttribute("name"), name: el.getAttribute("friendlyName") };
        if (el.tagName !== "dish" || !station) continue;
        const by = {};
        for (const sg of el.children) {
          if (sg.tagName !== "upSignal" && sg.tagName !== "downSignal") continue;
          if (sg.getAttribute("active") !== "true") continue;
          const id = parseInt(sg.getAttribute("spacecraftID"), 10);
          const sc = (sg.getAttribute("spacecraft") || "").toLowerCase();
          if (!Number.isFinite(id) || !sc || sc === "dsn") continue;
          const c = by[sc] || (by[sc] = { id, sc, dish: el.getAttribute("name"), station: station.key, stationName: station.name, up: false, down: false, rate: 0, band: "" });
          if (sg.tagName === "upSignal") c.up = true;
          else {
            c.down = true;
            c.rate = Math.max(c.rate, Number(sg.getAttribute("dataRate")) || 0);
            c.band = sg.getAttribute("band") || c.band;
          }
        }
        contacts.push(...Object.values(by));
      }
      const ts = Number(x.querySelector("timestamp") && x.querySelector("timestamp").textContent) || now;
      if (state.showDsn === false) return; // switched off meanwhile
      this.dsn = { contacts, time: ts, fetched: now, stale: false };
      kvSet("sunx-dsn", this.dsn);
      this._dsnFails = 0;
      sources.sun_dsn = { label: "NASA/JPL DSN Now", detail: `${contacts.length} active contacts`, time: new Date(ts), license: "NASA/JPL, DSN Now" };
    } catch (err) {
      this._dsnFails = (this._dsnFails || 0) + 1;
      this._next.dsn = now + Math.min(15 * 60e3, 60e3 * 2 ** this._dsnFails);
      if (this.dsn) this.dsn.stale = true;
      note(err);
    } finally {
      this._busy.dsn = false;
    }
  },
  // The newest GONG map through the PFSS worker, at most hourly, only while
  // the magnetic view is on.
  async _runPfss() {
    if (this._busy.pfss) return;
    this._busy.pfss = true;
    try {
      const meta = await this._json("data/sun/gong.json");
      const t = sunxParse(meta.time);
      if (this.pfss && this.pfss.time >= t && this.pfss.magTex) return;
      const r = await fetch(meta.file + "?t=" + encodeURIComponent(meta.time));
      if (!r.ok) throw new Error("GONG map: HTTP " + r.status);
      const buf = await r.arrayBuffer();
      if (!this._worker) this._worker = new Worker(URL.createObjectURL(new Blob(["(" + sunxPfssWorker.toString() + ")()"], { type: "text/javascript" })));
      const out = await new Promise((resolve) => {
        this._worker.onmessage = (ev) => resolve(ev.data);
        this._worker.postMessage({ buf, time: t }, [buf]);
      });
      if (out.error) throw new Error("PFSS: " + out.error);
      console.info("PFSS: GONG keys used", out.keys, "monopole removed", out.monopole.toFixed(3), "G; bad pixels", out.bad, ";", out.ms, "ms;", out.stats.closed, "closed,", out.stats.open, "open lines");
      out.url = meta.url;
      this._takePfss(out, false);
      kvSet("sunx-pfss", { time: out.time, pos: out.pos, col: out.col, mag: out.mag, stats: out.stats, url: out.url });
    } catch (err) {
      note(err);
    } finally {
      this._busy.pfss = false;
    }
  },
  _takePfss(d, cached) {
    if (this.pfss && this.pfss.magTex) this.pfss.magTex.dispose();
    let magTex = null;
    if (d.mag) {
      const px = new Uint8Array(360 * 180 * 4).fill(255);
      for (let i = 0; i < d.mag.length; i++) px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = d.mag[i];
      magTex = new DataTexture(px, 360, 180, RGBAFormat, UnsignedByteType);
      magTex.colorSpace = NoColorSpace;
      magTex.wrapS = RepeatWrapping;
      magTex.minFilter = magTex.magFilter = LinearFilter;
      magTex.needsUpdate = true;
    }
    this.pfss = { time: d.time, stats: d.stats, url: d.url, cached, magTex };
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(d.pos, 3));
    g.setAttribute("color", new Float32BufferAttribute(d.col, 3));
    if (!this.lines) {
      this.lineMat = new ShaderMaterial({
        uniforms: { uNear: { value: new Vector2(0.03, 0.3) }, uA: { value: 1 }, logDepthBufFC: { value: 1 } },
        vertexShader: SUNX_LINE_VERT, fragmentShader: SUNX_LINE_FRAG, transparent: true, depthWrite: false, blending: AdditiveBlending
      });
      materials.push(this.lineMat);
      this.lines = new LineSegments(g, this.lineMat);
      this.lines.frustumCulled = false;
      this.lines.matrixAutoUpdate = false;
      this.lines.visible = false;
      this.lines.renderOrder = 2;
      this.scene.add(this.lines);
    } else {
      this.lines.geometry.dispose();
      this.lines.geometry = g;
    }
    sources.sun_gong = { label: "NSO/GONG magnetic map", detail: `PFSS model from the ${sunxDate(d.time)} hourly map`, time: new Date(d.time), license: "NSO/GONG, NSO Integrated Synoptic Program (NSF)" };
  },
  // ---- the time-lapse --------------------------------------------------------
  // Frames for one filter: the 6-hour loop, or the SDO fallback still.
  _framesFor(src) {
    const live = this._suviFrames(src);
    if (live) return { list: live, still: false };
    const F = this.frames && this.frames.filters && this.frames.filters[src];
    if (!F) return null;
    if (F.frames && F.frames.length) return { list: F.frames, still: false };
    if (F.fallback) return { list: [F.fallback], still: true };
    return null;
  },
  // The ultraviolet views straight from NOAA's GOES-19 pictures (SUVI, a few
  // minutes old, readable by any web page): one every 10 minutes over the last
  // 6 hours, fetched one by one while such a view is on, newest first. Each is
  // resized to the same framing as the SDO frames and kept small, in memory.
  _suviFrames(src) {
    const wl = { 13: "304", 10: "171", 9: "131" }[src];
    if (!wl) return null;
    const all = this.suvi || (this.suvi = {});
    const S = all[wl] || (all[wl] = { list: [], next: 0, busy: false });
    const now = Date.now();
    S.used = now;
    // One set is kept at a time (two for a moment, on split screens).
    for (const k of Object.keys(all)) {
      if (now - all[k].used > 6e4 && !all[k].busy) {
        for (const f of all[k].list) URL.revokeObjectURL(f.file);
        delete all[k];
      }
    }
    if (!S.busy && S.next < now) this._loadSuvi(wl, S);
    // Played once a good stretch is in, so the loop does not jump about.
    if (S.list.length >= 8 && now - S.list[S.list.length - 1].ms < 6 * 36e5) return S.ready ? S.play : null;
    return null;
  },
  async _loadSuvi(wl, S) {
    S.busy = true;
    try {
      const r = await fetch(`${SWPC}/products/animations/suvi-primary-${wl}.json`, { cache: "no-store" });
      if (!r.ok) throw new Error("SUVI list: HTTP " + r.status);
      const got = (await r.json()).map((x) => {
        const m = /_s(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)/.exec(x.url);
        return m ? { url: x.url, ms: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) } : null;
      }).filter(Boolean);
      if (!got.length) throw new Error("SUVI list: empty");
      const end = got[got.length - 1].ms, pick = new Map();
      // The newest in each 10 minutes.
      for (const x of got) if (end - x.ms <= 6 * 36e5) pick.set(Math.floor(x.ms / 6e5), x);
      const slots = [...pick.entries()].sort((a, b) => b[0] - a[0]);
      for (const [slot, x] of slots) {
        if (S.list.some((f) => f.slot === slot)) continue;
        if (Date.now() - S.used > 5e3 || isWallpaperPaused()) break; // no longer looked at
        const p = await fetch(SWPC + x.url);
        if (!p.ok) continue;
        const bmp = await createImageBitmap(await p.blob());
        const c = document.createElement("canvas");
        c.width = c.height = 1024;
        const g = c.getContext("2d");
        g.fillStyle = "#000";
        g.fillRect(0, 0, 1024, 1024);
        // SUVI: 2.5 arcsec a pixel, Sun centred; the SDO frames' Sun: its size
        // from 1 AU at 2.9 arcsec a pixel.
        const w = bmp.width * 2.5 / 2.9 * (this.sun && this.sun.distAU || 1) * (bmp.width === 1280 ? 1 : 1280 / bmp.width);
        g.imageSmoothingQuality = "high";
        g.drawImage(bmp, 512 - w / 2, 512 - w / 2, w, w);
        bmp.close();
        const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.9));
        if (!blob) continue;
        S.list.push({ slot, ms: x.ms, t: new Date(x.ms).toISOString(), file: URL.createObjectURL(blob), suvi: true });
        S.list.sort((a, b) => a.ms - b.ms);
      }
      const old = S.list.filter((f) => end - f.ms > 6.3 * 36e5);
      S.list = S.list.filter((f) => !old.includes(f));
      S.play = S.list.slice();
      S.ready = true;
      setTimeout(() => old.forEach((f) => URL.revokeObjectURL(f.file)), 1e4);
      S.next = Date.now() + (S.list.length < slots.length ? 5e3 : 5 * 60e3);
      sources.sun_suvi_loop = { label: `GOES-19 SUVI ${wl} Å`, detail: "Last 6 hours, one picture every 10 minutes", time: new Date(end), license: "Public domain (NOAA SWPC)" };
    } catch (err) {
      S.next = Date.now() + 2 * 60e3;
      note(err);
    } finally {
      S.busy = false;
    }
  },
  // Decoded off the main thread (createImageBitmap); kept as a GPU texture
  // only while it is the current or the next crossfade frame.
  async _decode(file) {
    const r = await fetch(file);
    if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
    return createImageBitmap(await r.blob());
  },
  _tex(bmp) {
    const t = new Texture(bmp);
    t.colorSpace = NoColorSpace;
    t.flipY = false;
    t.minFilter = LinearFilter;
    t.magFilter = LinearFilter;
    t.generateMipmaps = false;
    t.wrapS = t.wrapT = ClampToEdgeWrapping;
    t.needsUpdate = true;
    t._bmp = bmp;
    return t;
  },
  _drop(t) {
    if (!t) return;
    t.dispose();
    if (t._bmp && t._bmp.close) t._bmp.close();
  },
  _stopLoop() {
    const L = this._loop;
    if (!L) return;
    this._drop(L.A);
    this._drop(L.B);
    if (L.pend && L.pend.bmp && L.pend.bmp.close) L.pend.bmp.close();
    for (const e of L.q ? L.q.values() : []) {
      e.gone = true;
      if (e.bmp && e.bmp.close) e.bmp.close();
    }
    if (L.look) L.look.tex.dispose();
    this._loop = null;
  },
  // The film's palette and quiet brightness (as sun.js _lut), so the far
  // side's map can be drawn in the same colours.
  _look(bmp) {
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 512;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(bmp, 0, 0, 512, 512);
      return this.sun._lut(g, 512, 512, new Vector3(0.5, 0.5, this._discF() / 2));
    } catch (err) {
      note(err);
      return null;
    }
  },
  // Advances the loop: 6 frames a second with a crossfade, a 1 s hold on the newest.
  _play(src) {
    const set = this._framesFor(src);
    if (!set) {
      this._stopLoop();
      return null;
    }
    let L = this._loop;
    const sig = set.list.map((f) => f.file).join("|");
    if (!L || L.src !== src) {
      this._stopLoop();
      L = this._loop = { src, list: set.list, still: set.still, i: -1, A: null, B: null, t: 0, sig, pend: null, last: performance.now() };
    } else if (L.sig !== sig) {
      // New frames from the fetcher: keep playing, from the same time.
      const tA = L.list[Math.max(0, L.i)] && L.list[Math.max(0, L.i)].t;
      L.list = set.list;
      L.still = set.still;
      L.sig = sig;
      L.i = Math.max(-1, L.list.findIndex((f) => f.t === tA));
      if (L.i < 0) {
        this._drop(L.A);
        this._drop(L.B);
        L.A = L.B = null;
      }
    }
    const n = L.list.length;
    const now = performance.now();
    const dt = Math.min(0.2, (now - L.last) / 1e3);
    L.last = now;
    // First show: the newest frame at once, then start the loop from the oldest.
    if (!L.A) {
      if (!L.pend) {
        const k = n - 1;
        L.pend = { k, p: this._decode(L.list[k].file).then((b) => { L.pend.bmp = b; }).catch((e) => { note(e); L.pend.err = true; }) };
      } else if (L.pend.bmp && this._loop === L) {
        L.look = this._look(L.pend.bmp);
        L.A = this._tex(L.pend.bmp);
        L.i = L.pend.k;
        L.pend = null;
        L.t = 0;
        L.hold = 1;
      } else if (L.pend.err) L.pend = null;
      return L.A ? { A: L.A, B: null, mix: 0, f: L.list[L.i] } : null;
    }
    if (n < 2 || L.still) return { A: L.A, B: null, mix: 0, f: L.list[L.i] };
    // Playing: 6 frames a second, fading all the time, at a smooth draw rate
    // (never above the user's FPS limit).
    requestRate(state.performanceMode ? 15 : 60, "sun-timelapse", 400);
    // The next frames are decoded ahead, so a fade never waits for one.
    const ahead = [];
    for (let k = 1; k <= Math.min(3, n - 1); k++) ahead.push(L.list[(L.i + k) % n].file);
    const Q = L.q || (L.q = new Map());
    for (const [file, e] of Q) if (!ahead.includes(file) && !(L.B && L.Bfile === file)) {
      Q.delete(file);
      e.gone = true;
      if (e.bmp && e.bmp.close) e.bmp.close();
    }
    for (const file of ahead) {
      if (Q.has(file) || L.B && L.Bfile === file) continue;
      const e = { bmp: null, err: 0, gone: false };
      Q.set(file, e);
      this._decode(file).then((bmp) => {
        if (e.gone) bmp.close();
        else e.bmp = bmp;
      }).catch((err) => {
        note(err);
        e.err = now;
      });
    }
    // Holding on the newest frame for 1 s, then back to the oldest.
    if (L.i === n - 1) {
      L.hold = (L.hold || 0) - dt;
      if (L.hold > 0) return { A: L.A, B: null, mix: 0, f: L.list[L.i] };
    }
    const takeB = () => {
      const file = L.list[(L.i + 1) % n].file, e = Q.get(file);
      if (e && e.err && now - e.err > 2e3) Q.delete(file); // tried again
      if (!e || !e.bmp) return false;
      L.B = this._tex(e.bmp);
      L.Bfile = file;
      Q.delete(file);
      return true;
    };
    // The list changed under the fade: the next frame is another one now.
    if (L.B && L.Bfile !== L.list[(L.i + 1) % n].file) {
      this._drop(L.B);
      L.B = null;
      L.t = 0;
    }
    if (!L.B && !takeB()) return { A: L.A, B: null, mix: 0, f: L.list[L.i] };
    const next = () => {
      this._drop(L.A);
      L.A = L.B;
      L.B = null;
      L.i = (L.i + 1) % n;
    };
    // From the newest straight back to the oldest: a cut, not a crossfade.
    if (L.i === n - 1) {
      next();
      L.t = 0;
      if (!takeB()) return { A: L.A, B: null, mix: 0, f: L.list[L.i] };
    }
    L.t += dt * 6;
    if (L.t >= 1) {
      next();
      // (What is left of the step goes on into the next fade: no pause.)
      L.t = Math.min(0.99, L.t - 1);
      if (L.i === n - 1) {
        L.hold = 1;
        L.t = 0;
      }
      if (!L.t || !takeB()) {
        L.t = 0;
        return { A: L.A, B: null, mix: 0, f: L.list[L.i] };
      }
    }
    return { A: L.A, B: L.B, mix: L.t, f: L.list[L.i] };
  },
  // ---- per-frame work ----------------------------------------------------------
  // Called from SunBody.update, after its own work (camera of this pane).
  sunUpdate(sun, sky, settings, camera, rig) {
    this.init(sun.group.parent);
    this.sun = sun;
    this.sky = sky;
    const now = Date.now();
    // The same rule as the 3D Sun (sunViewFor in app.js): the normal Sun
    // unless the camera is at the Sun in the user's hands.
    const v = sunViewFor(settings, rig, camera, sun.pos);
    this.view = v;
    const atSun = sun.group.visible;
    const discView = !!(atSun && v.hv);
    const magView = !!(atSun && v.mag);
    if (discView) this._discAt = now;
    // Frames: re-read the fetcher's index every minute while a disc view is on.
    if (discView && (this._next.frames || 0) < now) {
      this._next.frames = now + 60e3;
      this._readFrames();
    }
    if (atSun && (this._next.hek || 0) < now) {
      this._next.hek = now + 5 * 60e3;
      this._readHek();
    }
    if (atSun && (this._next.donki || 0) < now) {
      this._next.donki = now + 3 * 36e5;
      this._loadDonki();
    }
    if (magView && (this._next.pfss || 0) < now) {
      this._next.pfss = now + 36e5;
      this._runPfss();
    }
    const cam = camera.position;
    const toCam = cam.clone().sub(sun.pos);
    const d = toCam.length();
    const V = toCam.clone().divideScalar(d);
    const cosA = V.dot(sun.E);
    // Stopped only once no screen has wanted the disc for a few seconds: with
    // the split view, a screen elsewhere used to stop it every frame, so the
    // screen at the Sun never got its first frame loaded.
    if (!discView && now - (this._discAt || 0) > 3e3) this._stopLoop();
    let frame = discView ? this._play(String(v.hv)) : null;
    this.frame = frame;
    // How much of the film's side of the Sun is in view (its caption, the
    // flares drawn lighter over it): all of it until it is edge-on.
    const ramp = (a, b) => smooth01((cosA - Math.cos(b * SUNX_D)) / (Math.cos(a * SUNX_D) - Math.cos(b * SUNX_D)));
    this.w = frame ? ramp(70, 100) : 0;
    // The film lies on the globe, so it turns with the Sun. Seen from the
    // Earth's side it reaches the limb; turned away, where it was filmed
    // edge-on, it gives way ever more widely to the 360-degree map.
    const u = sun.uniforms;
    const now2 = performance.now();
    this._in = frame ? Math.min(1, (this._in || 0) + Math.min(0.1, (now2 - (this._inAt || now2)) / 1e3) / 0.8) : discView ? 0 : this._in;
    this._inAt = now2;
    const film = !!(discView && frame), face = ramp(4, 40);
    u.uVOn.value = film ? smooth01(this._in) : 0;
    u.uVKind.value = film ? v.hv === 18 ? 1 : v.hv === 19 ? 2 : 0 : 0;
    u.uVA.value = film ? frame.A : null;
    u.uVB.value = film ? frame.B || frame.A : null;
    u.uVMix.value = film && frame.B ? frame.mix : 0;
    u.uVF.value = this._discF();
    u.uVEdge.value.set(0.34 * (1 - face), 0.03 + 0.72 * (1 - face));
    // The map behind it in the film's own colours.
    const look = film && this._loop && this._loop.look;
    if (look && u.uVKind.value === 0) {
      u.uLut.value = look.tex;
      u.uHasLut.value = 1;
      u.uLutMed.value = look.med;
    }
    const mt = magView && this.pfss && this.pfss.magTex;
    u.uMag.value = mt || null;
    u.uHasMag.value = mt ? 1 : 0;
    if (mt) {
      u.uMagL0.value = sunCarringtonL0(sky.date.getTime()) * SUNX_D;
      u.uMagQ.value = look ? look.med : 0.5;
    }
    // Its corona, as the Earth sees it, eases into the 3D Sun's glow as the
    // camera turns. HMI's photos (visible light, magnetogram) have none.
    const ownCorona = !!(film && v.hv !== 18 && v.hv !== 19);
    const want = ownCorona ? face * u.uVOn.value : 0;
    this._corona(sun, V, d, frame, want);
    u.uShow.value = 1 - want;
    sun.mesh.visible = true;
    sun.halo.visible = want < 0.999;
    // Field lines, turned with the Sun: Carrington -> Stonyhurst is a turn
    // by -L0 about the pole.
    if (this.lines) {
      this.lines.visible = magView && !!this.pfss;
      if (this.lines.visible) {
        const L0 = sunCarringtonL0(sky.date.getTime());
        const m = new Matrix4().setFromMatrix3(sun.rot).multiply(new Matrix4().makeRotationY(-L0 * SUNX_D));
        m.scale(new Vector3(SUN_R, SUN_R, SUN_R));
        m.setPosition(sun.pos);
        this.lines.matrix.copy(m);
        this.lines.matrixWorldNeedsUpdate = true;
        this.lineMat.uniforms.uNear.value.set(SUN_R * 0.02, SUN_R * 0.3);
      }
    }
    this._flares(sun, sky, camera, V, atSun);
  },
  // The Sun's radius in the film, as a part of half its width.
  _discF() {
    const F = this.frames || {};
    return (F.rArcsec || SUNX_R1AU) / (F.scale || 2.9) / ((F.size || 1024) / 2);
  },
  _corona(sun, V, d, frame, w) {
    if (!this.corona) {
      const uniforms = { uA: { value: null }, uB: { value: null }, uMix: { value: 0 }, uHasB: { value: 0 }, uW: { value: 0 }, uF: { value: 1 }, logDepthBufFC: { value: 1 } };
      // Additive, behind planets in front of the Sun.
      this.coronaMat = new ShaderMaterial({ uniforms, vertexShader: SUNX_DISC_VERT, fragmentShader: SUNX_DISC_FRAG, transparent: true, depthWrite: false, blending: AdditiveBlending });
      materials.push(this.coronaMat);
      this.corona = new Mesh(new PlaneGeometry(2, 2), this.coronaMat);
      this.corona.frustumCulled = false;
      this.corona.matrixAutoUpdate = false;
      this.corona.renderOrder = 1;
      sun.group.parent.add(this.corona);
    }
    this.corona.visible = !!(frame && frame.A && w > 0.001);
    if (!this.corona.visible) return;
    const u = this.coronaMat.uniforms;
    u.uA.value = frame.A;
    u.uB.value = frame.B || frame.A;
    u.uHasB.value = frame.B ? 1 : 0;
    u.uMix.value = frame.mix;
    u.uW.value = w;
    const f = u.uF.value = this._discF();
    // On the plane through the Sun's near point, facing the camera: there the
    // Sun's outline (its tangent cone from the camera) has radius
    // d' R / sqrt(d^2 - R^2). Image up = solar north as projected, west right.
    const R = SUN_R;
    const S = (d - R * 1.002) * R / Math.sqrt(Math.max(1, d * d - R * R)) / f;
    let Np = sun.pole.clone().addScaledVector(V, -sun.pole.dot(V));
    if (Np.lengthSq() < 1e-8) Np = sun.uniforms.uN.value.clone().addScaledVector(V, -sun.uniforms.uN.value.dot(V));
    Np.normalize();
    const Rp = new Vector3().crossVectors(Np, V).normalize();
    const c = sun.pos.clone().addScaledVector(V, R * 1.002);
    this.corona.matrix.set(
      Rp.x * S, Np.x * S, V.x * S, c.x,
      Rp.y * S, Np.y * S, V.y * S, c.y,
      Rp.z * S, Np.z * S, V.z * S, c.z,
      0, 0, 0, 1
    );
    this.corona.matrixWorldNeedsUpdate = true;
  },
  // ---- flares ------------------------------------------------------------------
  // GOES flares (the existing tracking), placed by HEK (SSW Latest Events
  // preferred over Flare Detective) and later DONKI FLR (replaces HEK).
  _flareList(skyMs) {
    const x = this.sun && this.sun.xray;
    const goes = (x && x.flares7 || []).map((f) => ({
      begin: sunxParse(f.begin_time), peak: sunxParse(f.max_time), end: sunxParse(f.end_time), cls: f.max_class || "", src: "GOES"
    })).filter((f) => isFinite(f.peak));
    if (x && x.active) {
      const a = x.active;
      const pk = sunxParse(a.max_time);
      if (!goes.some((f) => Math.abs(f.peak - pk) < 6e5)) goes.push({ begin: sunxParse(a.begin_time), peak: isFinite(pk) ? pk : NaN, end: NaN, cls: a.max_class || a.current_class || "", src: "GOES", active: true });
    }
    const near = (a, b) => isFinite(a) && isFinite(b) && Math.abs(a - b) <= 10 * 60e3;
    const hek = this.hek.map((h) => ({ ...h, peakT: sunxParse(h.peak), startT: sunxParse(h.start), endT: sunxParse(h.end) }));
    const flr = (this.donki && this.donki.flr || []).map((f) => ({ peakT: sunxParse(f.peakTime), beginT: sunxParse(f.beginTime), endT: sunxParse(f.endTime), cls: f.classType, loc: sunxParseLoc(f.sourceLocation), raw: f.sourceLocation }));
    // Flares older than the GOES list (a replay): from the HEK SSW entries,
    // which carry the GOES times and class.
    for (const h of hek) {
      if (h.frm !== "SSW Latest Events" || !isFinite(h.peakT)) continue;
      if (goes.some((g) => near(g.peak, h.peakT) || (g.active && near(g.begin, h.startT)))) continue;
      goes.push({ begin: h.startT, peak: h.peakT, end: h.endT, cls: h.cls, src: "HEK (GOES times)" });
    }
    const out = [];
    for (const g of goes) {
      const key = g.active ? g.begin : g.peak;
      const pick = (frm) => hek.find((h) => h.frm === frm && (near(h.peakT, g.peak) || near(h.startT, g.begin)));
      const h = pick("SSW Latest Events") || pick("Flare Detective - Trigger Module");
      const dk = flr.find((f) => f.loc && near(f.peakT, g.peak));
      let loc = null, locSrc = "";
      if (dk) {
        loc = dk.loc;
        locSrc = `DONKI ${dk.raw}`;
      } else if (h) {
        loc = { lat: h.y, lon: h.x };
        locSrc = `HEK ${h.frm}`;
      }
      // Stonyhurst at the flare's time -> Carrington (rigid rotation).
      const t = isFinite(g.peak) ? g.peak : g.begin;
      const carr = loc ? { lat: loc.lat, lon: loc.lon + sunCarringtonL0(t) } : null;
      out.push({ id: "fl" + key, begin: g.begin, peak: g.peak, end: g.end, cls: g.cls, flux: sunxClassFlux(g.cls), active: !!g.active, loc, locSrc, carr, timeSrc: g.src });
    }
    out.sort((a, b) => b.flux - a.flux);
    this.flares = out;
    return out;
  },
  // 0-1: the flare's brightness at time t, from the GOES 1-minute flux when
  // it covers the flare, else from its begin / peak / end times.
  _flareLevel(f, t) {
    const begin = f.begin, peak = isFinite(f.peak) ? f.peak : NaN;
    if (!isFinite(begin) || t < begin) return 0;
    const end = isFinite(f.end) ? f.end : f.active ? Infinity : peak + 30 * 60e3;
    if (t > end) return 0;
    const s = this.sun && this.sun.xray && this.sun.xray.series;
    if (s && s.length > 2 && s[0][0] <= begin && s[s.length - 1][0] >= Math.min(t, end) - 120e3) {
      const at = (ms) => {
        let lo = 0, hi = s.length - 1;
        while (lo < hi - 1) {
          const m = (lo + hi) >> 1;
          if (s[m][0] <= ms) lo = m;
          else hi = m;
        }
        const a = s[lo], b = s[hi];
        return b[0] > a[0] ? a[1] + (b[1] - a[1]) * clamp2((ms - a[0]) / (b[0] - a[0]), 0, 1) : a[1];
      };
      const f0 = at(begin);
      const fp = isFinite(peak) && peak <= s[s.length - 1][0] ? at(peak) : Math.max(f0 * 1.0001, ...s.filter((q) => q[0] >= begin && q[0] <= t).map((q) => q[1]));
      f.curve = "GOES";
      return clamp2((at(Math.min(t, s[s.length - 1][0])) - f0) / Math.max(1e-12, fp - f0), 0, 1);
    }
    f.curve = "times";
    if (!isFinite(peak)) return 0.5;
    if (t <= peak) return smooth01((t - begin) / Math.max(1, peak - begin));
    return Math.pow(clamp2((end - t) / Math.max(1, end - peak), 0, 1), 1.6);
  },
  _flares(sun, sky, camera, V, atSun) {
    const u = sun.uniforms;
    const t = sky.date.getTime();
    const list = atSun && state.showFlares !== false ? this._flareList(t) : [];
    if (!this.glows) {
      this.glowMat = [];
      this.glows = [];
      for (let i = 0; i < 3; i++) {
        const m = new ShaderMaterial({
          uniforms: { uI: { value: 0 }, uRing: { value: 0 }, uRingA: { value: 0 }, uCol: { value: new Vector3(1, 0.9, 0.7) }, logDepthBufFC: { value: 1 } },
          vertexShader: SUNX_DISC_VERT, fragmentShader: SUNX_GLOW_FRAG, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending
        });
        materials.push(m);
        const g = new Mesh(new PlaneGeometry(2, 2), m);
        g.frustumCulled = false;
        g.renderOrder = 4;
        g.visible = false;
        sun.group.add(g);
        this.glowMat.push(m);
        this.glows.push(g);
      }
    }
    const L0now = sunCarringtonL0(t);
    // Over the disc views: lighter, and lightest in 131 and 171 where the real
    // flare already shows in the loop.
    const discDim = this.w > 0.5 ? (this.view && (this.view.hv === 9 || this.view.hv === 10) ? 0.3 : 0.65) : 1;
    let k = 0;
    this.drawn = [];
    for (const f of list) {
      if (k >= 3 || !f.carr) continue;
      const I = this._flareLevel(f, t);
      f.level = I;
      if (I <= 0.005) continue;
      const dir = sun.worldDir(f.carr.lat, f.carr.lon - L0now);
      const vis = this._limb("glow:" + f.id, dir.dot(V));
      if (!vis) continue;
      const step = clamp2(Math.log10(Math.max(f.flux, 1e-8)) + 7, 0.3, 4.2); // C1 = 1, M1 = 2, X1 = 3
      // Surface patch (sun shader), up to three.
      const patch = 0.018 + 0.012 * step;
      u.uFl.value[k].set(dir.x, dir.y, dir.z, I * (0.3 + 0.12 * step));
      // One slow ring at the peak: out over 12 minutes, fading.
      const since = isFinite(f.peak) ? (t - f.peak) / 72e4 : -1;
      const ringR = since >= 0 && since <= 1 ? 0.15 + 0.8 * since : 0;
      const ringA = since >= 0 && since <= 1 ? 0.5 * (1 - since) : 0;
      u.uFlS.value[k].set(patch, 0, 0, 0);
      const g = this.glows[k], m = this.glowMat[k];
      const size = SUN_R * (0.07 + 0.045 * step);
      g.position.copy(dir).multiplyScalar(SUN_R * 1.004);
      g.quaternion.copy(camera.quaternion);
      g.scale.setScalar(size);
      g.visible = true;
      m.uniforms.uI.value = I * discDim * (0.2 + 0.07 * step);
      m.uniforms.uRing.value = ringR;
      m.uniforms.uRingA.value = 0.4 * ringA * discDim;
      this.drawn.push(f);
      k++;
    }
    for (let i = k; i < 3; i++) {
      u.uFl.value[i].set(1, 0, 0, 0);
      this.glows[i].visible = false;
    }
  },
  // Limb hysteresis: shown above +0.05, hidden below -0.05 (dot of the point's
  // direction from the Sun's centre with the camera's).
  _limb(key, dot, show = 0.05, hide = -0.05) {
    const was = this.shown.get(key);
    const v = was ? dot > hide : dot > show;
    this.shown.set(key, v);
    return v;
  },
  // Which side of its spot a label stands on: away from the middle of the disc
  // (with some reluctance to change sides).
  _side(key, d, camera) {
    const e = camera.matrixWorld.elements, x = d.x * e[0] + d.y * e[1] + d.z * e[2];
    const S = this._sides || (this._sides = {});
    if (!S[key] || x * S[key] < -0.06) S[key] = x < 0 ? -1 : 1;
    return S[key];
  },
  // ---- labels (called from Sky._labels, through the tiered label system) -------
  labels(sunB, camera, tiered) {
    const cam = camera.position;
    const view = cam.clone().sub(sunB.pos);
    const dist = view.length();
    const angR = Math.asin(Math.min(1, SUN_R / dist)) * 180 / Math.PI;
    if (angR < 3) return;
    const V = view.clone().divideScalar(dist);
    // NOAA's active regions (as before), now steady.
    for (const a of sunB.regionsNow()) {
      const d = sunB.worldDir(a.lat, a.lon);
      if (!this._limb("ar:" + a.r.region, d.dot(V), 0.2, 0.1)) continue;
      const r = a.r;
      const probs = [r.c_flare_probability, r.m_flare_probability, r.x_flare_probability];
      const sub = [r.spot_class, probs.some((p) => p > 0) ? `flare C${probs[0]}% M${probs[1]}% X${probs[2]}%` : ""].filter(Boolean).join(" · ");
      const p = sunB.pos.clone().addScaledVector(d, SUN_R * 1.015);
      tiered.push({ key: "ar:" + r.region, side: this._side("ar:" + r.region, d, camera), dir: p.sub(cam), html: `AR ${sunxEsc(r.region)}${sub ? `<small>${sunxEsc(sub)}</small>` : ""}`, text: "", cls: "ar-label", tier: 1, pri: 1e8, center: true, smooth: true });
    }
    // Flare boxes: at most 3, biggest first; located flares of the last 12 h.
    const t = this.sky ? this.sky.date.getTime() : Date.now();
    const L0 = sunCarringtonL0(t);
    let n = 0;
    for (const f of state.showFlares === false ? [] : this.flares) {
      if (n >= 3) break;
      if (!f.carr) continue;
      // From the flare's start (so a rising flare has its box) until 12 h
      // after its peak.
      const tp = isFinite(f.peak) ? f.peak : f.begin;
      const ts = isFinite(f.begin) ? f.begin : tp;
      if (!(ts <= t + 60e3 && t - tp < 12 * 36e5)) continue;
      const d = sunB.worldDir(f.carr.lat, f.carr.lon - L0);
      if (!this._limb("box:" + f.id, d.dot(V))) continue;
      const lvl = f.level || 0;
      const state = f.active || (isFinite(f.end) && t < f.end) ? (isFinite(f.peak) && t < f.peak ? "rising" : "fading") : "ended";
      // In the chosen language (the label layer is data-noi18n).
      const html = `${tx(`${sunxEsc(f.cls || "Flare")} flare`)}<small>${tx(`peak ${isFinite(f.peak) ? sunxUtc(f.peak) : "…"} · ${state}`)}</small>`;
      const p = sunB.pos.clone().addScaledVector(d, SUN_R * 1.06);
      tiered.push({ key: "flare:" + f.id, side: this._side("flare:" + f.id, d, camera), dir: p.sub(cam), html, text: "", cls: "ar-label flare-box", tier: 1, pri: 2e8 + f.flux * 1e12 + lvl, center: true, smooth: true });
      n++;
    }
  },
  // Extra lines for the solar panel (bottom left) while on the Sun.
  panelHtml() {
    const v = this.view;
    const parts = [];
    if (v && v.hv && this.w > 0.5 && this.frame) {
      const L = this._loop;
      const fb = L && L.still;
      parts.push(fb ? `<div class="dim">SDO quick-look still (Helioviewer unavailable)</div>` : "");
      parts.push(this.frame.f && this.frame.f.suvi ? `<div class="pn-credit">Images: NOAA GOES-19 SUVI</div>` : `<div class="pn-credit">SDO images: Courtesy of NASA/SDO and the AIA, EVE, and HMI science teams, via ${this.frame.f && String(this.frame.f.id).startsWith("sdo:") ? "sdo.gsfc.nasa.gov" : "Helioviewer.org"}</div>`);
    }
    if (v && v.mag) {
      parts.push(`<div style="margin-top:6px">White and black patches are the Sun's magnetic field pointing out of and into the surface. Sunspots and flares happen where they crowd together.</div>`);
      if (this.pfss) parts.push(`<div class="pn-credit">Lines: a computer model made from the Sun's measured magnetism (NSO/GONG, ${sunxDate(this.pfss.time)}).</div>`);
      else parts.push(`<div class="dim" style="margin-top:4px">Field lines: computing from the newest NSO GONG map…</div>`);
    }
    const located = this.flares.filter((f) => f.level > 0.005 || f.active);
    if (located.length || this.drawn && this.drawn.length) {
      const lines = located.slice(0, 3).map((f) => `<li><span>${sunxEsc(f.cls)}</span><span class="dim">${f.loc ? `${f.loc.lat >= 0 ? "N" : "S"}${Math.abs(Math.round(f.loc.lat))}${f.loc.lon >= 0 ? "W" : "E"}${Math.abs(Math.round(f.loc.lon))} · ${sunxEsc(f.locSrc.split(" ")[0])}` : "location not reported yet"}</span></li>`).join("");
      parts.push(`<div style="margin-top:6px">Flares now</div><ul>${lines}</ul><div class="pn-credit">The glow is drawn bigger than the real flare. Data: NOAA GOES, HEK, NASA CCMC DONKI</div>`);
    }
    return parts.join("");
  },
  // The note under the view button: "As seen from Earth (SDO)" and the loop.
  note(zoomEl) {
    if (!zoomEl) return;
    if (!this.noteEl) {
      this.noteEl = document.createElement("div");
      this.noteEl.className = "sunnote";
      const btn = zoomEl.querySelector(".zview");
      if (btn) btn.after(this.noteEl);
      else zoomEl.appendChild(this.noteEl);
    }
    const f = this.frame && this.frame.f;
    const on = !!(f && this.w > 0.2);
    let txt = "";
    if (on) {
      const L = this._loop;
      const t = sunxParse(f.t);
      txt = L && L.still ? `As seen from Earth (SDO)<br>Latest still · ${sunxDate(t)}` : `As seen from Earth (${f.suvi ? "GOES-19" : "SDO"})<br>Last 6 hours, sped up · ${sunxUtc(t)}`;
      const age = f.suvi ? 0 : Date.now() - sunxParse((this.frames && this.frames.generated) || f.t);
      if (age > 3 * 36e5) txt += `<br>Saved frames from ${sunxDate(t)}`;
    }
    if (txt !== this._noteTxt) {
      this._noteTxt = txt;
      this.noteEl.innerHTML = txt;
      this.noteEl.hidden = !txt;
    }
  },
  // ---- CMEs and DSN: every frame, after the Sun ------------------------------
  // The app's data sources list (credits shown in the wallpaper).
  _sources() {
    if (typeof sources === "undefined") return;
    // (GONG, DONKI and DSN register where they load.)
    const F = this.frames;
    const newest = F && F.filters ? Math.max(...Object.values(F.filters).map((f) => f.frames && f.frames.length ? Date.parse(f.frames[f.frames.length - 1].t) : 0)) : 0;
    if (newest) sources.sun_sdo = { label: "SDO images of the Sun", detail: "AIA 304/171/131 Å, HMI visible light and magnetogram; last 6 hours", time: new Date(newest), license: "Courtesy of NASA/SDO and the AIA, EVE, and HMI science teams (SDO data rules: not copyrighted, education use encouraged), via " + (Object.values(F.filters).some((f) => (f.frames || []).some((x) => !String(x.id).startsWith("sdo:"))) ? "Helioviewer.org" : "sdo.gsfc.nasa.gov") };
    if (this.hek && this.hek.length) sources.sun_hek = { label: "Flare locations", detail: "SSW Latest Events / Flare Detective; flare times and classes from NOAA GOES", time: new Date(isFinite(this.hekAt) ? this.hekAt : Date.now()), license: "Heliophysics Events Knowledgebase, via Helioviewer.org; NOAA GOES" };
  },
  update(sky, settings, camera, rig) {
    if (!this._init) return;
    this._settings = settings;
    sunxPanelsInit();
    const now = Date.now();
    if ((this._next.sources || 0) < now) {
      this._next.sources = now + 10e3;
      this._sources();
    }
    if ((this._next.donki || 0) < now) {
      this._next.donki = now + 3 * 36e5;
      this._loadDonki();
    }
    // "Deep Space Network links" off: no beams, no panel lines, no tour stops
    // (all through contacts()) and no requests; on again: fetched at once.
    if (state.showDsn === false) {
      if (this.dsn || this._next.dsn) {
        this.dsn = null;
        this._next.dsn = 0;
        if (typeof sources !== "undefined") delete sources.sun_dsn;
      }
    } else if ((this._next.dsn || 0) < now) {
      this._next.dsn = now + 60e3;
      this._loadDsn();
    }
    this._cmes(sky, camera);
    this._beams(sky, camera);
  },
  // Each CME: the most accurate analysis and its newest ENLIL run.
  cmeList(skyMs) {
    const D = this.donki;
    if (!D) return [];
    const out = [];
    for (const c of D.cme || []) {
      const an = (c.cmeAnalyses || []).filter((a) => a.isMostAccurate);
      const a = an[an.length - 1] || null;
      if (!a || !a.time21_5 || a.latitude == null || a.longitude == null) continue;
      const runs = (a.enlilList || []).slice().sort((x, y) => sunxParse(x.modelCompletionTime) - sunxParse(y.modelCompletionTime));
      const run = runs[runs.length - 1] || null;
      const t21 = sunxParse(a.time21_5);
      const arr = run && run.estimatedShockArrivalTime ? sunxParse(run.estimatedShockArrivalTime) : NaN;
      const kps = run ? [run.kp_18, run.kp_90, run.kp_135, run.kp_180].filter((k) => k != null).map(Number) : [];
      const ips = (D.ips || []).find((i) => (i.linkedEvents || []).some((l) => l.activityID === c.activityID));
      out.push({ id: c.activityID, start: sunxParse(c.startTime), t21, lat: a.latitude, lon: a.longitude, half: a.halfAngle || 30, speed: a.speed || 400, arrival: arr, gb: !!(run && run.isEarthGB), minor: !!(run && run.isEarthMinorImpact), kpMin: kps.length ? Math.min(...kps) : null, kpMax: kps.length ? Math.max(...kps) : null, impacts: run && run.impactList || [], arrived: ips ? sunxParse(ips.eventTime) : NaN, note: c.note || "" });
    }
    return out;
  },
  // Distance of the front from the Sun's centre (km) at time t.
  cmeFront(c, t) {
    const R = SUN_R, r21 = 21.5 * R;
    let v = c.speed;
    if (isFinite(c.arrival) && c.arrival > c.t21) {
      const dE = sunxEarthIcrf(c.arrival).R * AU_KM;
      v = (dE - r21) / ((c.arrival - c.t21) / 1e3);
    }
    return r21 + v * (t - c.t21) / 1e3;
  },
  _cmes(sky, camera) {
    const t = sky.date.getTime();
    const list = this.cmeList(t).filter((c) => {
      const r = this.cmeFront(c, t);
      return r > 2 * SUN_R && r < 2 * AU_KM && t - c.t21 < 7 * 864e5;
    });
    // At most four drawn: those on their way to the Earth, then the newest.
    const coming = (c) => isFinite(c.arrival) && c.arrival > t && !isFinite(c.arrived) ? 1 : 0;
    list.sort((a, b) => coming(b) - coming(a) || b.start - a.start);
    list.length = Math.min(list.length, 4);
    this.cmesNow = list;
    if (!this.cmeMeshes) this.cmeMeshes = [];
    const sunPos = this.sun ? this.sun.pos : sky.sunDir.clone().multiplyScalar(sky.sunDistKm);
    for (let i = 0; i < Math.max(list.length, this.cmeMeshes.length); i++) {
      const c = list[i];
      let m = this.cmeMeshes[i];
      if (!c) {
        if (m) m.visible = false;
        continue;
      }
      if (!m || m._half !== c.half) {
        if (m) {
          this.scene.remove(m);
          m.geometry.dispose();
        }
        m = this.cmeMeshes[i] = this._cmeMesh(c.half);
      }
      const dirW = sunxIcrfToWorld(sunxStonyIcrf(c.lat, c.lon, c.t21), sky);
      const r = this.cmeFront(c, t);
      // +Y of the cap along the direction of travel.
      m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dirW);
      m.position.copy(sunPos);
      m.scale.setScalar(r);
      m.visible = settings0(this);
      m.material.uniforms.uNear.value.set(r * 0.02, r * 0.15);
      m.material.uniforms.uA.value = SUNX_CME_A * (1 - smooth01((r - 1.6 * AU_KM) / (0.4 * AU_KM)));
      c.dirW = dirW;
      c.r = r;
    }
  },
  _cmeMesh(half) {
    // A spherical cap of angular radius `half` round +Y (the cone model's front).
    const H = half * SUNX_D, nr = 14, na = 48;
    const pos = [], nor = [], ind = [];
    for (let i = 0; i <= nr; i++) {
      const th = H * i / nr;
      for (let j = 0; j <= na; j++) {
        const ph = 2 * Math.PI * j / na;
        const x = Math.sin(th) * Math.cos(ph), y = Math.cos(th), z = Math.sin(th) * Math.sin(ph);
        pos.push(x, y, z);
        nor.push(x, y, z);
      }
    }
    for (let i = 0; i < nr; i++) for (let j = 0; j < na; j++) {
      const a = i * (na + 1) + j, b = a + na + 1;
      ind.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new Float32BufferAttribute(nor, 3));
    g.setIndex(ind);
    const mat = new ShaderMaterial({
      uniforms: { uA: { value: SUNX_CME_A }, uCol: { value: new Vector3(1.0, 0.72, 0.45) }, uNear: { value: new Vector2(1e5, 1e6) }, logDepthBufFC: { value: 1 } },
      vertexShader: SUNX_CME_VERT, fragmentShader: SUNX_CME_FRAG, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide
    });
    materials.push(mat);
    const m = new Mesh(g, mat);
    m.frustumCulled = false;
    m.renderOrder = 2;
    m._half = half;
    this.scene.add(m);
    return m;
  },
  // ---- DSN beams -------------------------------------------------------------
  // spacecraftID (negative Horizons id) -> a craft in spacecraft.json; the
  // Mars craft go to Mars.
  _dsnTarget(c) {
    if (["mro", "m01o", "mex", "tgo", "emm", "m20", "msl"].includes(c.sc)) return { kind: "planet", key: "mars", name: "Mars" };
    // Lunar orbiters (NAIF ids: LRO, KPLO/Danuri, Chandrayaan-2): the Moon.
    if ([-85, -155, -152].includes(c.id)) return { kind: "moon", key: "moon", name: "Moon" };
    if (typeof Spacecraft === "undefined" || !Spacecraft.list) return null;
    const k = Spacecraft.list.find((x) => x.cfg && x.cfg.group !== "sb" && Number(x.cfg.horizons) === c.id);
    return k ? { kind: "craft", key: k.key, name: k.cfg.name, craft: k } : null;
  },
  contacts() {
    const D = this.dsn;
    if (!D || state.showDsn === false) return [];
    const cfg = this.dsnConfig || { craft: {}, sites: {} };
    return D.contacts.map((c) => Object.assign({}, c, { friendly: cfg.craft[c.sc] || c.sc.toUpperCase(), target: this._dsnTarget(c), site: cfg.sites[c.station] }));
  },
  _beams(sky, camera) {
    const list = this.contacts().filter((c) => c.target && c.site);
    this.beamsNow = list;
    if (!list.length) {
      if (this.beams) this.beams.visible = false;
      return;
    }
    if (!this.beamMat) {
      this.beamMat = new ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uNear: { value: new Vector2(500, 6e3) }, uHome: { value: 0 }, uRes: { value: new Vector2(1, 1) }, uWidth: { value: 2 }, uPx: { value: 1 }, logDepthBufFC: { value: 1 } },
        vertexShader: SUNX_BEAM_VERT, fragmentShader: SUNX_BEAM_FRAG, transparent: true, depthWrite: false
      });
      materials.push(this.beamMat);
      this.beams = new Mesh(new BufferGeometry(), this.beamMat);
      this.beams.onBeforeRender = (r) => {
        const u = this.beamMat.uniforms;
        lineViewport(r, u.uRes.value);
        u.uPx.value = r.getPixelRatio();
        u.uWidth.value = 2 * u.uPx.value;
      };
      this.beams.frustumCulled = false;
      this.beams.renderOrder = 3;
      this.scene.add(this.beams);
    }
    this.beamMat.uniforms.uTime.value = (performance.now() - this._t0) / 1e3;
    // Rebuilt each frame (a few dozen vertices): the craft move.
    const P = [], O = [], E = [], S = [], Dd = [], B = [], I = [];
    const NSEG = 24;
    for (const c of list) {
      let to = null;
      if (c.target.kind === "planet") {
        const pb = typeof planetBodies !== "undefined" && planetBodies[c.target.key];
        to = pb && pb.pos ? pb.pos.clone() : null;
      } else if (c.target.kind === "moon") {
        to = sky.moonDir && sky.moonDistKm ? sky.moonDir.clone().multiplyScalar(sky.moonDistKm) : null;
      } else if (c.target.craft && c.target.craft.placed && c.target.craft.world) to = c.target.craft.world.clone();
      if (!to) continue;
      const a = c.site.lat * SUNX_D, o = c.site.lon * SUNX_D;
      const from = new Vector3(Math.cos(a) * Math.cos(o), Math.sin(a), -Math.cos(a) * Math.sin(o)).multiplyScalar(6378.2);
      const seg = to.clone().sub(from);
      let len = seg.length();
      // Past the camera's far plane: cut short along the same line.
      const maxLen = typeof SC_FAR_KM !== "undefined" ? SC_FAR_KM : 3e9;
      if (len > maxLen) {
        seg.multiplyScalar(maxLen / len);
        len = maxLen;
      }
      const dir = c.down ? 1 : -1;
      const br = clamp2(0.25 + 0.09 * Math.log10(Math.max(10, c.rate || (c.up ? 1e3 : 10))), 0.25, 1);
      // Points spaced evenly in log distance, so dashes show at every zoom.
      const L0 = Math.log10(30), L1 = Math.log10(Math.max(31, len));
      let prev = from.clone(), ps = L0;
      for (let i = 1; i <= NSEG; i++) {
        const s = L0 + (L1 - L0) * i / NSEG;
        const p = from.clone().addScaledVector(seg, Math.min(1, Math.pow(10, s) / len));
        const v = P.length / 3;
        P.push(prev.x, prev.y, prev.z, prev.x, prev.y, prev.z, p.x, p.y, p.z, p.x, p.y, p.z);
        O.push(p.x, p.y, p.z, p.x, p.y, p.z, prev.x, prev.y, prev.z, prev.x, prev.y, prev.z);
        E.push(1, -1, 2, -2);
        S.push(ps, s, ps, s, s, ps, s, ps);
        Dd.push(dir, dir, dir, dir);
        B.push(br, br, br, br);
        I.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
        prev = p;
        ps = s;
      }
    }
    // The buffers are kept and refilled; new ones only for more beams.
    let g = this.beams.geometry;
    if (!g.index || g.index.count < I.length) {
      g.dispose();
      g = this.beams.geometry = new BufferGeometry();
      const nv = P.length / 3 * 2;
      for (const [k, n] of [["position", 3], ["aOther", 3], ["aSide", 1], ["aS", 2], ["aDir", 1], ["aB", 1]]) g.setAttribute(k, new BufferAttribute(new Float32Array(nv * n), n));
      g.setIndex(new BufferAttribute(new Uint16Array(I.length * 2), 1));
    }
    for (const [k, arr] of [["position", P], ["aOther", O], ["aSide", E], ["aS", S], ["aDir", Dd], ["aB", B]]) {
      g.attributes[k].array.set(arr);
      g.attributes[k].needsUpdate = true;
    }
    g.index.array.set(I);
    g.index.needsUpdate = true;
    g.setDrawRange(0, I.length);
    this.beams.visible = I.length > 0;
    const camD = camera.position.length();
    // 1 with the camera at the Earth, 0 by 60 Earth radii out (the Moon).
    this.beamMat.uniforms.uHome.value = 1 - smooth01((camD / 6378 - 15) / 45);
    this.beamMat.uniforms.uNear.value.set(Math.min(500, camD * 0.002), Math.min(8e3, camD * 0.02));
  },
  // ---- panels ----------------------------------------------------------------
  stormLines(forKey) {
    const t = Date.now();
    const out = [];
    for (const c of this.cmeList(t)) {
      if (forKey === "earth") {
        if (isFinite(c.arrival) && c.arrival > t - 6 * 36e5 && !isFinite(c.arrived)) {
          const impact = c.minor ? "minor impact" : c.gb ? "glancing blow" : "";
          const kp = c.kpMin != null ? `predicted Kp ${c.kpMin === c.kpMax ? c.kpMin : `${c.kpMin} to ${c.kpMax}`}` : "";
          const extra = [impact, kp].filter(Boolean).join("; ");
          out.push(`Solar storm predicted to arrive about ${sunxLocal(c.arrival)}${extra ? ` (${extra})` : ""}.`);
        }
        if (isFinite(c.arrived) && t - c.arrived < 3 * 864e5) out.push(`A solar storm arrived at ${sunxLocal(c.arrived)}; watch for brighter auroras.`);
      } else {
        for (const im of c.impacts) {
          const at = sunxParse(im.arrivalTime);
          if (!isFinite(at) || at < t - 6 * 36e5) continue;
          if (String(im.location || "").toLowerCase() === forKey) out.push(`Solar storm predicted to pass about ${sunxLocal(at)}.`);
        }
      }
    }
    return out;
  },
  // Storms NASA predicts will reach the Earth (or that just have): soonest
  // first. Each is a separate eruption.
  earthStorms() {
    const t = Date.now();
    if (this._es && t - this._esAt < 3e4 && this._esD === this.donki) return this._es;
    this._esAt = t;
    this._esD = this.donki;
    return this._es = this.cmeList(t).map((c) => ({ here: isFinite(c.arrived), t: isFinite(c.arrived) ? c.arrived : c.arrival, impact: c.minor ? "minor impact" : c.gb ? "glancing blow" : "", kp: c.kpMin == null ? "" : c.kpMin === c.kpMax ? `Kp ${c.kpMin}` : `Kp ${c.kpMin} to ${c.kpMax}` })).filter((s) => isFinite(s.t) && s.t > t - (s.here ? 72 : 6) * 36e5).sort((x, y) => x.t - y.t);
  },
  auroraNote() {
    const t = Date.now();
    const a = this.cmeList(t).filter((c) => isFinite(c.arrived) && t - c.arrived < 3 * 864e5).sort((x, y) => y.arrived - x.arrived)[0];
    return a ? `A solar storm arrived at ${sunxLocal(a.arrived)}; watch for brighter auroras.` : "";
  },
  _earthNode() {
    if (!this._earthEl) {
      this._earthEl = document.createElement("div");
      this._earthEl.className = "sunx-earth";
    }
    const D = this.donki, N = this.dsn;
    let h = "";
    if (D) {
      const storms = this.earthStorms();
      h += `<h4>Solar storms</h4>`;
      h += storms.length ? storms.map((s) => `<div class="pn-row"><b>${s.here ? "Arrived" : "Arrives about"} ${sunxLocal(s.t)}</b></div>${s.impact || s.kp ? `<div class="pn-sub">${[s.impact, s.kp].filter(Boolean).map((x) => `<span>${x}</span>`).join(" · ")}</div>` : ""}`).join("") : `<p class="dim">No solar storm predicted to reach the Earth.</p>`;
      if (D.cached) h += `<p class="dim">Saved data from ${sunxDate(D.fetched)}.</p>`;
    }
    if (N && state.showDsn !== false) {
      const by = new Map();
      for (const c of this.contacts()) {
        if (!by.has(c.stationName)) by.set(c.stationName, new Set());
        by.get(c.stationName).add(c.friendly);
      }
      h += `<h4>Deep Space Network${N.stale ? ` <span class="dim">(last known, ${sunxDate(N.time)})</span>` : ""}</h4>`;
      h += by.size ? [...by].map(([st, set]) => `<div class="dsn-row"><b>${sunxEsc(st)}</b><div>${[...set].map((n) => `<span>${sunxEsc(n)}</span>`).join("")}</div></div>`).join("") : `<p class="dim">No contacts right now.</p>`;
    }
    h += `<div class="pn-credit">Times are in your local time. Storm forecasts are experimental; NOAA issues the official ones.</div><div class="pn-credit">Data: NASA JPL CNEOS, NASA CCMC DONKI, NASA/JPL DSN Now</div>`;
    if (h !== this._earthHtml) {
      this._earthHtml = h;
      this._earthEl.innerHTML = h;
    }
    return this._earthEl;
  },
  craftLines(key) {
    const lines = [];
    for (const c of this.contacts()) {
      if (!c.target || c.target.key !== key) continue;
      const rate = c.rate >= 1e6 ? `${(c.rate / 1e6).toFixed(1)} Mbit/s` : c.rate >= 1e3 ? `${(c.rate / 1e3).toFixed(1)} kbit/s` : c.rate ? `${Math.round(c.rate)} bit/s` : "";
      const link = c.up && c.down ? "uplink and downlink" : c.down ? "downlink" : "uplink";
      lines.push(`In contact with ${c.stationName} (${c.dish}, ${link}${rate ? `, ${rate}` : ""}; animated dashes are illustrative).${this.dsn && this.dsn.stale ? " Last known." : ""}`);
    }
    const name = (typeof Spacecraft !== "undefined" && Spacecraft.byKey(key) && Spacecraft.byKey(key).cfg.name || key).toLowerCase();
    lines.push(...this.stormLines(name));
    return lines;
  },
  // ---- tour hooks: "sun:flare:latest", "cme:current", "dsn:<craft>", "sun:magnetic"
  tourTarget(id) {
    const sun = this.sun, sky = this.sky;
    if (!sun || !sky) return null;
    const R = SUN_R;
    if (id === "sun:magnetic") {
      if (!this.pfss) return null;
      const V = sun.E.clone();
      return { id, pos: sun.pos.clone(), safeRadius: R * 1.3, viewDistance: R * 7, viewDir: V.applyAxisAngle(sun.pole, 35 * SUNX_D).normalize(), focus: 2, openPanel: false, showLabel: false, sunView: SUN_VIEWS.findIndex((v) => v.mag) };
    }
    if (id === "sun:flare:latest") {
      if (state.showFlares === false) return null;
      const t = sky.date.getTime();
      // A located flare that has started and peaked within the last 24 h.
      const f = this._flareList(t).filter((x) => x.carr && (isFinite(x.begin) ? x.begin : x.peak) <= t && t - (isFinite(x.peak) ? x.peak : x.begin) < 864e5).sort((a, b) => (b.peak || b.begin) - (a.peak || a.begin))[0];
      if (!f) return null;
      const dir = sun.worldDir(f.carr.lat, f.carr.lon - sunCarringtonL0(t));
      return { id, pos: sun.pos.clone().addScaledVector(dir, R), safeRadius: R * 0.2, viewDistance: R * 1.6, viewDir: dir.clone().add(sun.E).normalize(), focus: 2, openPanel: false, showLabel: true, flare: { cls: f.cls, peak: f.peak } };
    }
    if (id === "cme:current") {
      if (state.showStorms === false) return null;
      // The one heading for the Earth if any, else the newest.
      const t = sky.date.getTime();
      const all = (this.cmesNow || []).filter((x) => x.dirW);
      const c = all.filter((x) => isFinite(x.arrival) && x.arrival > t && !isFinite(x.arrived)).sort((a, b) => a.arrival - b.arrival)[0] || all.slice().sort((a, b) => b.start - a.start)[0];
      if (!c) return null;
      // Wide: the Sun, the cloud and the Earth, from above the ecliptic.
      const earth = new Vector3(0, 0, 0);
      const mid = sun.pos.clone().multiplyScalar(0.5);
      const n = sun.pos.clone().cross(c.dirW).normalize();
      const up = n.lengthSq() > 0.5 ? n : sun.pole.clone();
      const span = Math.max(sun.pos.distanceTo(earth), c.r);
      return { id, pos: mid, safeRadius: R * 3, viewDistance: span * 1.4, viewDir: up.add(sun.E.clone().multiplyScalar(0.3)).normalize(), focus: 0, openPanel: false, showLabel: false, cme: c.id };
    }
    const m = /^dsn:(.+)$/.exec(id);
    if (m) {
      const c = this.contacts().find((x) => x.target && x.target.key === m[1]);
      if (!c || !c.site) return null;
      const a = c.site.lat * SUNX_D, o = c.site.lon * SUNX_D;
      const site = new Vector3(Math.cos(a) * Math.cos(o), Math.sin(a), -Math.cos(a) * Math.sin(o));
      let to = c.target.kind === "planet" ? planetBodies[c.target.key] && planetBodies[c.target.key].pos : c.target.kind === "moon" ? sky.moonDir && sky.moonDir.clone().multiplyScalar(sky.moonDistKm) : c.target.craft && c.target.craft.world;
      if (!to) return null;
      const out = to.clone().normalize();
      // From behind and beside the Earth, looking out along the beam.
      const side = site.clone().cross(out).normalize();
      return { id, pos: new Vector3(0, 0, 0), safeRadius: 6378 * 1.5, viewDistance: 6378 * 6, viewDir: out.clone().negate().addScaledVector(side, 0.6).addScaledVector(site, 0.4).normalize(), focus: 0, openPanel: false, showLabel: false, dsn: { station: c.stationName, dish: c.dish } };
    }
    return null;
  },
  tourIds() {
    const ids = ["sun:flare:latest", "cme:current", "sun:magnetic"];
    for (const c of this.contacts()) if (c.target && !ids.includes("dsn:" + c.target.key)) ids.push("dsn:" + c.target.key);
    return ids;
  }
};
// The CME clouds follow the Sun's on/off switch.
let settings0 = function settings0(S) {
  return state.showStorms !== false && !(S._settings && S._settings.showSun === false);
};
// Panels: the Earth's (flybys + storms + DSN), each craft's DSN contact and
// storm line, Mars's storm line.
let sunxPanelsInit = function sunxPanelsInit() {
  if (typeof Spacecraft === "undefined" || !Spacecraft.focusPanels || sunxPanelsInit.done) return;
  sunxPanelsInit.done = true;
  const S = Spacecraft;
  const prevEarth = S.focusPanels["earth:flybys"];
  const wrap = document.createElement("div");
  S.focusPanels["earth:flybys"] = () => {
    const x = prevEarth ? prevEarth() : null;
    const kids = [x && x.node, SunX._earthNode()].filter(Boolean);
    if (kids.length !== wrap.childNodes.length || kids.some((k, i) => wrap.childNodes[i] !== k)) wrap.replaceChildren(...kids);
    return { title: "Earth", node: wrap };
  };
  for (const c of S.list) {
    if (c.cfg.group === "sb") continue;
    const prev = S.infoExtras[c.key];
    const box = document.createElement("div");
    const mine = document.createElement("div");
    mine.className = "sunx-craft";
    S.infoExtras[c.key] = (craft) => {
      let x = null;
      try {
        x = prev ? prev(craft) : null;
      } catch (err) {
        x = null;
      }
      let prevNode = null;
      if (x && typeof x === "object" && x.nodeType) prevNode = x;
      else if (typeof x === "string") {
        if (!box._p) box._p = document.createElement("div");
        if (box._p._html !== x) {
          box._p._html = x;
          box._p.innerHTML = x;
        }
        prevNode = box._p;
      }
      const lines = SunX.craftLines(c.key);
      const h = lines.map((l) => `<p>${sunxEsc(l)}</p>`).join("");
      if (mine._html !== h) {
        mine._html = h;
        mine.innerHTML = h;
      }
      const kids = [prevNode, lines.length ? mine : null].filter(Boolean);
      if (kids.length !== box.childNodes.length || kids.some((k, i) => box.childNodes[i] !== k)) box.replaceChildren(...kids);
      return kids.length ? box : null;
    };
  }
  // Mars: its own panel only while a storm is predicted to pass it.
  if (!S.focusPanels.mars) {
    const el = document.createElement("div");
    S.focusPanels.mars = () => {
      const lines = SunX.stormLines("mars");
      if (!lines.length) return null;
      const h = lines.map((l) => `<p>${sunxEsc(l)}</p>`).join("");
      if (el._html !== h) {
        el._html = h;
        el.innerHTML = h;
      }
      return { title: "Mars", node: el };
    };
  }
};

