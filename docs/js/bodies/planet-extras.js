  // saturn-src/95-planet-extras.js
// Earth and planet extras (Dec 2026): volcano markers on the Earth (this
// week's Smithsonian/USGS report, NASA FIRMS hot spots) and on Io (USGS
// Gazetteer), Juno's newer views of Jupiter's moons, and their info panels.
// Rides on what is already here: data/earth/earth-live.json (written by the
// fetcher, fetch_earthdata.py, read through Seasons.loadMeta), the label list
// (sky.outerMoonsMore), the info panel (Spacecraft.focusPanels / pickExtra)
// and getTourTarget (ids "earth:*", "io:*", "venus:*", see PlanetX.tourIds).
let PX_MARK_VERT = `
attribute float aOn;
attribute float aHot;
attribute vec3 aColor;
varying float vA;
varying float vHot;
varying vec3 vColor;
uniform float uTime;
uniform float uEarth;
uniform float uSize;
${LOG_VERT}
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float a = aOn * uSize;
  if (uEarth > 0.5) {
    // On the Earth: hidden past the limb (the globe is drawn without depth here).
    vec3 nView = normalize(normalMatrix * normalize(position));
    a *= smoothstep(0.02, 0.15, dot(nView, normalize(-mv.xyz)));
  }
  vA = a;
  vHot = aHot;
  vColor = aColor;
  // A hot volcano: a gently pulsing glow round the marker (about 3 s a beat).
  float pulse = 0.5 + 0.5 * sin(uTime * 2.1 + position.x * 0.01);
  gl_PointSize = a > 0.01 ? (aHot > 0.5 ? 14.0 + 2.0 * pulse : 7.0) * mix(0.5, 1.0, uSize) : 0.0;
  logVert();
}`;
let PX_MARK_FRAG = `
precision highp float;
varying float vA;
varying float vHot;
varying vec3 vColor;
uniform float uTime;
${LOG_FRAG}
void main() {
  if (vA < 0.01) discard;
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float core = vHot > 0.5 ? 1.0 - smoothstep(0.30, 0.42, r) : 1.0 - smoothstep(0.70, 0.95, r);
  float ring = vHot > 0.5 ? exp(-r * r * 2.6) * (0.55 + 0.1 * sin(uTime * 2.1)) : 0.0;
  // Dark edge so the dot reads on snow and cloud alike.
  float edge = vHot > 0.5 ? 0.0 : smoothstep(0.45, 0.7, r) * (1.0 - smoothstep(0.85, 0.95, r));
  vec3 col = mix(vColor, vec3(0.08, 0.03, 0.0), edge * 0.8);
  float a = max(core, ring) * vA;
  gl_FragColor = vec4(col, a);
  logFrag();
}`;

let pxSlug = function pxSlug(s) {
  return String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
};
let pxEsc = function pxEsc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
};
let pxDate = function pxDate(iso) {
  const t = Date.parse(iso);
  return isFinite(t) ? new Date(t).toLocaleDateString(I18N.dateLocale(void 0), { year: "numeric", month: "short", day: "numeric" }) : "";
};

// Credits are the Photojournal's own lines for each picture.
let JUNO_PHOTOS = {
  io: [
    { id: "PIA26484", file: "pia26484.jpg", title: "Io's north polar region", date: "2023-12-30", credit: "Image data: NASA/JPL-Caltech/SwRI/MSSS, Image processing by Gerald Eichst\u00e4dt" },
    { id: "PIA26486", file: "pia26486.jpg", title: "What Juno saw change on Io", when: "JunoCam passes 55, 57, 58 and 60 (2023\u20132024)", credit: "Image data: NASA/JPL-Caltech/SwRI/MSSS, Image processing by Jason Perry" }
  ],
  europa: [
    { id: "PIA25695", file: "pia25695.jpg", title: "Europa from Juno's close flyby", date: "2022-09-29", credit: "Image data: NASA/JPL-Caltech/SwRI/MSSS, Image processing: Kevin M. Gill CC BY 3.0" },
    { id: "PIA26331", file: "pia26331.jpg", title: "Europa, same flyby", date: "2022-09-29", credit: "Image data: NASA/JPL-Caltech/SwRI/MSSS, Image processing: Bj\u00f6rn J\u00f3nsson (CC BY 3.0)" }
  ],
  ganymede: [
    { id: "PIA24681", file: "pia24681.jpg", title: "Ganymede (green filter, preliminary)", date: "2021-06-07", credit: "NASA/JPL-Caltech/SwRI/MSSS" }
  ]
};

