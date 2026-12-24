  // Science view (Dec 2026): Jupiter's magnetic field, its radiation belts and
  // Io's plasma ring, and Ganymede's own magnetic bubble. Off until switched
  // on (the "Magnetic field" button, or the setting showfields).
  // Field lines: data/jupiter_field.json (JRM33 from Juno, plus the
  // magnetodisc; built by solar-wallpaper-builds/field-src/build_field.js).
  // They turn with the planet; the lines through Io, Europa and Ganymede
  // follow the moons' real positions. Ganymede's lines are worked out here:
  // its measured dipole added to Jupiter's field where the moon is now.
  // The glow is a model to scale, not a live measurement.
  let MAG_RJ = 71492;
  // Ganymede's dipole, nT (Weber et al. 2022, Juno and Galileo): g10, g11, h11.
  let MAG_GAN = [-716.4, 56, 27];
  let MAG_JUP = ["jupiter", "io", "europa", "ganymede", "callisto"];
  let MAG_BODIES = [...MAG_JUP, "mercury", "earth", "mars", "saturn", "uranus", "neptune"];
  let MAG_FRAG = `
precision highp float;
uniform vec3 uCam; // in Jupiter's own frame, in planet radii
uniform vec3 uDip; // north end of the magnetic axis
uniform vec3 uTor; // axis of Io's plasma ring
uniform vec4 uMoon; // the moon being looked at (centre, radius): it hides the glow
uniform float uSteps;
varying vec3 vP;
${LOG_FRAG}
float hsh(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 ball(vec3 o, vec3 d, float r) {
  float b = dot(o, d), c = dot(o, o) - r * r, h = b * b - c;
  if (h < 0.0) return vec2(1.0, 0.0);
  h = sqrt(h);
  return vec2(max(-b - h, 0.0), -b + h);
}
float g2(float x) { return exp(-x * x); }
void main() {
  vec3 rd = normalize(vP - uCam);
  // Where the planet itself (flattened) stops the view.
  vec3 k = vec3(1.0, 1.0 / 0.93513, 1.0);
  vec3 o = uCam * k, d = rd * k;
  float A = dot(d, d), B = dot(o, d), C = dot(o, o) - 1.0, D = B * B - A * C, stop = 1e9;
  if (D > 0.0) { float t = (-B - sqrt(D)) / A; if (t > 0.0) stop = t; }
  if (uMoon.w > 0.0) {
    vec2 mh = ball(uCam - uMoon.xyz, rd, uMoon.w);
    if (mh.y > mh.x) stop = min(stop, mh.x);
  }
  float j = hsh(gl_FragCoord.xy);
  vec3 col = vec3(0.0);
  // The belts: electrons near light speed, flattest and densest about half a
  // radius above the clouds, with fainter horns toward the poles.
  vec2 s = ball(uCam, rd, 4.2);
  s.y = min(s.y, stop);
  if (s.y > s.x) {
    float dt = (s.y - s.x) / uSteps, sum = 0.0;
    for (float i = 0.0; i < 48.0; i++) {
      if (i >= uSteps) break;
      vec3 p = uCam + rd * (s.x + (i + j) * dt);
      float r = length(p), sl = dot(p, uDip) / r, c2 = max(1.0 - sl * sl, 0.02), L = r / c2, la = asin(clamp(abs(sl), 0.0, 1.0));
      sum += g2((L - 1.55) / (L < 1.55 ? 0.3 : 0.75)) * g2(la / 0.34) + 0.32 * g2((L - 2.4) / 0.45) * g2((la - 0.62) / 0.2);
    }
    col += vec3(0.30, 0.42, 1.0) * (1.0 - exp(-sum * dt * 0.34)) * 0.62;
  }
  // Io's plasma ring: sulphur and oxygen from the volcanoes, on the plane
  // where the planet's spin flings them (between spin and magnetic equator).
  s = ball(uCam, rd, 8.2);
  float zo = dot(uCam, uTor), zd = dot(rd, uTor);
  zd = abs(zd) < 1e-5 ? 1e-5 : zd;
  float a = (-2.2 - zo) / zd, b = (2.2 - zo) / zd;
  s = vec2(max(s.x, min(a, b)), min(min(s.y, stop), max(a, b)));
  if (s.y > s.x) {
    float dt = (s.y - s.x) / uSteps, sum = 0.0;
    for (float i = 0.0; i < 48.0; i++) {
      if (i >= uSteps) break;
      vec3 p = uCam + rd * (s.x + (i + j) * dt);
      float z = dot(p, uTor), rh = length(p - uTor * z);
      sum += 0.6 * g2((rh - 5.9) / (rh < 5.9 ? 0.3 : 0.9)) * g2(z / 1.0) + 0.8 * g2((rh - 5.7) / 0.16) * g2(z / 0.6) + 0.35 * g2((rh - 5.23) / 0.2) * g2(z / 0.25);
    }
    col += vec3(1.0, 0.52, 0.2) * (1.0 - exp(-sum * dt * 0.2)) * 0.6;
  }
  col += (j - 0.5) / 255.0;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
  logFrag();
}`;
  // Two extra points in each step, on a smooth curve through the saved ones.
  let magSmooth = function magSmooth(P) {
    const out = [], n = P.length;
    for (let i = 0; i < n - 1; i++) {
      const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(n - 1, i + 2)];
      for (let k = 0; k < 3; k++) {
        const t = k / 3;
        out.push(b.map((v, j) => v + 0.5 * t * (c[j] - a[j] + t * (2 * a[j] - 5 * v + 4 * c[j] - d[j] + t * (3 * (v - c[j]) + d[j] - a[j])))));
      }
    }
    out.push(P[n - 1]);
    return out;
  };
  let magBox = function magBox(E) {
    const box = new BufferGeometry(), P = [];
    for (let i = 0; i < 8; i++) P.push(i & 1 ? E : -E, i & 2 ? E : -E, i & 4 ? E : -E);
    box.setAttribute("position", new Float32BufferAttribute(P, 3));
    box.setIndex([0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5]);
    return box;
  };
  let MagField = {
    data: null, on: false, _tubeAt: {}, _ganAt: null,
    init(S) {
      this.S = S;
      // Loaded the first time it is switched on.
      this.jup = new Group();
      this.gan = new Group();
      for (const g of [this.jup, this.gan]) {
        g.matrixAutoUpdate = false;
        g.visible = false;
        S.world.add(g);
      }
    },
    async _load() {
      if (this._busy) return;
      this._busy = true;
      try {
        const r = await fetch("data/jupiter_field.json?v=140");
        if (!r.ok) throw new Error("Jupiter's field lines did not load");
        const D = await r.json();
        const paths = [], SH = [["inner", 3, 0.75], ["io", 3, 0.6], ["europa", 3, 0.45], ["ganymede", 3, 0.4]];
        for (const [k, step, a] of SH) {
          for (let i = 0; i < 36; i += step) paths.push({ pts: magSmooth(D.shells[k][i]), color: [0.45, 0.66, 1], alpha: () => a });
        }
        this.lines = makePathMesh(paths, 1.6, 0.5, [3e4, 2e5]);
        this.tubes = makePathMesh([{ pts: D.shells.io[0], color: [1, 0.8, 0.35] }], 2.4, 0.85, [3e3, 4e4]);
        const m = new ShaderMaterial({
          uniforms: { uCam: { value: new Vector3() }, uDip: { value: new Vector3() }, uTor: { value: new Vector3() }, uMoon: { value: new Vector4() }, uSteps: { value: 32 }, logDepthBufFC: { value: 1 } },
          vertexShader: `varying vec3 vP;\n${LOG_VERT}\nvoid main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); logVert(); }`,
          fragmentShader: MAG_FRAG, transparent: true, depthWrite: false, depthTest: false, side: BackSide, blending: AdditiveBlending
        });
        materials.push(m);
        // A plain box round it all; the shader finds the shapes inside.
        this.glow = new Mesh(magBox(8.4), m);
        this.glow.frustumCulled = false;
        this.glow.renderOrder = 4;
        this.lines.renderOrder = this.tubes.renderOrder = 5;
        // JRM33's dipole: 10.25 degrees from the pole, toward 163.6 E.
        const ax = (deg) => {
          const t = deg * Math.PI / 180, o = 163.6 * Math.PI / 180;
          return new Vector3(Math.sin(t) * Math.cos(o), Math.cos(t), -Math.sin(t) * Math.sin(o));
        };
        m.uniforms.uDip.value.copy(ax(10.25));
        // The spin pulls the ring a third of the way back to the equator.
        m.uniforms.uTor.value.copy(ax(10.25 * 2 / 3));
        this.jup.add(this.glow, this.lines, this.tubes);
        this.ganLines = makePathMesh([{ pts: [[0, 0, 0], [0, 0, 1]], color: [1, 1, 1] }], 1.8, 0.7, [300, 2500]);
        this.ganLines.renderOrder = 5;
        this.gan.add(this.ganLines);
        this.data = D;
      } catch (err) {
        note(err);
        setTimeout(() => { this._busy = false; }, 6e4);
      }
    },
    // The moon's longitude on Jupiter now, degrees east (System III).
    _lon(key) {
      const J = planetBodies.jupiter, m = planetBodies[key];
      return m && m.placed ? J.latLonOfDir(m.pos.clone().sub(J.pos)).lon : null;
    },
    _tubes() {
      const D = this.data, want = [["io", [1, 0.8, 0.35]], ["europa", [0.75, 0.9, 1]], ["ganymede", [0.45, 1, 0.75]]];
      let stale = false;
      const at = {};
      for (const [k] of want) {
        at[k] = this._lon(k);
        const o = this._tubeAt[k];
        if (at[k] !== null && (o === void 0 || o === null || Math.abs((at[k] - o + 540) % 360 - 180) > 0.25)) stale = true;
      }
      if (!stale) return;
      this._tubeAt = at;
      this.ioPath = null;
      const paths = [];
      for (const [k, color] of want) {
        if (at[k] === null) continue;
        const x = (at[k] + 360) % 360 / 10, i = Math.floor(x) % 36, f = x - Math.floor(x);
        const a = D.shells[k][i], b = D.shells[k][(i + 1) % 36];
        paths.push({ pts: magSmooth(a.map((p, n) => p.map((v, c) => v + (b[n][c] - v) * f))), color });
        if (k === "io") this.ioPath = paths[paths.length - 1].pts;
      }
      this.tubes.setPaths(paths);
    },
    // Ganymede: its dipole plus Jupiter's field there, in units of its radius.
    _ganymede() {
      const G = planetBodies.ganymede, J = planetBodies.jupiter, lon = this._lon("ganymede");
      if (lon === null) return;
      if (this._ganAt !== null && Math.abs((lon - this._ganAt + 540) % 360 - 180) < 1.5) return;
      this._ganAt = lon;
      const x = (lon + 360) % 360 / 10, i = Math.floor(x) % 36, f = x - Math.floor(x);
      const T = this.data.ganymede, b = T[i].map((v, c) => v + (T[(i + 1) % 36][c] - v) * f);
      const north = new Vector3(0, 1, 0).applyMatrix3(J.rot);
      const out = G.pos.clone().sub(J.pos);
      out.addScaledVector(north, -out.dot(north)).normalize();
      const east = new Vector3().crossVectors(north, out);
      const B0 = new Vector3().addScaledVector(out, b[0]).addScaledVector(east, b[1]).addScaledVector(north, b[2]);
      const m = new Vector3(MAG_GAN[1], MAG_GAN[0], -MAG_GAN[2]).applyMatrix3(G.rot);
      const dir = (p, s, o) => {
        const r2 = p.lengthSq(), r = Math.sqrt(r2), q = 3 * m.dot(p) / (r2 * r2 * r), w = 1 / (r2 * r);
        o.set(q * p.x - w * m.x + B0.x, q * p.y - w * m.y + B0.y, q * p.z - w * m.z + B0.z);
        return o.multiplyScalar(s / Math.max(1e-6, o.length()));
      };
      const k1 = new Vector3(), k2 = new Vector3(), t = new Vector3();
      const trace = (p0) => {
        const p = p0.clone(), pts = [p.toArray()];
        const s = dir(p, 1, k1).dot(p) > 0 ? 1 : -1;
        for (let n = 0; n < 160; n++) {
          const h = 0.05 * p.length();
          dir(p, s, k1);
          dir(t.copy(p).addScaledVector(k1, h / 2), s, k2);
          p.addScaledVector(k2, h);
          const r = p.length();
          if (r < 1) {
            // Stop at the surface, on the line itself.
            const q = pts[pts.length - 1], rq = Math.hypot(q[0], q[1], q[2]), f2 = clamp2((rq - 1) / Math.max(1e-6, rq - r), 0, 1);
            pts.push([q[0] + (p.x - q[0]) * f2, q[1] + (p.y - q[1]) * f2, q[2] + (p.z - q[2]) * f2]);
            return { pts, closed: true };
          }
          pts.push(p.toArray());
          if (r > 5) break;
        }
        return { pts, closed: false };
      };
      const up = m.clone().normalize().negate(); // its northward magnetic axis
      const e1 = new Vector3().crossVectors(up, out).normalize(), e2 = new Vector3().crossVectors(up, e1);
      const paths = [];
      for (const la of [22, 32, 41, 49, 60, 74, -60, -74, -49]) {
        const c = Math.cos(la * Math.PI / 180), s = Math.sin(la * Math.PI / 180);
        for (let n = 0; n < 12; n++) {
          const o = n * Math.PI / 6;
          const L = trace(new Vector3().addScaledVector(up, s).addScaledVector(e1, c * Math.cos(o)).addScaledVector(e2, c * Math.sin(o)));
          // From the south only the open ones: the closed are already drawn.
          if (la < 0 && L.closed) continue;
          paths.push(L.closed ? { pts: L.pts, color: [0.45, 1, 0.75], alpha: () => 0.85 } : { pts: L.pts, color: [0.5, 0.68, 1], alpha: (j, N) => 0.7 * (1 - j / N) });
        }
      }
      this.ganPaths = paths;
      this.ganLines.setPaths(paths);
    },
    update(sky2, settings, camera2, rig2) {
      const body = rig2 && rig2.body, J = planetBodies.jupiter, G = planetBodies.ganymede;
      const on = !!settings.showFields && MAG_JUP.includes(body) && J && J.placed;
      this.jup.visible = this.gan.visible = false;
      if (!on) return;
      if (!this.data) {
        this._load();
        return;
      }
      const place = (g, pb, s) => {
        const r = pb.rot.elements, p = pb.pos;
        if (g === this.gan) g.matrix.makeScale(s, s, s);
        else g.matrix.set(r[0] * s, r[3] * s, r[6] * s, 0, r[1] * s, r[4] * s, r[7] * s, 0, r[2] * s, r[5] * s, r[8] * s, 0, 0, 0, 0, 1);
        g.matrix.setPosition(p.x, p.y, p.z);
        g.matrixWorldNeedsUpdate = true;
      };
      this.jup.visible = true;
      place(this.jup, J, MAG_RJ);
      this._tubes();
      const u = this.glow.material.uniforms;
      u.uCam.value.copy(camera2.position).sub(J.pos).applyMatrix3(J.rot.clone().transpose()).multiplyScalar(1 / MAG_RJ);
      u.uSteps.value = [16, 24, 32, 44][clamp2(settings.quality | 0, 0, 3)];
      const M = body !== "jupiter" && planetBodies[body];
      if (M && M.placed) {
        const c = M.pos.clone().sub(J.pos).applyMatrix3(J.rot.clone().transpose()).multiplyScalar(1 / MAG_RJ);
        u.uMoon.value.set(c.x, c.y, c.z, M.cfg.R / MAG_RJ);
      } else u.uMoon.value.w = 0;
      // At Ganymede only its own bubble is drawn, or the lines would tangle.
      this.lines.visible = this.tubes.visible = body !== "ganymede";
      if (body === "ganymede" && G && G.placed) {
        this.gan.visible = true;
        this._ganymede();
        place(this.gan, G, G.cfg.R);
      }
    },
    // The line at the bottom of the screen.
    note(body) {
      if (state.showFields && FIELD_CFG[body]) return PlanetFields.note(body);
      if (!state.showFields || !this.data) return null;
      if (body === "ganymede") return "Ganymede's own magnetic field (green), a bubble inside Jupiter's. Worked out for right now from Juno and Galileo measurements";
      if (!MAG_JUP.includes(body)) return null;
      return "Jupiter's magnetic field, measured by Juno. Blue glow: radiation belts. Orange: gas from Io's volcanoes. Glows are models, to scale";
    }
  };
  SB_INIT.push((S) => MagField.init(S));
  SB_UPDATE.push((sky2, settings, camera2, rig2) => MagField.update(sky2, settings, camera2, rig2));

  // The other planets' fields (Dec 2026): Mercury, Earth, Mars, Saturn, Uranus
  // and Neptune. Lines: data/planet_fields.json (built by
  // solar-wallpaper-builds/field-src/build_planets.js; sources in CREDITS.md).
  // Earth's outer cage is where the solar wind stops the field, worked out
  // from the wind measured right now (Shue et al. 1998); without a fresh
  // measurement it is not drawn. Its belts are a model glow, to scale.
  // zoom: [step back if closer than, to], km.
  let FIELD_CFG = {
    mercury: { R: 2439.7, zoom: [6e3, 9e3] },
    earth: { R: 6378.137, zoom: [6e4, 9.5e4] },
    mars: { R: 3389.5, zoom: [2.5e3, 6e3] },
    saturn: { R: 60268, zoom: [5e5, 9e5] },
    uranus: { R: 25559, zoom: [2e5, 3.4e5] },
    neptune: { R: 24764, zoom: [2e5, 3.4e5] }
  };
  // How far east (degrees) the measured longitudes sit in the app's frame.
  // They are Voyager 2's: it was over 302 W of Uranus at 18:00 UT on 24 Jan
  // 1986, and 167.7 W of Neptune at 03:56 on 25 Aug 1989.
  // Uranus: carried to today with the spin timed from its aurora by Hubble,
  // 17.247864 h (Lamy et al. 2025), good to about 5 degrees.
  // Neptune: with Voyager's 16.11 h, which has long since lost count of the
  // turns: the tilt is right, the side it leans to today is not known.
  let fieldShift = function fieldShift(key, date) {
    const d = (date.getTime() - Date.UTC(2000, 0, 1, 12)) / 864e5;
    if (key === "uranus") return -134.13 + (501.1600928 - 8640 / 17.247864) * (d + 5089.75);
    if (key === "neptune") return 12.32 + 253.18 - 249.978 + (536.3128492 - 541.1397757) * d;
    return 0;
  };
  // The newest records of a long NOAA list, without the rest of its 2 MB.
  let swpcHead = async function swpcHead(path, bytes) {
    const ctl = new AbortController();
    const r = await fetch(SWPC + path, { cache: "no-store", signal: ctl.signal });
    if (!r.ok) throw new Error("Solar wind: " + r.status);
    const rd = r.body.getReader(), dec = new TextDecoder();
    let s = "";
    while (s.length < bytes) {
      const { done, value } = await rd.read();
      if (done) break;
      s += dec.decode(value, { stream: true });
    }
    ctl.abort();
    const end = s.lastIndexOf("}");
    return JSON.parse(s.slice(0, end + 1).replace(/^\s*\[?/, "[") + "]");
  };
  let FIELD_GLOW_FRAG = `
precision highp float;
uniform vec3 uCam; // in Earth's own frame, in Earth radii
uniform vec3 uDip; // north end of the magnetic axis
uniform float uSteps;
varying vec3 vP;
${LOG_FRAG}
float hsh(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float g2(float x) { return exp(-x * x); }
void main() {
  vec3 rd = normalize(vP - uCam);
  float b = dot(uCam, rd), cc = dot(uCam, uCam), h = b * b - cc + 49.0, j = hsh(gl_FragCoord.xy);
  vec3 col = vec3(0.0);
  if (h > 0.0) {
    h = sqrt(h);
    float t0 = max(-b - h, 0.0), t1 = -b + h, e = b * b - cc + 1.0;
    if (e > 0.0 && -b - sqrt(e) > 0.0) t1 = min(t1, -b - sqrt(e));
    float dt = (t1 - t0) / uSteps, si = 0.0, so = 0.0;
    for (float i = 0.0; i < 48.0; i++) {
      if (i >= uSteps || dt <= 0.0) break;
      vec3 p = uCam + rd * (t0 + (i + j) * dt);
      float r = length(p), sl = dot(p, uDip) / r, L = r / max(1.0 - sl * sl, 0.02), la = asin(clamp(abs(sl), 0.0, 1.0));
      si += g2((L - 1.6) / (L < 1.6 ? 0.25 : 0.5)) * g2(la / 0.4);
      so += g2((L - 4.6) / (L < 4.6 ? 1.0 : 1.3)) * g2(la / 0.6);
    }
    col = vec3(1.0, 0.45, 0.35) * (1.0 - exp(-si * dt * 0.5)) * 0.32 + vec3(0.28, 0.45, 1.0) * (1.0 - exp(-so * dt * 0.16)) * 0.34;
  }
  col += (j - 0.5) / 255.0;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
  logFrag();
}`;
  let PlanetFields = {
    data: null, wind: null, edge: null, _g: {},
    init(S) {
      this.world = S.world;
    },
    async _load() {
      if (this._busy) return;
      this._busy = true;
      try {
        const r = await fetch("data/planet_fields.json?v=142");
        if (!r.ok) throw new Error("The planets' field lines did not load");
        this.data = await r.json();
      } catch (err) {
        note(err);
        setTimeout(() => { this._busy = false; }, 6e4);
      }
    },
    // The solar wind at L1 over the last ten minutes, every five.
    async _wind() {
      if (this._windAt && Date.now() - this._windAt < 3e5) return;
      this._windAt = Date.now();
      try {
        const [w, m] = await Promise.all([swpcHead("/json/rtsw/rtsw_wind_1m.json", 24e3), swpcHead("/json/rtsw/rtsw_mag_1m.json", 24e3)]);
        const mid = (rows, k) => {
          const v = rows.filter((x) => x.active && Number.isFinite(x[k]) && Date.now() - Date.parse(x.time_tag + "Z") < 18e5).slice(0, 10).map((x) => x[k]).sort((a, b) => a - b);
          return v.length ? v[v.length >> 1] : null;
        };
        const v = mid(w, "proton_speed"), n = mid(w, "proton_density"), bz = mid(m, "bz_gsm");
        this.wind = v && n && bz !== null ? { v, n, bz, at: Date.now() } : null;
      } catch (err) {
        if (this.wind && Date.now() - this.wind.at > 18e5) this.wind = null;
      }
      this.edge = null;
      if (!this.wind) return;
      const W = this.wind, P = 1.6726e-6 * W.n * W.v * W.v;
      this.edge = {
        r0: (10.22 + 1.29 * Math.tanh(0.184 * (W.bz + 8.14))) * Math.pow(P, -1 / 6.6),
        al: (0.58 - 0.007 * W.bz) * (1 + 0.024 * Math.log(P))
      };
      const c = this._g.earth && this._g.earth.cage;
      if (c) c.setPaths(this._cage(this.edge.r0, this.edge.al, 24));
    },
    // A cage on the surface r = r0 (2 / (1 + cos t))^al, the Sun along +x.
    _cage(r0, al, far) {
      const at = (t, o) => {
        const r = r0 * Math.pow(2 / (1 + Math.cos(t)), al);
        return [r * Math.cos(t), r * Math.sin(t) * Math.cos(o), r * Math.sin(t) * Math.sin(o)];
      };
      let end = 0.1;
      while (end < 2.7 && at(end, 0)[0] > -far) end += 0.02;
      const color = [1, 0.62, 0.36], out = [];
      for (let k = 0; k < 12; k++) {
        const pts = [];
        for (let i = 0; i <= 48; i++) pts.push(at(end * i / 48, k * Math.PI / 6));
        out.push({ pts, color, alpha: (j, N) => 0.9 * (1 - j / N) });
      }
      for (let t = 0.35; t < end; t += 0.35) {
        const pts = [];
        for (let i = 0; i <= 72; i++) pts.push(at(t, i * Math.PI / 36));
        out.push({ pts, color, alpha: () => 0.9 * (1 - t / end) });
      }
      return out;
    },
    _build(key) {
      const D = this.data[key], R = FIELD_CFG[key].R, g = new Group(), paths = [];
      g.matrixAutoUpdate = false;
      if (D.loops) for (const l of D.loops) paths.push({ pts: magSmooth(l), color: [0.5, 0.85, 1], alpha: () => 0.8 });
      else {
        D.shells.forEach((L, i) => {
          for (const l of L) paths.push({ pts: magSmooth(l), color: [0.45, 0.66, 1], alpha: () => [0.85, 0.7, 0.55, 0.45][i] });
        });
        for (const l of D.open) paths.push({ pts: magSmooth(l), color: [0.5, 0.68, 1], alpha: (j, N) => 0.6 * (1 - j / N) });
        // The magnetic axis, sticking out at both ends.
        for (const s of [1, -1]) paths.push({ pts: [1, 1.2, 1.4, 1.6, 1.8].map((k) => D.axis.map((v) => v * k * s)), color: [1, 0.8, 0.35], alpha: (j, N) => 1 - 0.8 * j / N });
      }
      g.lines = makePathMesh(paths, 1.6, 0.55, [R * 0.02, R * 0.25]);
      g.lines.renderOrder = 5;
      g.add(g.lines);
      if (key === "earth" || key === "mercury") {
        // Mercury's: its average edge (Winslow et al. 2013), no wind monitor there.
        g.cage = makePathMesh(key === "mercury" ? this._cage(1.45, 0.5, 5) : this.edge ? this._cage(this.edge.r0, this.edge.al, 24) : [{ pts: [[0, 0, 0], [0, 0, 1]], color: [0, 0, 0] }], 1.6, 0.3, [R * 0.1, R]);
        g.cage.renderOrder = 5;
        g.cage.visible = false; // until update() has an edge for it
        g.cage.matrixAutoUpdate = false;
        this.world.add(g.cage);
      }
      if (key === "earth") {
        const m = new ShaderMaterial({
          uniforms: { uCam: { value: new Vector3() }, uDip: { value: new Vector3(...D.axis) }, uSteps: { value: 32 }, logDepthBufFC: { value: 1 } },
          vertexShader: `varying vec3 vP;\n${LOG_VERT}\nvoid main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); logVert(); }`,
          fragmentShader: FIELD_GLOW_FRAG, transparent: true, depthWrite: false, depthTest: false, side: BackSide, blending: AdditiveBlending
        });
        materials.push(m);
        g.glow = new Mesh(magBox(7.2), m);
        g.glow.frustumCulled = false;
        g.glow.renderOrder = 4;
        g.add(g.glow);
      }
      this.world.add(g);
      return this._g[key] = g;
    },
    update(sky2, settings, camera2, rig2) {
      for (const k in this._g) {
        this._g[k].visible = false;
        if (this._g[k].cage) this._g[k].cage.visible = false;
      }
      const key = rig2 && rig2.body, C = FIELD_CFG[key];
      if (!settings.showFields || !C) return;
      const E = key === "earth", pb = !E && planetBodies[key];
      if (!E && !(pb && pb.placed)) return;
      if (!this.data) {
        this._load();
        return;
      }
      if (E) this._wind();
      const g = this._g[key] || this._build(key);
      g.visible = true;
      if (E) {
        earth.group.updateMatrixWorld();
        g.matrix.copy(earth.group.matrixWorld);
      } else {
        const r = pb.rot.elements;
        g.matrix.set(r[0], r[3], r[6], 0, r[1], r[4], r[7], 0, r[2], r[5], r[8], 0, 0, 0, 0, 1);
        const a = fieldShift(key, sky2.date) % 360 * Math.PI / 180;
        if (a) g.matrix.multiply(new Matrix4().makeRotationY(a));
        g.matrix.setPosition(pb.pos.x, pb.pos.y, pb.pos.z);
      }
      if (g.glow) {
        const u = g.glow.material.uniforms;
        u.uCam.value.copy(camera2.position).applyMatrix4(g.matrix.clone().invert()).multiplyScalar(1 / C.R);
        u.uSteps.value = [16, 24, 32, 44][clamp2(settings.quality | 0, 0, 3)];
      }
      g.matrix.scale(new Vector3(C.R, C.R, C.R));
      g.matrixWorldNeedsUpdate = true;
      // The cage follows the Sun, not the turning planet. The live one only
      // while the clock shows now.
      if (g.cage && (E ? this.edge && Math.abs(sky2.date.getTime() - Date.now()) < 36e5 : true)) {
        const at = E ? new Vector3() : pb.pos.clone();
        const x = sky2.sunDir.clone().multiplyScalar(sky2.sunDistKm).sub(at).normalize();
        const up = new Vector3(0, 1, 0).applyMatrix4(new Matrix4().extractRotation(g.matrix));
        const z = new Vector3().crossVectors(x, up).normalize(), y = new Vector3().crossVectors(z, x);
        // Mercury's field is centred 0.2 radii north of its middle.
        if (!E) at.addScaledVector(up, 0.196 * C.R);
        g.cage.matrix.makeBasis(x, y, z).scale(new Vector3(C.R, C.R, C.R)).setPosition(at.x, at.y, at.z);
        g.cage.matrixWorldNeedsUpdate = true;
        g.cage.visible = true;
      }
    },
    note(body) {
      if (!this.data || !FIELD_CFG[body]) return null;
      const g = this._g.earth;
      return {
        mercury: "Mercury's weak magnetic field, measured by MESSENGER. Orange: its average edge against the solar wind",
        earth: this.edge && g && g.cage && g.cage.visible ? `Earth's magnetic field and radiation belts (glow: a model). Orange: the edge where the solar wind stops it, ${Math.round(this.edge.r0)} Earth radii out right now` : "Earth's magnetic field and radiation belts (glow: a model)",
        mars: "Mars lost its global magnetic field long ago. These loops come from magnetized rock in its old crust, measured by Mars Global Surveyor and MAVEN",
        saturn: "Saturn's magnetic field, measured by Cassini. It lines up almost exactly with the planet's spin",
        uranus: "Uranus's tilted magnetic field, measured by Voyager 2 and turned to today with Hubble's timing of its spin. Gold: magnetic axis",
        neptune: "Neptune's tilted magnetic field, measured by Voyager 2 in 1989. Which way it leans today isn't known. Gold: magnetic axis"
      }[body];
    }
  };
  SB_INIT.push((S) => PlanetFields.init(S));
  SB_UPDATE.push((sky2, settings, camera2, rig2) => PlanetFields.update(sky2, settings, camera2, rig2));

  // Small names on the parts of the field being shown. Each sits on a real
  // point of the drawing, where the name is clear of the panels, the planet and
  // the other names, and keeps that point for as long as it stays clear.
  let FieldLabels = {
    _at: {},
    labels(camera2, tiered, w, h, layer) {
      const key = LINES.hiKey, cam = camera2.position;
      const J = planetBodies.jupiter, pb = planetBodies[key];
      const balls = [];
      if (key === "earth") balls.push([new Vector3(), 6378.137]);
      else if (pb) balls.push([pb.pos, pb.cfg.R]);
      if (MAG_JUP.includes(key) && key !== "jupiter" && J) balls.push([J.pos, MAG_RJ]);
      const seen = (p) => {
        const n = p.clone().project(camera2);
        if (n.z > 1 || Math.abs(n.x) > 0.85 || Math.abs(n.y) > 0.9) return false;
        const d = p.clone().sub(cam), len = d.length();
        d.divideScalar(len);
        return !balls.some(([c, r]) => {
          const o = c.clone().sub(cam), t = o.dot(d);
          return t > 0 && t < len && o.lengthSq() - t * t < r * r;
        });
      };
      // The planet's disc on the screen, in pixels.
      const discs = balls.map(([c, r]) => {
        const n = c.clone().project(camera2), d = cam.distanceTo(c);
        const px = h / 2 / Math.tan(camera2.fov * Math.PI / 360) * r / Math.sqrt(Math.max(1, d * d - r * r));
        return n.z > 1 ? [0, 0, 0] : [(n.x * 0.5 + 0.5) * w, (0.5 - n.y * 0.5) * h, px];
      });
      const taken = [];
      const boxOf = (p, wide) => {
        const n = p.clone().project(camera2), x = (n.x * 0.5 + 0.5) * w, y = (0.5 - n.y * 0.5) * h;
        return [x - 5, y - 9, x + 12 + wide, y + 9];
      };
      const clear = (b, strict) => b[2] < w && !taken.some((r) => b[0] < r[2] && b[2] > r[0] && b[1] < r[3] && b[3] > r[1])
        && !(typeof HudRects !== "undefined" && HudRects.hits(b, layer))
        && !(strict && discs.some(([x, y, r]) => Math.hypot(clamp2(x, b[0], b[2]) - x, clamp2(y, b[1], b[3]) - y) < r));
      const put = (id, text, cls, pts) => {
        const k = key + ":" + id, was = this._at[k];
        const name = tx(text), wide = Math.max(text.length * 6.8 + 8, [...name].reduce((a, c) => a + (c > "\u2E7F" ? 11.5 : 6.4), 0));
        const ok = (p, strict) => p && seen(p) && clear(boxOf(p, wide), strict);
        // First a spot off the planet's face, then any clear one.
        let i = -1;
        for (const strict of [true, false]) {
          i = ok(pts[was], strict) ? was : pts.findIndex((p) => ok(p, strict));
          if (i >= 0) break;
        }
        if (i < 0) return;
        this._at[k] = i;
        taken.push(boxOf(pts[i], wide));
        tiered.push({ key: "field:" + k, dir: pts[i].clone().sub(cam), text, cls: "body-label field-label " + cls, tier: 1, pri: 5e8 - tiered.length });
      };
      // In a ring round the axis, the two points at the sides of the view.
      const sides = (mat, axis, r) => {
        const c = new Vector3().setFromMatrixPosition(mat), a = axis.clone().transformDirection(mat);
        const s = new Vector3().crossVectors(a, cam.clone().sub(c)).normalize().multiplyScalar(r);
        return [c.clone().add(s), c.clone().sub(s)];
      };
      const g = PlanetFields._g[key];
      if (g && g.visible) {
        const D = PlanetFields.data[key], R = FIELD_CFG[key].R;
        if (g.cage && g.cage.visible && (key !== "earth" || PlanetFields.edge)) {
          const e = key === "earth" ? PlanetFields.edge : { r0: 1.45, al: 0.5 };
          const on = (t, o) => {
            const r = e.r0 * Math.pow(2 / (1 + Math.cos(t)), e.al);
            return new Vector3(r * Math.cos(t), r * Math.sin(t) * Math.cos(o), r * Math.sin(t) * Math.sin(o)).applyMatrix4(g.cage.matrix);
          };
          const ring = (ts) => ts.flatMap((t) => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => on(t, n * Math.PI / 6)));
          put("edge", "Magnetopause (outer edge)", "f-edge", [on(0, 0), ...ring([0.35, 0.7, 1.05, 1.4])]);
          put("tail", "Magnetic tail", "f-edge", ring([2.1, 1.75]));
        }
        if (g.glow) {
          const ax = new Vector3(...D.axis);
          put("outer", "Outer radiation belt", "", sides(g.matrix, ax, 4.6 * R).reverse());
          put("inner", "Inner radiation belt", "f-inner", sides(g.matrix, ax, 1.7 * R));
        }
        if (D.axis && !D.loops) {
          const ends = [1.8, -1.8, 1.3, -1.3].map((k) => new Vector3(...D.axis).multiplyScalar(k).applyMatrix4(g.matrix));
          put("axis", "Magnetic axis", "f-gold", ends);
        }
        if (D.loops) {
          // The tops of the tallest loops.
          if (!this._tops) this._tops = D.loops.map((l) => l.reduce((a, p) => (Math.hypot(...p) > Math.hypot(...a) ? p : a))).sort((a, b) => Math.hypot(...b) - Math.hypot(...a)).slice(0, 40);
          put("crust", "Magnetized old crust", "", this._tops.map((p) => new Vector3(...p).applyMatrix4(g.matrix)));
        }
      }
      if (MagField.data && MagField.jup.visible) {
        const M = MagField.jup.matrix, u = MagField.glow.material.uniforms;
        put("belts", "Radiation belts", "", sides(M, u.uDip.value, 1.6 * MAG_RJ));
        put("torus", "Gas from Io's volcanoes", "f-edge", sides(M, u.uTor.value, 5.9 * MAG_RJ).reverse());
        const P = MagField.ioPath;
        if (P && MagField.tubes.visible) put("tube", "Magnetic link from Io to Jupiter", "f-gold", [0.3, 0.7, 0.2, 0.8].map((f) => new Vector3(...P[Math.round(f * (P.length - 1))]).applyMatrix4(M)));
      }
      if (MagField.ganPaths && MagField.gan.visible) {
        const G = MagField.gan.matrix, w = (p) => new Vector3(...p).applyMatrix4(G);
        const tops = [], ends = [];
        for (const L of MagField.ganPaths) {
          if (L.color[1] === 1) tops.push(L.pts[L.pts.length >> 1]);
          else ends.unshift(L.pts.find((p) => Math.hypot(...p) > 1.7) || L.pts[L.pts.length - 1]);
        }
        tops.sort((a, b) => Math.hypot(...b) - Math.hypot(...a));
        put("bubble", "Ganymede's magnetic bubble", "f-green", tops.map(w));
        put("joined", "Joined to Jupiter's field", "", ends.map(w));
      }
    }
  };
