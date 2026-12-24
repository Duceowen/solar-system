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
  let MAG_BODIES = ["jupiter", "io", "europa", "ganymede", "callisto"];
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
        const box = new BufferGeometry(), E = 8.4, P = [];
        for (let i = 0; i < 8; i++) P.push(i & 1 ? E : -E, i & 2 ? E : -E, i & 4 ? E : -E);
        box.setAttribute("position", new Float32BufferAttribute(P, 3));
        box.setIndex([0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5]);
        this.glow = new Mesh(box, m);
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
      const paths = [];
      for (const [k, color] of want) {
        if (at[k] === null) continue;
        const x = (at[k] + 360) % 360 / 10, i = Math.floor(x) % 36, f = x - Math.floor(x);
        const a = D.shells[k][i], b = D.shells[k][(i + 1) % 36];
        paths.push({ pts: magSmooth(a.map((p, n) => p.map((v, c) => v + (b[n][c] - v) * f))), color });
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
      this.ganLines.setPaths(paths);
    },
    update(sky2, settings, camera2, rig2) {
      const body = rig2 && rig2.body, J = planetBodies.jupiter, G = planetBodies.ganymede;
      const on = !!settings.showFields && MAG_BODIES.includes(body) && J && J.placed;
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
      if (!state.showFields || !this.data) return null;
      if (body === "ganymede") return "Ganymede's own magnetic field (green), a bubble inside Jupiter's. Worked out for right now from Juno and Galileo measurements";
      if (!MAG_BODIES.includes(body)) return null;
      return "Jupiter's magnetic field, measured by Juno. Blue glow: radiation belts. Orange: gas from Io's volcanoes. Glows are models, to scale";
    }
  };
  SB_INIT.push((S) => MagField.init(S));
  SB_UPDATE.push((sky2, settings, camera2, rig2) => MagField.update(sky2, settings, camera2, rig2));