let PlanetX = {
  S: null,
  volc: [],      // Earth volcanoes: {name, country, lat, lon, new, text, source, hot, local, world, slug}
  volcMeta: null,
  io: [],        // Io features: {name, type, lat, lon, tier, note, world, slug}
  ioNote: "",
  _t0: performance.now(),
  init(S) {
    this.S = S;
    this._earthPoints();
    this._ioPoints();
    this.loadVolcanoes();
    liveInterval(() => this.loadVolcanoes(), 30 * 6e4);
    fetch("data/io_volcanoes.json").then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d) return;
      this.ioNote = d.io_note || "";
      this.io = d.features.map((f) => ({ ...f, slug: pxSlug(f.name), world: new Vector3() }));
      this._fillIo();
    }).catch(() => {});
    // Labels go into the same tiered list as the moons' (Sky._labels calls
    // PlanetX.labels): surface points sit on their planet's disc, which the
    // sky's own cone test would count as hidden, so facing is checked here.
    this.volcLabels = { list: [], world: [] };
    this.ioLabels = { list: [], world: [] };
    // Clicks on a marker open its panel.
    const prev = Spacecraft.pickExtra;
    Spacecraft.pickExtra = (x, y, rect, cam) => this.pick(x, y, rect, cam) || (prev && prev(x, y, rect, cam)) || null;
    this._panels();
  },
  _mat(earthSide) {
    const m = new ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uEarth: { value: earthSide ? 1 : 0 }, uSize: { value: 1 }, logDepthBufFC: { value: 1 } },
      vertexShader: PX_MARK_VERT,
      fragmentShader: PX_MARK_FRAG,
      transparent: true,
      depthWrite: false
    });
    materials.push(m);
    return m;
  },
  _geo(n) {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("aOn", new Float32BufferAttribute(new Float32Array(n), 1));
    g.setAttribute("aHot", new Float32BufferAttribute(new Float32Array(n), 1));
    g.setAttribute("aColor", new Float32BufferAttribute(new Float32Array(n * 3), 3));
    return g;
  },
  _earthPoints() {
    this.earthMat = this._mat(true);
    this.earthPts = new Points(this._geo(64), this.earthMat);
    this.earthPts.frustumCulled = false;
    this.earthPts.renderOrder = 6;
    this.earthPts.geometry.setDrawRange(0, 0);
    earth.group.add(this.earthPts);
  },
  _ioPoints() {
    this.ioMat = this._mat(false);
    this.ioPts = new Points(this._geo(32), this.ioMat);
    this.ioPts.frustumCulled = false;
    this.ioPts.renderOrder = 6;
    this.ioPts.geometry.setDrawRange(0, 0);
    this.S.world.add(this.ioPts);
  },
  async loadVolcanoes() {
    const meta = await Seasons.loadMeta();
    const V = meta && meta.volcanoes;
    if (!V || !Array.isArray(V.list) || (this.volcMeta && this.volcMeta.generated_at === V.generated_at)) return;
    this.volcMeta = V;
    this.volc = V.list.slice(0, 64).map((v) => {
      const p = geoPoint(v.lat, v.lon);
      p.addScaledVector(p.clone().normalize(), 4);
      return { ...v, slug: pxSlug(v.name), local: p, world: new Vector3() };
    });
    const g = this.earthPts.geometry;
    const P = g.getAttribute("position").array, H = g.getAttribute("aHot").array, C = g.getAttribute("aColor").array, O = g.getAttribute("aOn").array;
    this.volc.forEach((v, i) => {
      P.set([v.local.x, v.local.y, v.local.z], i * 3);
      H[i] = v.hot ? 1 : 0;
      C.set(v.hot ? [1.0, 0.42, 0.12] : [1.0, 0.62, 0.25], i * 3);
      O[i] = 1;
    });
    for (const k of ["position", "aHot", "aColor", "aOn"]) g.getAttribute(k).needsUpdate = true;
    g.setDrawRange(0, this.volc.length);
    this.volcLabels.list = this.volc.map((v) => ({ name: v.name, tier: v.hot ? 2 : 3, size: v.hot ? 2 : 1, _on: false }));
    this.volcLabels.world = this.volc.map((v) => v.world);
  },
  _fillIo() {
    const g = this.ioPts.geometry;
    const C = g.getAttribute("aColor").array;
    this.io.forEach((f, i) => C.set([1.0, 0.86, 0.35], i * 3));
    g.getAttribute("aColor").needsUpdate = true;
    g.setDrawRange(0, this.io.length);
    this.ioLabels.list = this.io.map((f) => ({ name: f.name, tier: f.tier, size: f.tier === 2 ? 3 : 1, _on: false }));
    this.ioLabels.world = this.io.map((f) => f.world);
  },
  // Each frame, per pane.
  update(sky2, settings, camera2, rig2) {
    const t = (performance.now() - this._t0) / 1e3;
    this.earthMat.uniforms.uTime.value = t;
    // Earth: world positions for the labels; names only close in.
    const near = camera2.position.length() < 2.6e4;
    // Fixed-size dots on a small, far Earth crowd into a red glow round it
    // (the tour's far views): fade them out as the globe shrinks on screen.
    const dE = Math.max(camera2.position.length(), 6400);
    const rPx = 6371 / Math.sqrt(dE * dE - 6371 * 6371 + 1) / Math.tan(camera2.fov * Math.PI / 360) * VIEW.h / 2;
    const size = smooth01((rPx - 60) / 140);
    this.earthMat.uniforms.uSize.value = size;
    const showE = settings.showVolcanoes !== false && !!this.volc.length && size > 0.01;
    this.earthPts.visible = showE;
    if (!showE) for (const l of this.volcLabels.list) l._on = false;
    if (showE) {
      earth.group.updateMatrixWorld();
      const m = earth.group.matrixWorld;
      this.volc.forEach((v, i) => {
        v.world.copy(v.local).applyMatrix4(m);
        const facing = v.world.clone().normalize().dot(camera2.position.clone().sub(v.world).normalize());
        this.volcLabels.list[i]._on = near && facing > 0.1 && !!rig2 && rig2.body === "earth";
      });
    }
    // Io: markers ride on the moon, in its body-fixed frame (lon east).
    const pb = typeof planetBodies !== "undefined" && planetBodies.io;
    const showI = !!(pb && pb.visible && pb.placed && this.io.length);
    this.ioPts.visible = showI;
    if (!showI) {
      for (const l of this.ioLabels.list) l._on = false;
      return;
    }
    const g = this.ioPts.geometry;
    const P = g.getAttribute("position").array, O = g.getAttribute("aOn").array;
    const cam = camera2.position;
    const R = pb.cfg.R * 1.003;
    const atIo = rig2 && rig2.body === "io";
    const closeIo = cam.distanceTo(pb.pos) < 2e4;
    // Vertices relative to Io (the Points sit at Io): world positions out at
    // Jupiter (~6e8 km) lose ~50 km to float32, so the dots, 5 km up, jumped
    // in and out of Io's surface from frame to frame (the flashing).
    this.ioPts.position.copy(pb.pos);
    this.io.forEach((f, i) => {
      const d = mmBodyDirToWorld(pb, f.lat, f.lon);
      f.world.copy(pb.pos).addScaledVector(d, R);
      P[i * 3] = d.x * R; P[i * 3 + 1] = d.y * R; P[i * 3 + 2] = d.z * R;
      // Facing the camera, and Io big enough on screen to be worth marking.
      const facing = d.dot(cam.clone().sub(f.world).normalize());
      O[i] = facing > 0.05 && (atIo || closeIo) ? 1 : 0;
      // Tier 2 when zoomed to Io; tier 3 (close in only) otherwise.
      const L = this.ioLabels.list[i];
      L.tier = atIo ? f.tier : 3;
      L._on = O[i] > 0 && (atIo ? f.tier === 2 || closeIo || cam.distanceTo(pb.pos) < pb.cfg.R * 4 : closeIo);
    });
    g.getAttribute("position").needsUpdate = true;
    g.getAttribute("aOn").needsUpdate = true;
  },
  labels(sky2, camera2, tiered) {
    const cam = camera2.position;
    for (const [L, cls, pre] of [[this.volcLabels, "body-label minor-label volc-label", "volc:"], [this.ioLabels, "body-label minor-label", "iov:"]]) {
      L.list.forEach((m, i) => {
        if (!m._on) return;
        tiered.push({ key: pre + m.name, dir: L.world[i].clone().sub(cam), text: m.name, cls, tier: m.tier, pri: m.size || 1 });
      });
    }
  },
  pick(x, y, rect, cam) {
    const v = new Vector3();
    let best = null, bd = 11;
    const test = (w, on, key) => {
      if (!on) return;
      v.copy(w).project(cam);
      if (v.z > 1) return;
      const d = Math.hypot((v.x * 0.5 + 0.5) * rect.width - x, (-v.y * 0.5 + 0.5) * rect.height - y);
      if (d < bd) {
        bd = d;
        best = key;
      }
    };
    if (this.earthPts.visible) {
      const camDir = cam.position.clone();
      this.volc.forEach((v2) => test(v2.world, v2.world.clone().normalize().dot(camDir.clone().sub(v2.world).normalize()) > 0.05, "volcano:" + v2.slug));
    }
    if (this.ioPts.visible) {
      const O = this.ioPts.geometry.getAttribute("aOn").array;
      this.io.forEach((f, i) => test(f.world, O[i] > 0, "io:" + f.slug));
    }
    return best;
  },
  // ---------------------------------------------------------------- panels
  _p(el, text, cls) {
    const p = el.appendChild(document.createElement("p"));
    p.textContent = text;
    if (cls) p.className = cls;
    return p;
  },
  volcPanel(slug) {
    const v = this.volc.find((x) => x.slug === slug);
    const V = this.volcMeta;
    if (!v || !V) return null;
    const key = slug + V.generated_at;
    if (this._vp && this._vp.key === key) return this._vp.x;
    const el = document.createElement("div");
    if (v.text) this._p(el, v.text);
    this._p(el, `${v.new ? "New activity" : "Continuing activity"} in the Smithsonian / USGS Weekly Volcanic Activity Report for ${V.period}.${v.source ? " Source: " + v.source + "." : ""}`);
    if (v.hot) {
      const used = (V.firms && V.firms.sources || []).join(" and ");
      this._p(el, `Seen hot from space in the last day: ${v.hot.count} hot spot${v.hot.count === 1 ? "" : "s"} within 5 km, ${v.hot.frp_mw.toLocaleString("en-US")} MW in all (fire radiative power), last at ${new Date(v.hot.last).toISOString().slice(11, 16)} UTC on ${pxDate(v.hot.last)} (NASA FIRMS, ${used}).`);
    }
    const old = Date.now() - Date.parse(V.generated_at) > 3 * 864e5;
    this._p(el, `Volcano list: Global Volcanism Program, Smithsonian Institution, with USGS.${v.hot ? " Hot spots: NASA FIRMS (LANCE)." : ""}${old ? ` Saved copy from ${pxDate(V.generated_at)}.` : ""}`, "sc-stale");
    const x = { title: `${v.name} (${v.country})`, node: el };
    this._vp = { key, x };
    return x;
  },
  ioPanel(slug) {
    const f = this.io.find((x) => x.slug === slug);
    if (!f) return null;
    if (this._ip && this._ip.slug === slug) return this._ip.x;
    const el = document.createElement("div");
    if (f.note) this._p(el, f.note);
    this._p(el, `${f.type.split(",")[0]} at ${Math.abs(f.lat).toFixed(1)}\u00b0 ${f.lat >= 0 ? "N" : "S"}, ${Math.abs(f.lon).toFixed(1)}\u00b0 ${f.lon >= 0 ? "E" : "W"}. A known volcano: nothing watches Io all the time, so this is not a live report.`);
    if (this.ioNote) this._p(el, this.ioNote);
    this._p(el, "Names and places: USGS Gazetteer of Planetary Nomenclature (IAU WGPSN).", "sc-stale");
    const x = { title: f.name, node: el };
    this._ip = { slug, x };
    return x;
  },
  // Juno's photos of the moons, shipped in data/juno/ (tools/build_juno_assets.py),
  // in the same gallery style as Webb's.
  _gallery(body) {
    const list = JUNO_PHOTOS[body];
    if (!list) return null;
    const box = document.createElement("div");
    box.className = "webb-gallery";
    box.appendChild(document.createElement("h3")).textContent = "Juno's photos";
    for (const it of list) {
      const f = box.appendChild(document.createElement("figure"));
      const img = f.appendChild(document.createElement("img"));
      img.decoding = "async";
      img.loading = "lazy";
      img.alt = it.title;
      img.src = "data/juno/" + it.file;
      const cap = f.appendChild(document.createElement("figcaption"));
      cap.appendChild(document.createElement("b")).textContent = it.title;
      const d = cap.appendChild(document.createElement("span"));
      d.className = "wg-date";
      d.textContent = it.when || pxDate(it.date + "T12:00:00Z");
      const cr = cap.appendChild(document.createElement("span"));
      cr.className = "wg-credit";
      cr.textContent = `${it.id} \u00b7 ${it.credit}`;
    }
    return box;
  },
  // Io: the volcano note, Juno's closest passes, the changes toggle, the photos.
  moonPanel(body) {
    const pb = typeof planetBodies !== "undefined" && planetBodies[body];
    if (!pb) return null;
    if (!this._mp) this._mp = {};
    let c = this._mp[body];
    if (!c) {
      const el = document.createElement("div");
      if (body === "io") {
        if (this.ioNote) this._p(el, this.ioNote);
        this._p(el, "Juno's closest passes by Io were on December 30, 2023 and February 3, 2024, about 1,500 km above the surface.");
        const vi = pb.cfg.views.findIndex((v) => v.ownMap);
        if (vi > 0) {
          const lab = el.appendChild(document.createElement("label"));
          lab.style.cssText = "display:flex;gap:6px;align-items:center;margin:2px 0 6px;pointer-events:auto;cursor:pointer;color:rgb(190,215,255)";
          const cb = lab.appendChild(document.createElement("input"));
          cb.type = "checkbox";
          cb.style.cssText = "margin:0;pointer-events:auto;cursor:pointer";
          lab.appendChild(document.createTextNode("Show what Juno saw change"));
          // Stop the click reaching the globe (which would close this panel).
          for (const ev of ["pointerdown", "mousedown", "click", "pointerup", "mouseup"]) lab.addEventListener(ev, (e) => e.stopPropagation());
          cb.addEventListener("change", () => {
            pb.setView(cb.checked ? vi : 0);
            if (typeof saveMemory === "function") saveMemory();
          });
          c = { cb, vi };
          const key = el.appendChild(document.createElement("p"));
          key.className = "sc-stale";
          key.textContent = "On the map: cyan ovals are plume deposits that are new, faded or moved; yellow ovals are probably new lava flows. JunoCam passes 55, 57, 58 and 60 (PIA26486, image processing by Jason Perry).";
          c.key = key;
        }
      }
      const g = this._gallery(body);
      if (g) el.appendChild(g);
      c = { ...(c || {}), x: { title: pb.cfg.name, node: el } };
      this._mp[body] = c;
    }
    if (c.cb) {
      const on = pb.view === c.vi;
      if (c.cb.checked !== on) c.cb.checked = on;
      c.key.hidden = !on;
    }
    return c.x;
  },
  // Venus: only while the ultraviolet filter is on.
  venusPanel() {
    const pb = typeof planetBodies !== "undefined" && planetBodies.venus;
    if (!pb || pb.cfg.views[pb.view].mode !== 11) return null;
    if (!this._vnp) {
      const el = document.createElement("div");
      this._p(el, "Venus's clouds race around the planet in about 4 days, while the planet itself takes 243 days to turn once. Ultraviolet light shows their Y-shaped pattern. Images from Japan's Akatsuki orbiter (2015 to 2024); the mission ended in 2025, so this is a real pattern moving at its real speed, not a live picture.");
      this._p(el, "This map joins 12 Akatsuki ultraviolet (365 nm) maps taken from February 10 to 14, 2017. Near the poles, past about 70\u00b0, there were no clear views, so each latitude's average is shown there.");
      this._p(el, "ISAS/JAXA, Akatsuki UVI Level 3 map data v1.1 (Murakami et al., DARTS), CC BY 4.0.", "sc-stale");
      this._vnp = { title: "Venus in ultraviolet", node: el };
    }
    return this._vnp;
  },
  _panels() {
    const FP = Spacecraft.focusPanels;
    FP.venus = () => this.venusPanel();
    for (const b of ["io", "europa", "ganymede"]) FP[b] = () => this.moonPanel(b);
    // Keys are looked up by name, so one getter per kind covers them all.
    const self = this;
    const volcProxy = (slug) => () => self.volcPanel(slug);
    const ioProxy = (slug) => () => self.ioPanel(slug);
    // focusPanels is a plain object: wrap it so "volcano:*" and "io:*" resolve.
    Spacecraft.focusPanels = new Proxy(FP, {
      get(target, k) {
        if (typeof k === "string" && k.startsWith("volcano:")) return volcProxy(k.slice(8));
        if (typeof k === "string" && k.startsWith("io:") && !(k in target)) return ioProxy(k.slice(3));
        return target[k];
      }
    });
  },
  // ------------------------------------------------------------ tour targets
  tourIds() {
    const ids = ["earth:snow", "earth:lightning"];
    for (const v of this.volc) ids.push("earth:volcano:" + v.slug);
    for (const f of this.io) ids.push("io:volcano:" + f.slug);
    return ids;
  },
  _earthView(lat, lon, alt, extra) {
    earth.group.updateMatrixWorld();
    const n = geoPoint(lat, lon).applyMatrix4(earth.group.matrixWorld).normalize();
    return Object.assign({ pos: new Vector3(), safeRadius: 6600, viewDistance: 6378 + alt, viewDir: n, focus: 0, openPanel: false, showLabel: true, lat, lon }, extra);
  },
  tourTarget(id) {
    if (id === "earth:snow") {
      // Northern winter: over the snow at 60 N, on the sunlit side if it can be.
      const sun = _tourSky && _tourSky.sunDir;
      let lon = 60;
      if (sun) {
        earth.group.updateMatrixWorld();
        const local = sun.clone().applyMatrix4(earth.group.matrixWorld.clone().invert().setPosition(0, 0, 0));
        lon = Math.atan2(-local.z, local.x) * 180 / Math.PI;
      }
      return this._earthView(58, lon, 9000, { id, openPanel: false });
    }
    if (id === "earth:lightning") {
      const b = typeof lightning !== "undefined" && lightning.busiest;
      if (!b) return null;
      return this._earthView(b.lat, b.lon, 2500, { id, flashes: b.flashes });
    }
    let m = /^earth:volcano:(.+)$/.exec(id);
    if (m) {
      const v = this.volc.find((x) => x.slug === m[1]);
      return v ? this._earthView(v.lat, v.lon, 1500, { id, openPanel: "volcano:" + v.slug, name: v.name, hot: !!v.hot }) : null;
    }
    m = /^io:volcano:(.+)$/.exec(id);
    if (m) {
      const f = this.io.find((x) => x.slug === m[1]);
      const pb = typeof planetBodies !== "undefined" && planetBodies.io;
      if (!f || !pb || !pb.placed) return null;
      return { id, pos: pb.pos.clone(), safeRadius: pb.cfg.R * 1.05, viewDistance: pb.cfg.R * 2.6, viewDir: mmBodyDirToWorld(pb, f.lat, f.lon), focus: 7, openPanel: "io:" + f.slug, showLabel: true, name: f.name };
    }
    return null;
  }
};
SB_INIT.push((S) => PlanetX.init(S));
SB_UPDATE.push((sky2, settings, camera2, rig2) => PlanetX.update(sky2, settings, camera2, rig2));

