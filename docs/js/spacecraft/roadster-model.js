// ---- Tesla Roadster model, made in code for this project ---------------------
// No third-party assets, no logos. A first-generation Roadster: 3.946 m long,
// 1.87 m wide, 2.352 m wheelbase, roof off, roll hoop behind the seats, and a
// figure in a white suit in the left-hand seat, one arm on the door.
// buildRoadsterModel(): a Group in METRES, +x forward, +y up, +z to the right.
// Lit only by the Sun: group.userData.sunL.value is its direction in the
// model's own frame (as loadScmModel, so CraftLook._pose lights it).
// The body is one smooth surface; the wheel arches, cockpit opening, lamps,
// grilles and panel gaps are drawn per pixel by position, so they stay sharp.
// The paint is imagined: nobody has seen the car since 2018. Sunlight, heat
// and dust should have stripped much of it from the carbon-fibre body (which
// cannot rust), so most of it is gone here and what is left is bleached.
let buildRoadsterModel = (() => {
  const L2 = 1.973, XF = 1.223, XR = 1.223 - 2.352, RF = 0.375, RR = 0.392, ZW = 0.5, ZD = -0.36;
  const K = { plain: 0, body: 1, helmet: 2 };
  const BLACK = [0.018, 0.018, 0.02], SEAT = [0.03, 0.029, 0.028], TYRE = [0.017, 0.017, 0.017], RIM = [0.30, 0.31, 0.33], STEEL = [0.2, 0.2, 0.21];
  const SUIT = [0.74, 0.74, 0.73], PATCH = [0.12, 0.12, 0.13];

  const VERT = `
attribute vec3 aCol;
attribute float aSpec;
attribute float aKind;
uniform vec3 uSunM;
varying vec3 vN, vV, vL, vCol, vP, vO;
varying float vSpec, vKind;
${LOG_VERT}
void main() {
  vN = normalMatrix * normal;
  vO = normal;
  vP = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vV = mv.xyz;
  vL = normalize(mat3(modelViewMatrix) * uSunM);
  vCol = aCol; vSpec = aSpec; vKind = aKind;
  gl_Position = projectionMatrix * mv;
  logVert();
}`;

  const FRAG = `
precision highp float;
uniform float uGlass;
varying vec3 vN, vV, vL, vCol, vP, vO;
varying float vSpec, vKind;
${LOG_FRAG}
float h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float vn(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { return vn(p) * 0.5 + vn(p * 2.1 + 7.3) * 0.27 + vn(p * 4.3 + 3.1) * 0.15 + vn(p * 8.9 + 1.7) * 0.08; }
float rbox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float cov(float d) { return clamp(0.5 - d / max(fwidth(d), 1e-5), 0.0, 1.0); }     // inside (d < 0): 1
float gap(float d, float w) { float a = max(fwidth(d), 1e-5); return clamp((w - abs(d)) / a + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / a + 0.25); }
void main() {
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(-vV), L = normalize(vL), col = vCol;
  float spec = vSpec, tight = 1.0;
  if (vKind > 1.5) { // the helmet: a white shell with a wide dark visor
    vec3 q = (vP - vec3(-0.405, 1.10, ${ZD.toFixed(2)})) / vec3(0.142, 0.142, 0.122); float z = abs(q.z);
    float d = max(max(0.02 + 0.25 * max(0.0, z - 0.7) - q.x, -0.50 + 0.25 * z - q.y), q.y - 0.60 + 0.28 * z), m = cov(d);
    col = mix(mix(vec3(0.80), vec3(0.10), cov(q.y + 0.62)), vec3(0.03), cov(abs(d) - 0.035)); col = mix(col, vec3(0.006, 0.006, 0.009), m);
    spec = mix(0.5, 1.4, m); tight = mix(1.0, 2.5, m);
  } else if (vKind > 0.5) {
    vec3 p = vP; float az = abs(p.z);
    // openings: wheel arches and the cockpit
    if (az > ${ZW.toFixed(2)} && (length(p.xy - vec2(${XF.toFixed(3)}, 0.30)) < ${RF.toFixed(3)} || length(p.xy - vec2(${XR.toFixed(3)}, 0.315)) < ${RR.toFixed(3)})) discard;
    float zo = mix(0.50, 0.715, smoothstep(-0.60, -0.30, p.x)) * sqrt(max(0.0, 1.0 - pow(max(0.0, (p.x - 0.30) / 0.36), 4.0)));
    if (p.y > 0.6 && p.x > -0.60 && p.x < 0.66 && az < zo) discard;
    // carbon fibre: a 2x2 twill, its resin browned by ultraviolet
    vec3 an = abs(vO);
    vec2 uv = an.y > an.x && an.y > an.z ? p.xz : an.z > an.x ? p.xy : p.zy;
    uv /= 0.012;
    float fw = max(fwidth(uv.x), fwidth(uv.y));
    vec2 c = floor(uv), f = fract(uv) - 0.5;
    float warp = mod(c.x + c.y, 4.0) < 2.0 ? 1.0 : 0.0;
    float weave = mix(0.62 + 0.25 * cos(f.y * 3.1), 1.35 + 0.25 * cos(f.x * 3.1), warp);
    weave = mix(1.0, weave, 0.75 * (1.0 - smoothstep(0.12, 0.45, fw)));
    float age = fbm(p * 2.3 + 11.0);
    vec3 carbon = mix(vec3(0.030, 0.031, 0.034), vec3(0.052, 0.045, 0.037), smoothstep(0.42, 0.70, age)) * weave;
    // what is left of the paint
    float n = fbm(p * vec3(1.5, 3.2, 2.6) + 2.0) * 0.56 + fbm(p * vec3(9.0, 15.0, 13.0)) * 0.26 + vn(p * 58.0) * 0.10 + vn(p * 130.0) * 0.08;
    n += 0.05 * smoothstep(0.62, 0.30, p.y) - 0.035 * max(vO.y, 0.0);
    float a = max(fwidth(n), 0.002);
    float paint = smoothstep(0.548 - a, 0.548 + a, n), primer = smoothstep(0.538 - a, 0.538 + a, n);
    vec3 red = mix(vec3(0.17, 0.008, 0.012), vec3(0.27, 0.060, 0.045), smoothstep(0.35, 0.65, fbm(p * 5.0 + 5.0) + 0.12 * vO.y));
    red *= 0.85 + 0.3 * vn(p * 60.0);
    float crack = abs(vn(p * 22.0) - 0.5);
    red = mix(red, vec3(0.09, 0.05, 0.045), (1.0 - smoothstep(0.006, 0.02, crack)) * (1.0 - smoothstep(0.004, 0.02, fwidth(crack))));
    col = mix(carbon, vec3(0.17, 0.16, 0.155), primer * 0.7);
    col = mix(col, red, paint);
    spec = mix(0.45, 0.22, paint);
    // dust pits
    float pit = smoothstep(0.86, 0.90, vn(p * 95.0));
    col = mix(col, vec3(0.20, 0.19, 0.18), pit * 0.5 * (1.0 - smoothstep(0.2, 0.7, fwidth(p.x * 95.0) + fwidth(p.y * 95.0))));
    // panel gaps: doors, bonnet, rear clamshell
    float g = 0.0;
    float side = step(0.6, az);
    if (p.y > 0.24 && p.y < 0.90) { g = max(g, side * gap(p.x - 0.52 + 0.10 * (p.y - 0.5), 0.0035)); g = max(g, side * gap(p.x + 0.44 + 0.16 * (p.y - 0.5), 0.0035)); }
    if (p.x > -0.40 && p.x < 0.546) g = max(g, side * gap(p.y - 0.24, 0.0035));
    if (p.y > 0.55 && p.x > 0.70 && p.x < 1.56) g = max(g, gap(az - 0.47 + 0.10 * (p.x - 0.7), 0.003));
    if (p.y > 0.45 && az < 0.47 - 0.086) g = max(g, gap(p.x - 1.56 + 0.12 * az * az, 0.003));
    if (p.y > 0.45 && p.x < -0.6) g = max(g, gap(p.x + 0.74 + 0.05 * sin(p.y * 4.0), 0.003) * step(0.42, az));
    col = mix(col, vec3(0.004), g); spec *= 1.0 - g;
    // black lower edge, all round
    float low = cov(p.y - 0.185); col = mix(col, vec3(0.014), low); spec = mix(spec, 0.08, low);
    // bonnet louvres
    if (p.y > 0.6 && p.x > 0.7) for (int i = 0; i < 3; i++) {
      float d = rbox(vec2(p.x - 1.02 - float(i) * 0.075 + 0.25 * (az - 0.27), az - 0.27), vec2(0.018, 0.09), 0.015);
      col = mix(col, vec3(0.005), cov(d)); }
    // nose: main grille with slats, two side ducts
    if (p.x > 1.45) {
      float d = rbox(vec2(p.z, p.y - 0.285), vec2(0.47 - 0.25 * (0.36 - p.y), 0.072), 0.05);
      float m = cov(d), sl = smoothstep(0.25, 0.4, abs(fract(p.y / 0.036) - 0.5));
      col = mix(col, mix(vec3(0.004), vec3(0.045), sl), m); spec = mix(spec, 0.25 * sl, m);
      d = rbox(vec2(az - 0.645 + 0.35 * (p.y - 0.29), p.y - 0.29), vec2(0.045, 0.085), 0.03);
      m = cov(d); col = mix(col, vec3(0.004), m); spec *= 1.0 - m;
    }
    // headlamps: long clear covers swept back along the wings
    if (p.x > 1.1 && p.y > 0.45) {
      vec2 q = vec2(p.x - 1.49, az - 0.645), e = normalize(vec2(-0.40, 0.115));
      float t = dot(q, e), s = dot(q, vec2(-e.y, e.x));
      float w = 0.098 * sqrt(max(0.0, 1.0 - pow(abs(t + 0.02) / 0.25, 2.6))) * (1.0 - 0.9 * max(t, 0.0));
      float d = abs(s) - w, m = cov(d), rim = cov(d - 0.006);
      vec3 lamp = vec3(0.02, 0.021, 0.024);
      float r1 = length(vec2(t + 0.125, s)), r2 = length(vec2(t - 0.01, s));
      lamp = mix(lamp, vec3(0.42) * (0.55 + 0.45 * cos(r1 * 160.0)), cov(r1 - 0.060));
      lamp = mix(lamp, vec3(0.42) * (0.55 + 0.45 * cos(r2 * 160.0)), cov(r2 - 0.055));
      lamp = mix(lamp, vec3(0.03), cov(abs(r1 - 0.063) - 0.004)); lamp = mix(lamp, vec3(0.03), cov(abs(r2 - 0.058) - 0.004));
      lamp = mix(lamp, vec3(0.35, 0.12, 0.01), cov(rbox(vec2(t - 0.125, s), vec2(0.04, 0.022), 0.02)));
      col = mix(col, vec3(0.006), rim); col = mix(col, lamp, m); spec = mix(spec, 1.3, m); tight = mix(tight, 3.0, m);
    }
    // tail: dark panels with three round lamps, mesh, diffuser
    if (p.x < -1.6) {
      vec2 q = vec2(az, p.y);
      float d = rbox(q - vec2(0.60, 0.665), vec2(0.165, 0.066), 0.05), m = cov(d);
      col = mix(col, vec3(0.012), m); spec = mix(spec, 0.9, m);
      for (int i = 0; i < 3; i++) {
        float r = length(q - vec2(0.505 + 0.098 * float(i), 0.665));
        vec3 lc = i == 1 ? vec3(0.50, 0.02, 0.015) : i == 0 ? vec3(0.42) : vec3(0.36, 0.03, 0.02);
        col = mix(col, lc * (0.7 + 0.3 * cos(r * 200.0)), cov(r - 0.040)); col = mix(col, vec3(0.18), cov(abs(r - 0.043) - 0.003)); }
      d = rbox(vec2(p.z, p.y - 0.315), vec2(0.56, 0.055), 0.03); m = cov(d);
      vec2 hx = fract(vec2(p.z, p.y) / 0.022) - 0.5; float mesh = step(0.36, max(abs(hx.x), abs(hx.y)));
      col = mix(col, mix(vec3(0.004), vec3(0.04), mix(mesh, 0.4, smoothstep(0.3, 0.8, fwidth(p.z) / 0.022))), m); spec *= 1.0 - m;
      col = mix(col, vec3(0.40, 0.02, 0.015), cov(length(q - vec2(0.50, 0.315)) - 0.026));
      col = mix(col, vec3(0.006), gap(rbox(vec2(p.z, p.y - 0.50), vec2(0.27, 0.062), 0.02), 0.004));
    }
    // small rear window between the buttresses
    { float d = max(max(az - 0.40, p.x + 0.64), -(p.x + 0.98)); float m = p.y > 0.85 ? cov(d) : 0.0; col = mix(col, vec3(0.008, 0.009, 0.011), m); spec = mix(spec, 1.2, m); }
  }
  vec3 H = normalize(L + V);
  float nl = max(dot(N, L), 0.0), nh = max(dot(N, H), 0.0), lit = smoothstep(0.0, 0.08, nl);
  float sp = spec * lit * (pow(nh, 90.0 * tight) * 0.9 + pow(nh, 12.0) * 0.08);
  vec3 c = col * (0.022 + 1.5 * nl) + vec3(sp);
  float al = 1.0;
  if (uGlass > 0.5) {
    float fr = pow(1.0 - abs(dot(N, V)), 4.0);
    c = vec3(0.012, 0.014, 0.016) + vec3(sp * 1.6) + vec3(0.05) * fr;
    al = clamp(0.16 + 0.5 * fr + sp, 0.0, 0.9);
  }
  gl_FragColor = vec4(pow(min(c, vec3(1.0)), vec3(1.0 / 2.2)), al);
  logFrag();
}`;

  // ---- geometry kit: everything is a grid; normals come from the grid itself ----
  const mesh = () => ({ p: [], n: [], c: [], s: [], k: [], i: [] });
  // fn(i, j) -> [x, y, z] for i in 0..rows, j in 0..cols; wrap: column 0 = column cols
  const grid = (M, rows, cols, fn, col, sp, o = {}) => {
    const base = M.p.length / 3, w = cols + 1, P = [], N = new Float32Array((rows + 1) * w * 3);
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) P.push(fn(i, j));
    const face = (a, b, c) => {
      const A = P[a], B = P[b], C = P[c], u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      if (Math.hypot(...n) < 1e-12) return;
      M.i.push(base + a, base + b, base + c);
      for (const q of [a, b, c]) for (let e = 0; e < 3; e++) N[q * 3 + e] += n[e];
    };
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const a = i * w + j; face(a, a + w, a + 1); face(a + 1, a + w, a + w + 1); }
    const join = (a, b) => { for (let e = 0; e < 3; e++) N[a * 3 + e] = N[b * 3 + e] = N[a * 3 + e] + N[b * 3 + e]; };
    if (o.wrap) for (let i = 0; i <= rows; i++) join(i * w, i * w + cols);
    if (o.wrapRows) for (let j = 0; j <= cols; j++) join(j, rows * w + j);
    for (const i of o.poles || []) { // a row that is one point: one normal
      const s = [0, 0, 0];
      for (let j = 0; j <= cols; j++) for (let e = 0; e < 3; e++) s[e] += N[(i * w + j) * 3 + e];
      for (let j = 0; j <= cols; j++) for (let e = 0; e < 3; e++) N[(i * w + j) * 3 + e] = s[e];
    }
    P.forEach((q, a) => {
      const l = Math.hypot(N[a * 3], N[a * 3 + 1], N[a * 3 + 2]) || 1, c = typeof col === "function" ? col(q, Math.floor(a / w), a % w) : col;
      M.p.push(q[0], q[1], q[2]); M.n.push(N[a * 3] / l, N[a * 3 + 1] / l, N[a * 3 + 2] / l); M.c.push(c[0], c[1], c[2]); M.s.push(c[3] ?? sp); M.k.push(o.kind || 0);
    });
    return P;
  };
  const cr = (tab, x) => { // Catmull-Rom through [[x, v], ...], ascending
    const n = tab.length;
    if (x <= tab[0][0]) return tab[0][1];
    if (x >= tab[n - 1][0]) return tab[n - 1][1];
    let i = 0; while (i < n - 2 && x >= tab[i + 1][0]) i++;
    const p0 = tab[Math.max(i - 1, 0)], p1 = tab[i], p2 = tab[i + 1], p3 = tab[Math.min(i + 2, n - 1)], dx = p2[0] - p1[0], t = (x - p1[0]) / dx;
    const m1 = (p2[1] - p0[1]) / (p2[0] - p0[0]) * dx, m2 = (p3[1] - p1[1]) / (p3[0] - p1[0]) * dx, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * m1 + (3 * t2 - 2 * t3) * p2[1] + (t3 - t2) * m2;
  };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((q) => q / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // A smooth path through points (any dimension)
  const path = (pts, n) => {
    const tabs = pts[0].map((_, e) => pts.map((p, i) => [i, p[e]])), out = [];
    for (let i = 0; i <= n; i++) out.push(tabs.map((t) => cr(t, i / n * (pts.length - 1))));
    return out;
  };
  // A tube along a path of [x, y, z, radius], with closed, rounded ends.
  const tube = (M, pts, col, sp, seg = 12) => {
    const Q = [], n = pts.length;
    let u = null;
    pts.forEach((p, i) => {
      const d = unit(sub(pts[Math.min(i + 1, n - 1)], pts[Math.max(i - 1, 0)]));
      if (!u) u = unit(cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
      u = unit(sub(u, d.map((q) => q * (u[0] * d[0] + u[1] * d[1] + u[2] * d[2]))));
      Q.push({ p, d, u, v: cross(d, u), r: p[3] });
    });
    const ring = [];
    const end = (q, s) => [[-1, 0.001], [-0.7, 0.71], [-0.38, 0.92]].map(([o, r]) => ({ ...q, p: q.p.slice(0, 3).map((x, e) => x + q.d[e] * o * s * q.r), r: q.r * r }));
    ring.push(...end(Q[0], 1), ...Q, ...end(Q[n - 1], -1).reverse());
    grid(M, ring.length - 1, seg, (i, j) => { const q = ring[i], f = j / seg * 2 * Math.PI, c = Math.cos(f) * q.r, s = Math.sin(f) * q.r; return [0, 1, 2].map((e) => q.p[e] + q.u[e] * c + q.v[e] * s); }, col, sp, { wrap: true });
  };
  const ball = (M, c, r, col, sp, seg = 24, o = {}) => grid(M, seg >> 1, seg, (i, j) => {
    const t = i / (seg >> 1) * Math.PI, f = j / seg * 2 * Math.PI, e = o.sq || 1, g = (x) => Math.sign(x) * Math.pow(Math.abs(x), e);
    return [c[0] + r[0] * g(Math.sin(t)) * g(Math.cos(f)), c[1] + r[1] * g(Math.cos(t)), c[2] + r[2] * g(Math.sin(t)) * g(Math.sin(f))];
  }, col, sp, { wrap: true, poles: [0, seg >> 1], kind: o.kind });
  // Turned about a z axis: profile [[z outward, radius], ...]
  const lathe = (M, cx, cy, cz, side, prof, col, sp, seg = 48) => grid(M, prof.length - 1, seg, (i, j) => {
    const f = j / seg * 2 * Math.PI; return [cx + Math.cos(f) * prof[i][1], cy + Math.sin(f) * prof[i][1], cz + side * prof[i][0]];
  }, col, sp, { wrap: true });
  // A flat-faced bar from a to b, width wa -> wb across `side`, h thick
  const bar = (M, a, b, side, wa, wb, h, col, sp) => {
    const d = unit(sub(b, a)), u = unit(cross(side, d)), v = unit(side), P = (e, w, s, t) => [0, 1, 2].map((k) => e[k] + u[k] * s * w / 2 + v[k] * t * h / 2);
    const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let q = 0; q < 4; q++) { const A = cs[q], B = cs[(q + 1) % 4]; grid(M, 1, 1, (i, j) => { const c = j ? B : A; return P(i ? b : a, i ? wb : wa, c[0], c[1]); }, col, sp); }
    for (const [e, w] of [[a, wa], [b, wb]]) grid(M, 1, 1, (i, j) => P(e, w, i ? 1 : -1, j ? 1 : -1), col, sp);
  };

  // ---- the body's shape: tables along the car ----
  const T = {
    W: [[-1.973, 0.80], [-1.85, 0.865], [-1.5, 0.925], [-1.13, 0.936], [-0.7, 0.895], [-0.2, 0.855], [0.3, 0.845], [0.75, 0.875], [1.22, 0.908], [1.55, 0.868], [1.8, 0.785], [1.973, 0.69]],
    S: [[-1.973, 0.72], [-1.5, 0.85], [-1.13, 0.87], [-0.6, 0.845], [0.3, 0.825], [1.22, 0.86], [1.6, 0.82], [1.973, 0.62]], // sill half-width
    yb: [[-1.973, 0.27], [-1.8, 0.19], [-1.5, 0.15], [1.6, 0.14], [1.85, 0.155], [1.973, 0.18]],
    be: [[-1.973, 0.52], [1.2, 0.50], [1.6, 0.44], [1.973, 0.36]],
    sh: [[-1.973, 0.73], [-1.5, 0.77], [-1.13, 0.79], [-0.6, 0.78], [0, 0.71], [0.4, 0.69], [0.8, 0.675], [1.22, 0.665], [1.6, 0.565], [1.85, 0.475], [1.973, 0.43]],
    cy: [[-1.973, 0.815], [-1.85, 0.865], [-1.5, 0.90], [-1.13, 0.935], [-0.85, 1.0], [-0.66, 1.065], [-0.55, 1.05], [-0.42, 0.94], [-0.25, 0.868], [0, 0.845], [0.4, 0.83], [0.8, 0.80], [1.22, 0.772], [1.6, 0.655], [1.85, 0.535], [1.973, 0.47]],
    cz: [[-1.973, 0.60], [-1.5, 0.66], [-1.13, 0.655], [-0.66, 0.56], [-0.42, 0.70], [0, 0.755], [0.4, 0.755], [0.8, 0.72], [1.22, 0.70], [1.6, 0.63], [1.973, 0.50]],
    yc: [[-1.973, 0.825], [-1.9, 0.885], [-1.5, 0.89], [-1.1, 0.885], [-0.9, 0.91], [-0.66, 0.99], [-0.5, 0.98], [0.5, 0.83], [0.7, 0.795], [1.0, 0.74], [1.3, 0.672], [1.6, 0.588], [1.85, 0.505], [1.973, 0.45]]
  };
  const NS = 58;
  const section = (x) => {
    const g = (k) => cr(T[k], x), W = g("W"), S = g("S"), yb = g("yb"), cy = g("cy"), cz = g("cz"), yc = g("yc");
    const pts = [[0, yb], [0.55 * S, yb], [S - 0.05, yb], [S, yb + 0.05], [W, g("be")], [0.978 * W, g("sh")], [0.5 * (0.978 * W + cz) + 0.035, 0.5 * (g("sh") + cy) + 0.035], [cz, cy], [0.55 * cz, yc + 0.32 * (cy - yc)], [0, yc]];
    return path(pts, NS);
  };
  const bend = (x, y, z) => { // the ends curve round in plan and lean in side view
    const f = Math.max(0, (x - 0.95) / 1.02), r = Math.max(0, (-1.25 - x) / 0.72), q = (z / 0.8) ** 2;
    return [x - f * f * (0.40 * q + 0.16 * (y - 0.25)) + r * r * (0.13 * q + 0.10 * Math.max(0, 0.62 - y)), y, z];
  };
  const bodyRows = () => {
    const rows = [], R = 0.085, end = (s) => {
      const xe = s * (L2 - R), out = [], sec = section(s * L2 * 0.985), ym = s > 0 ? 0.31 : 0.52;
      const inset = (d) => sec.map(([z, y]) => { const kz = Math.max(0, 1 - d / 0.62), h = 0.30; return [z * kz, ym + (y - ym) * Math.max(0, 1 - d / h * (s > 0 ? 1.1 : 0.9))]; });
      for (let i = 1; i <= 8; i++) { const a = i / 8 * Math.PI / 2; out.push([xe + s * R * Math.sin(a), inset(R * (1 - Math.cos(a)) * 0.8)]); }
      const last = out[7][1];
      for (let i = 1; i <= 9; i++) { const k = 1 - i / 9; out.push([s * L2, last.map(([z, y]) => [z * k, ym + (y - ym) * k])]); }
      return out;
    };
    rows.push(...end(-1).reverse());
    const n = 130, a = -L2 + R, b = L2 - R;
    for (let i = 0; i <= n; i++) { const x = a + (b - a) * i / n; rows.push([x, section(x)]); }
    rows.push(...end(1));
    return rows;
  };

  const build = () => {
    const B = mesh(), D = mesh(), G = mesh(), rows = bodyRows();
    grid(B, rows.length - 1, 2 * NS, (i, j) => { // right side from the bottom to the top, left side back down
      const [x, s] = rows[i], q = j <= NS ? s[j] : s[2 * NS - j]; return bend(x, q[1], j <= NS ? q[0] : -q[0]);
    }, [1, 1, 1], 0.3, { wrap: true, kind: K.body });
    // Where the skin is: highest y at (x, z), or outermost z at (x, y).
    const P = B.p, I = B.i, hit = (a, b, u, v, w) => { // axes u, v fixed; largest w
      let best = null;
      for (let t = 0; t < I.length; t += 3) {
        const i = I[t] * 3, j = I[t + 1] * 3, k = I[t + 2] * 3, ax = P[i + u] - a, ay = P[i + v] - b, bx = P[j + u] - a, by = P[j + v] - b, cx = P[k + u] - a, cy = P[k + v] - b;
        const e = bx * cy - by * cx, f = cx * ay - cy * ax, g = ax * by - ay * bx;
        if (!((e >= 0 && f >= 0 && g >= 0) || (e <= 0 && f <= 0 && g <= 0))) continue;
        const s = e + f + g; if (!s) continue;
        const h = (P[i + w] * e + P[j + w] * f + P[k + w] * g) / s; if (best === null || h > best) best = h;
      }
      return best;
    };
    const topY = (x, z) => hit(x, z, 0, 2, 1) ?? 0.8, sideZ = (x, y) => hit(x, y, 0, 1, 2) ?? 0.8;

    // ---- wheels, wells, arch lips ----
    for (const [wx, wy, R, r, w, tz] of [[XF, 0.30, RF, 0.30, 0.195, 0.755], [XR, 0.315, RR, 0.317, 0.235, 0.765]]) {
      const n = 44, a0 = -0.42, a1 = Math.PI + 0.42, edge = [];
      for (let i = 0; i <= n; i++) { const f = a0 + (a1 - a0) * i / n, x = wx + R * Math.cos(f), y = wy + R * Math.sin(f); edge.push([x, y, sideZ(x, Math.max(y, 0.2))]); }
      for (const s of [-1, 1]) {
        grid(D, n, 3, (i, j) => [edge[i][0], edge[i][1], s * (ZW - 0.02 + (edge[i][2] - 0.004 - ZW + 0.02) * j / 3)], [0.01, 0.01, 0.011], 0);
        grid(D, 1, 1, (i, j) => [wx + (i ? 1 : -1) * (R + 0.02), j ? wy + R + 0.02 : 0.15, s * (ZW - 0.02)], [0.008, 0.008, 0.009], 0);
        tube(D, edge.map((e) => [e[0], e[1], s * (e[2] - 0.003), 0.007]), [0.03, 0.028, 0.028], 0.2, 8);
        const c = s * tz, h = w / 2, rr = 0.222;
        lathe(D, wx, wy, c, s, [[-h + 0.004, rr], [-h, rr + 0.03], [-h + 0.008, r - 0.03], [-h + 0.028, r - 0.006], [-h * 0.4, r], [h * 0.4, r], [h - 0.028, r - 0.006], [h - 0.008, r - 0.03], [h, rr + 0.03], [h - 0.004, rr + 0.004]], TYRE, 0.10, 56);
        for (const g of [-0.05, -0.017, 0.017, 0.05]) lathe(D, wx, wy, c, s, [[g - 0.004, r + 0.0008], [g + 0.004, r + 0.0008]], [0.004, 0.004, 0.004], 0, 56);
        lathe(D, wx, wy, c, s, [[h - 0.004, rr + 0.004], [h + 0.002, rr - 0.004], [h - 0.012, rr - 0.012], [h - 0.05, rr - 0.018], [-h + 0.02, rr - 0.02]], RIM, 0.6, 56);
        lathe(D, wx, wy, c, s, [[-0.01, 0.001], [-0.01, 0.145], [-0.022, 0.145]], STEEL, 0.5, 40);            // brake disc
        bar(D, [wx - 0.13, wy - 0.05, c - s * 0.005], [wx - 0.11, wy + 0.07, c - s * 0.005], [0, 0, 1], 0.055, 0.055, 0.05, [0.05, 0.05, 0.055], 0.3);
        lathe(D, wx, wy, c, s, [[-h + 0.03, 0.001], [-h + 0.03, rr - 0.02]], [0.006, 0.006, 0.006], 0, 32);
        for (let q = 0; q < 7; q++) for (const o of [-1, 1]) { // seven split spokes
          const f = (q + 0.25) / 7 * 2 * Math.PI, f2 = f + o * 0.17, at = (rad, an, z) => [wx + Math.cos(an) * rad, wy + Math.sin(an) * rad, c + s * z];
          bar(D, at(0.035, f + o * 0.1, h - 0.045), at(rr - 0.012, f2, h - 0.016), [0, 0, 1], 0.026, 0.017, 0.018, RIM, 0.7);
        }
        lathe(D, wx, wy, c, s, [[h - 0.05, 0.062], [h - 0.028, 0.055], [h - 0.024, 0.03], [h - 0.022, 0.001]], RIM, 0.7, 32);
        for (let q = 0; q < 5; q++) { const f = q / 5 * 2 * Math.PI + 0.3; ball(D, [wx + Math.cos(f) * 0.042, wy + Math.sin(f) * 0.042, c + s * (h - 0.026)], [0.007, 0.007, 0.006], [0.02, 0.02, 0.02], 0.4, 8); }
      }
    }

    // ---- cockpit: a black tub, dash, seats, wheel ----
    const zo = (x) => { const t = Math.min(1, Math.max(0, (x + 0.6) / 0.3)); return (0.5 + 0.215 * t * t * (3 - 2 * t)) * Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, (x - 0.30) / 0.36), 4))); };
    const xs = []; for (let i = 0; i <= 26; i++) xs.push(-0.60 + 1.25 * i / 26);
    const rim = xs.map((x) => Math.max(0.02, zo(x))), rimY = xs.map((x, i) => topY(x, rim[i]) - 0.002);
    grid(D, 26, 20, (i, j) => {
      const s = j <= 10 ? 1 : -1, k = j <= 10 ? j : 20 - j, z = rim[i], y = rimY[i], t = [[z, y], [z - 0.012, y - 0.03], [z - 0.05, y - 0.07], [z - 0.06, y - 0.16], [z - 0.07, 0.58], [z - 0.11, 0.52], [z - 0.13, 0.48], [z - 0.14, 0.36], [z - 0.17, 0.31], [z * 0.4, 0.30], [0, 0.30]][k];
      return [xs[i], t[1], s * Math.max(0, t[0])];
    }, (q) => q[1] > 0.6 ? [0.028, 0.027, 0.027] : BLACK, 0.12);
    grid(D, 6, 12, (i, j) => { const z = -0.5 + j / 12, y1 = topY(-0.605, z) - 0.01; return [-0.602 + 0.06 * (1 - i / 6), 0.3 + (y1 - 0.3) * i / 6, z]; }, SEAT, 0.08);
    tube(D, path([[-0.30, 0.42, 0, 0.09], [0.0, 0.46, 0, 0.09], [0.25, 0.56, 0, 0.10], [0.42, 0.66, 0, 0.10]], 14), BLACK, 0.2, 16); // centre tunnel
    grid(D, 10, 30, (i, j) => { // dash: a padded roll, higher in front of the driver
      const z = -0.70 + 1.4 * j / 30, a = -0.5 + i / 10 * 2.9, hump = 0.045 * Math.exp(-(((z - ZD) / 0.17) ** 2)), arc = 0.10 * (z / 0.7) ** 2;
      return [0.47 - arc + 0.16 * -Math.cos(a), 0.715 + (0.085 + hump) * Math.sin(a), z];
    }, SEAT, 0.12);
    for (const s of [-1, 1]) { // bucket seats
      const prof = path([[0.02, 0.40], [-0.02, 0.455], [-0.20, 0.44], [-0.38, 0.405], [-0.455, 0.46], [-0.50, 0.62], [-0.535, 0.80], [-0.55, 0.92], [-0.56, 1.0], [-0.57, 1.035], [-0.60, 1.03]], 34), nv = 16;
      grid(D, 34, nv, (i, j) => {
        const p = prof[i], q = prof[Math.min(i + 1, 34)], r = prof[Math.max(i - 1, 0)], d = Math.hypot(q[0] - r[0], q[1] - r[1]) || 1, n = [-(q[1] - r[1]) / -d, (q[0] - r[0]) / -d];
        const u = i / 34, v = j / nv * 2 - 1, hw = u < 0.62 ? 0.225 : 0.225 - 0.115 * Math.min(1, (u - 0.62) / 0.22), bol = 0.075 * Math.pow(Math.abs(v), 3.2) * (u > 0.03 && u < 0.8 ? 1 : 0.2), rib = 0.004 * Math.cos(u * 90) * (Math.abs(v) < 0.6 ? 1 : 0);
        return [p[0] + n[0] * (bol + rib), p[1] + n[1] * (bol + rib), s * 0.36 + v * hw];
      }, (q, i, j) => Math.abs(j / nv * 2 - 1) > 0.62 ? [0.022, 0.021, 0.021] : [0.038, 0.036, 0.035], 0.14);
      grid(D, 1, 1, (i, j) => [-0.56 - 0.03 * i, i ? 1.0 : 0.4, s * 0.36 + (j ? 0.14 : -0.14)], SEAT, 0.05);
    }
    { // steering wheel, tilted to the driver
      const c = [0.16, 0.775, ZD], R = 0.17, tl = 0.42, u = [Math.sin(tl), Math.cos(tl), 0], ring = [];
      for (let i = 0; i <= 40; i++) { const f = i / 40 * 2 * Math.PI; ring.push([c[0] + u[0] * Math.cos(f) * R, c[1] + u[1] * Math.cos(f) * R, c[2] + Math.sin(f) * R, 0.0155]); }
      tube(D, ring, SEAT, 0.3, 10);
      for (const f of [1.75, -1.75, 3.14]) tube(D, [[...c, 0.016], [c[0] + u[0] * Math.cos(f) * R, c[1] + u[1] * Math.cos(f) * R, c[2] + Math.sin(f) * R, 0.011]], [0.1, 0.1, 0.11], 0.5, 8);
      ball(D, c, [0.035, 0.05, 0.055], SEAT, 0.3, 16);
      tube(D, [[...c, 0.025], [0.38, 0.68, ZD, 0.03]], BLACK, 0.2, 10);
    }

    // ---- windscreen, roll hoop, mirrors ----
    const NV = 20, base = [], head = [];
    for (let j = 0; j <= NV; j++) { const v = j / NV * 2 - 1, z = 0.70 * v, x = 0.655 - 0.20 * v * v; base.push([x, topY(x, z) + 0.004, z]); head.push([0.10 - 0.05 * v * v, 1.115 - 0.022 * v * v, 0.565 * v]); }
    const scr = (i, j, n) => { const t = i / n, b = base[j], h = head[j], k = 4 * t * (1 - t) * 0.022; return [b[0] + (h[0] - b[0]) * t + k * 0.6, b[1] + (h[1] - b[1]) * t + k, b[2] + (h[2] - b[2]) * t]; };
    grid(G, 10, NV, (i, j) => scr(i, j, 10), [1, 1, 1], 1);
    tube(D, head.map((q) => [...q, 0.019]), BLACK, 0.35, 10);
    tube(D, base.map((q) => [...q, 0.011]), [0.012, 0.012, 0.012], 0.15, 8);
    for (const j of [0, NV]) tube(D, Array.from({ length: 9 }, (_, i) => [...scr(i, j, 8), 0.021 - 0.003 * i / 8]), BLACK, 0.35, 10);
    ball(D, [0.17, 1.055, 0], [0.018, 0.028, 0.10], BLACK, 0.4, 16, { sq: 0.7 });
    { // the hoop follows the body's own arch behind the seats
      const h = []; const s = section(-0.60).filter((q) => q[1] > 0.975);
      for (const q of s) h.push([-0.60, q[1] + 0.012, q[0], 0.03]);
      const n = h.length; for (let i = n - 2; i >= 0; i--) h.push([-0.60, h[i][1], -h[i][2], 0.03]);
      tube(D, h, BLACK, 0.3, 12);
    }
    for (const s of [-1, 1]) {
      const y = topY(0.46, 0.80);
      tube(D, path([[0.46, y - 0.01, s * 0.80, 0.014], [0.455, y + 0.05, s * 0.85, 0.012], [0.45, y + 0.075, s * 0.89, 0.012]], 6), BLACK, 0.3, 8);
      ball(B, [0.455, y + 0.095, s * 0.945], [0.055, 0.045, 0.085], [1, 1, 1], 0.3, 20, { kind: K.body, sq: 0.85 });
      grid(D, 1, 1, (i, j) => [0.402, y + 0.065 + 0.06 * i, s * (0.885 + 0.12 * j)], [0.10, 0.11, 0.12], 1.2);
    }

    // ---- the figure ----
    const HX = -0.40;
    const tor = path([[0.44, 0.13, 0.17, 0.02], [0.56, 0.125, 0.16, 0], [0.70, 0.13, 0.175, -0.01], [0.83, 0.125, 0.20, -0.015], [0.90, 0.10, 0.20, -0.02], [0.95, 0.075, 0.13, -0.02], [0.985, 0.068, 0.075, -0.015], [1.01, 0.07, 0.075, -0.01]], 28);
    grid(D, 28, 28, (i, j) => { const q = tor[i], f = j / 28 * 2 * Math.PI, g = (x) => Math.sign(x) * Math.pow(Math.abs(x), 0.85); return [HX + q[3] + q[1] * g(Math.cos(f)), q[0], ZD + q[2] * g(Math.sin(f))]; },
      (q) => Math.abs(q[2] - ZD) > 0.145 && q[1] < 0.80 ? PATCH : q[1] > 0.965 ? [0.05, 0.05, 0.055] : SUIT, 0.10, { wrap: true });
    ball(D, [HX - 0.005, 1.10, ZD], [0.142, 0.142, 0.122], [1, 1, 1], 0.5, 40, { kind: K.helmet });
    const limb = (pts, n) => tube(D, path(pts, n), (q, i) => SUIT, 0.10, 16);
    // left arm along the top of the door, right hand on the wheel
    const dy = topY(-0.10, 0.755);
    limb([[HX - 0.01, 0.885, ZD - 0.175, 0.066], [HX + 0.06, 0.90, ZD - 0.27, 0.060], [-0.20, dy + 0.055, -0.735, 0.052], [-0.06, dy + 0.047, -0.765, 0.045], [0.06, dy + 0.040, -0.775, 0.036]], 20);
    ball(D, [0.105, dy + 0.034, -0.775], [0.062, 0.026, 0.040], PATCH, 0.15, 18);
    limb([[HX - 0.01, 0.885, ZD + 0.175, 0.066], [HX + 0.07, 0.80, ZD + 0.235, 0.060], [-0.17, 0.715, ZD + 0.235, 0.052], [-0.02, 0.76, ZD + 0.20, 0.044], [0.09, 0.82, ZD + 0.165, 0.036]], 20);
    ball(D, [0.135, 0.84, ZD + 0.145], [0.045, 0.045, 0.034], PATCH, 0.15, 18);
    for (const s of [-1, 1]) {
      limb([[HX + 0.05, 0.50, ZD + s * 0.085, 0.082], [-0.12, 0.555, ZD + s * 0.10, 0.075], [0.08, 0.585, ZD + s * 0.11, 0.062], [0.22, 0.52, ZD + s * 0.11, 0.055], [0.40, 0.39, ZD + s * 0.10, 0.048]], 22);
      tube(D, [[HX + 0.03, 0.915, ZD + s * 0.10, 0.012], [HX + 0.115, 0.80, ZD + s * 0.095, 0.012], [HX + 0.125, 0.62, ZD + s * 0.09, 0.012]], [0.07, 0.07, 0.075], 0.1, 6); // harness
    }
    return [B, D, G];
  };

  const geometry = (parts) => {
    const g = new BufferGeometry(), o = { p: [], n: [], c: [], s: [], k: [], i: [] };
    for (const M of parts) { const b = o.p.length / 3; for (const k of ["p", "n", "c", "s", "k"]) for (const v of M[k]) o[k].push(v); for (const v of M.i) o.i.push(v + b); }
    for (const [name, k, n] of [["position", "p", 3], ["normal", "n", 3], ["aCol", "c", 3], ["aSpec", "s", 1], ["aKind", "k", 1]]) g.setAttribute(name, new Float32BufferAttribute(o[k], n));
    g.setIndex(o.i);
    g.computeBoundingSphere();
    return g;
  };
  let mats = null; // shared by every copy and listed in `materials` once (log depth)
  const getMats = () => {
    if (mats) return mats;
    const sun = { value: new Vector3(1, 0.3, 0.2).normalize() };
    const mk = (glass) => {
      const m = new ShaderMaterial({
        uniforms: { uSunM: sun, uGlass: { value: glass ? 1 : 0 }, logDepthBufFC: { value: 1 } },
        vertexShader: VERT, fragmentShader: FRAG, side: DoubleSide, transparent: glass, depthWrite: !glass
      });
      m.userData.shared = true;
      materials.push(m);
      return m;
    };
    return mats = { body: mk(false), glass: mk(true), sun };
  };
  return function buildRoadsterModel() {
    const m = getMats(), [B, D, G] = build(), group = new Group();
    const body = new Mesh(geometry([B, D]), m.body), glass = new Mesh(geometry([G]), m.glass);
    group.name = "roadster-model";
    glass.renderOrder = 2;
    group.add(body, glass);
    group.userData.sunL = m.sun;
    return group;
  };
})();
