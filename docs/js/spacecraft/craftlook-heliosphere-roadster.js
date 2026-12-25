  // saturn-src/55-craftlook.js
// ---- Spacecraft close-up look: 3D models, Webb's photos, light delay ----
// Models (models/*.scm, made offline from NASA 3D Resources by
// the author's tools\glb2scm.py, not shipped) load only when a camera comes within a few hundred
// metres to a few km of the craft, and their GPU memory is freed once every
// camera has been away for CRAFT_FREE_MS. Lit by the Sun only, like the
// planets. While a model is close, the camera's near plane is pulled in (it
// is 0.5 km otherwise) and put back afterwards. At the default view nothing
// here runs but a short loop over the craft list.
// Hooks: CraftLook.beforeRender(cam, skyState, rig) in frame() just before
// renderer.render; Spacecraft.infoExtras[key] for the info panel;
// CraftLook.labelText(craft) for the Voyagers' labels.
let CRAFT_FREE_MS = 9e4;
let CRAFT_NEAR0 = 0.5;
// axis: the model's own axis that points at the target (aim). Voyager and
// Juno keep their high-gain dish on Earth; Parker's heat shield and Webb's
// sunshield face the Sun; Hubble (pointing changes all the time) is shown
// with its aperture away from Earth. loadKm: where the model appears.
let CRAFT_MODELS = {
  voyager: { file: "models/voyager.scm", axis: [0, 1, 0], aim: "earth", credit: "NASA 3D Resources" },
  juno: { file: "models/juno.scm", axis: [0, 1, 0], aim: "earth", credit: "NASA Visualization Technology Applications and Development (VTAD)" },
  parker: { file: "models/parker.scm", axis: [0, 0, -1], aim: "sun", credit: "NASA 3D Resources" },
  webb: { file: "models/webb.scm", axis: [0, -1, 0], aim: "sun", credit: "NASA 3D Resources" },
  hubble: { file: "models/hubble.scm", axis: [0, 1, 0], aim: "zenith", credit: "NASA 3D Resources" },
  newhorizons: { file: "models/newhorizons.scm", axis: [0, 1, 0], aim: "earth", credit: "NASA Visualization Technology Applications and Development (VTAD)" },
  clipper: { file: "models/clipper.scm", axis: [0, -1, 0], aim: "sun", credit: "NASA Visualization Technology Applications and Development (VTAD)" },
  soho: { file: "models/soho.scm", axis: [0, 1, 0], aim: "sun", credit: "NASA 3D Resources" },
  // ESA's three, built for this project to ESA's published sizes: solar
  // panels (Euclid: its sunshield) to the Sun.
  juice: { file: "models/juice.scm", axis: [0, 1, 0], aim: "sun" },
  bepi: { file: "models/bepi.scm", axis: [0, 1, 0], aim: "sun" },
  euclid: { file: "models/euclid.scm", axis: [0, 0, 1], aim: "sun" },
  roadster: { procedural: true, axis: null, aim: null, radiusM: 2.2 }
};
let CRAFT_BY_HID = { "-31": "voyager1", "-32": "voyager2", "-61": "juno", "-96": "parker", "-170": "webb", "-48": "hubble", "-143205": "roadster", "-98": "newhorizons", "-159": "clipper", "-28": "juice", "-121": "bepi", "-680": "euclid", "-21": "soho" };
let CRAFT_KIND_MODEL = { voyager1: "voyager", voyager2: "voyager", juno: "juno", parker: "parker", webb: "webb", hubble: "hubble", roadster: "roadster", newhorizons: "newhorizons", clipper: "clipper", soho: "soho", juice: "juice", bepi: "bepi", euclid: "euclid" };
let CRAFT_LIGHT_KMS = 299792.458;

let craftKind = function craftKind(c) {
  const cfg = c && c.cfg || {};
  const hid = cfg.horizons ?? cfg.hid ?? cfg.horizonsId ?? cfg.id ?? cfg.command;
  if (hid !== void 0 && CRAFT_BY_HID[String(hid).trim()]) return CRAFT_BY_HID[String(hid).trim()];
  const s = String(c.key || cfg.key || cfg.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (/voyager1|^v1$/.test(s)) return "voyager1";
  if (/voyager2|^v2$/.test(s)) return "voyager2";
  for (const k of ["juno", "parker", "webb", "jwst", "hubble", "hst", "roadster", "tesla"]) if (s.includes(k)) {
    return { jwst: "webb", hst: "hubble", tesla: "roadster" }[k] || k;
  }
  if (cfg.model === "juno") return "juno";
  if (cfg.model === "roadster-procedural") return "roadster";
  return s;
};
let craftName = function craftName(c) {
  return c && c.cfg && (c.cfg.name || c.cfg.label) || c && c.key || "";
};
let craftLightSec = function craftLightSec(c) {
  if (!c) return NaN;
  if (Number.isFinite(c.earthRangeKm) && c.earthRangeKm > 0) return c.earthRangeKm / CRAFT_LIGHT_KMS;
  return Number.isFinite(c.lightSec) ? c.lightSec : NaN;
};
// "23 h 52 min", "8 min 19 s", "1.3 s"
let fmtLightTime = function fmtLightTime(s) {
  if (!Number.isFinite(s)) return "";
  if (s < 60) return `${s < 10 ? s.toFixed(1) : Math.round(s)} s`;
  if (s < 3600) {
    const t = Math.round(s);
    return `${Math.floor(t / 60)} min ${t % 60} s`;
  }
  const t = Math.round(s / 60);
  return `${Math.floor(t / 60)} h ${t % 60} min`;
};

// ---- Model file (SCM1, see the author's tools\glb2scm.py, not shipped) -> three.js Group, metres ----
let CRAFT_VERT = (
  /* glsl */
  `
varying vec3 vN;
varying vec2 vUv;
${LOG_VERT}
void main() {
  vN = normal;
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  logVert();
}
`
);
let CRAFT_FRAG = (
  /* glsl */
  `
uniform vec3 uColor;
uniform vec3 uSunL;
uniform sampler2D uMap;
uniform float uHasMap;
uniform float uMask;
varying vec3 vN;
varying vec2 vUv;
${LOG_FRAG}
void main() {
  vec4 t = uHasMap > 0.5 ? texture2D(uMap, vUv) : vec4(1.0);
  if (uMask > 0.5 && t.a < 0.5) discard;
  vec3 a = uColor * pow(t.rgb, vec3(2.2));
  vec3 n = normalize(vN);
  // Thin two-sided parts (panels, foil): light the side that faces the Sun.
  if (!gl_FrontFacing) n = -n;
  float ndl = max(dot(n, uSunL), 0.0);
  vec3 c = a * (ndl * 1.4 + 0.03); // a hint of fill, so the night side is not a hole
  gl_FragColor = vec4(pow(min(c, vec3(1.0)), vec3(1.0 / 2.2)), 1.0);
  logFrag();
}
`
);
let loadScmModel = async function loadScmModel(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(url + ": HTTP " + res.status);
  const buf = await res.arrayBuffer();
  const dv = new DataView(buf);
  if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== "SCM1") throw new Error(url + ": not SCM1");
  const hl = dv.getUint32(4, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
  const base = 8 + hl;
  const lo = h.box[0], hi = h.box[1];
  const sun = { value: new Vector3(1, 0, 0) };
  const texs = await Promise.all(h.images.map(async (im) => {
    const blob = new Blob([new Uint8Array(buf, base + im.off, im.len)], { type: im.mime });
    const bmp = await createImageBitmap(blob);
    const t = new Texture(bmp);
    t.flipY = false; // glTF texture coordinates
    t.wrapS = t.wrapT = RepeatWrapping; // glTF default
    t.colorSpace = "";
    t.generateMipmaps = true;
    t.minFilter = LinearMipmapLinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  }));
  const group = new Group();
  for (const p of h.parts) {
    const q = new Int16Array(buf, base + p.pos, p.nv * 3);
    const P = new Float32Array(p.nv * 3);
    for (let i = 0; i < p.nv * 3; i++) {
      const k = i % 3;
      P[i] = lo[k] + (q[i] + 32768) / 65535 * (hi[k] - lo[k]);
    }
    const qn = new Int8Array(buf, base + p.nrm, p.nv * 4);
    const N = new Float32Array(p.nv * 3);
    for (let i = 0; i < p.nv; i++) {
      N[i * 3] = qn[i * 4] / 127;
      N[i * 3 + 1] = qn[i * 4 + 1] / 127;
      N[i * 3 + 2] = qn[i * 4 + 2] / 127;
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(P, 3));
    g.setAttribute("normal", new BufferAttribute(N, 3));
    if (p.uv >= 0) {
      const qt = new Uint16Array(buf, base + p.uv, p.nv * 2);
      const U = new Float32Array(p.nv * 2);
      const [u0, u1] = p.uvBox;
      for (let i = 0; i < p.nv; i++) {
        U[i * 2] = u0[0] + qt[i * 2] / 65535 * (u1[0] - u0[0]);
        U[i * 2 + 1] = u0[1] + qt[i * 2 + 1] / 65535 * (u1[1] - u0[1]);
      }
      g.setAttribute("uv", new BufferAttribute(U, 2));
    } else {
      g.setAttribute("uv", new BufferAttribute(new Float32Array(p.nv * 2), 2));
    }
    const I = p.idx32 ? new Uint32Array(buf.slice(base + p.idx, base + p.idx + p.ni * 4)) : new Uint16Array(buf.slice(base + p.idx, base + p.idx + p.ni * 2));
    g.setIndex(new BufferAttribute(I, 1));
    g.boundingSphere = new Sphere(new Vector3(), h.radius);
    const tex = p.tex >= 0 ? texs[p.tex] : null;
    const mat = new ShaderMaterial({
      vertexShader: CRAFT_VERT,
      fragmentShader: CRAFT_FRAG,
      uniforms: {
        uColor: { value: new Vector3(p.color[0], p.color[1], p.color[2]) },
        uSunL: sun,
        uMap: { value: tex },
        uHasMap: { value: tex ? 1 : 0 },
        uMask: { value: p.mask ? 1 : 0 },
        logDepthBufFC: { value: 1 }
      },
      side: DoubleSide
    });
    const m = new Mesh(g, mat);
    m.frustumCulled = false;
    group.add(m);
  }
  group.userData = { radiusM: h.radius, sizeM: h.size, sunL: sun, textures: texs };
  return group;
};
let disposeTree = function disposeTree(obj) {
  const texs = new Set();
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const ms = o.material ? Array.isArray(o.material) ? o.material : [o.material] : [];
    for (const m of ms) {
      for (const v of Object.values(m.uniforms || {})) if (v && v.value && v.value.isTexture) texs.add(v.value);
      for (const k of ["map", "emissiveMap", "normalMap", "roughnessMap", "metalnessMap", "alphaMap"]) if (m[k]) texs.add(m[k]);
      m.dispose();
    }
  });
  for (const t of obj.userData && obj.userData.textures || []) texs.add(t);
  for (const t of texs) {
    if (t.image && t.image.close) t.image.close();
    t.dispose();
  }
  if (obj.parent) obj.parent.remove(obj);
};

let CraftLook = {
  slots: {},
  // A model's slot: { spec, state: "none"|"loading"|"ready"|"failed", holder, model, radiusKm, lastNear }
  _slot(c) {
    const kind = craftKind(c);
    const mk = CRAFT_KIND_MODEL[kind];
    if (!mk) return null;
    const spec = CRAFT_MODELS[mk];
    if (spec.procedural && typeof buildRoadsterModel !== "function") return null;
    let s = this.slots[c.key];
    if (!s) {
      // Until the file is read, guess the size (metres) for the load distance.
      const guessM = { voyager: 7.2, juno: 12.5, parker: 4.6, webb: 11.7, hubble: 8.6, roadster: 2.2, newhorizons: 2.2, clipper: 16, soho: 5.2, juice: 14, bepi: 8.8, euclid: 3 }[mk] || 5;
      s = this.slots[c.key] = { kind, mk, spec, state: "none", holder: null, model: null, radiusKm: guessM / 1e3, lastNear: 0 };
    }
    return s;
  },
  // Where the model appears: a few hundred metres for the Roadster, about
  // 1.5 to 2.5 km for the big ones (200 model radii; it is a few pixels there).
  loadKm(s) {
    return Math.min(5, Math.max(0.45, s.radiusKm * 200));
  },
  // Closest the camera rig should allow: about 3 model radii from the centre.
  minViewKm(c) {
    const s = c && this._slot(c);
    return s ? s.radiusKm * 3 : null;
  },
  _load(c, s) {
    s.state = "loading";
    const done = (model) => {
      if (s.state !== "loading") {
        disposeTree(model);
        return;
      }
      const holder = new Group();
      holder.name = "craft-model:" + c.key;
      holder.scale.setScalar(1e-3); // metres in a km world
      holder.add(model);
      s.model = model;
      s.holder = holder;
      s.radiusKm = (model.userData.radiusM || s.radiusKm * 1e3) / 1e3;
      s.state = "ready";
      const parent = c.group || (typeof world !== "undefined" ? world : null);
      if (parent) parent.add(holder);
      holder.visible = false;
    };
    if (s.spec.procedural) {
      try {
        const m = buildRoadsterModel();
        const box = new Box3().setFromObject(m);
        const sph = box.getBoundingSphere(new Sphere());
        m.userData.radiusM = sph.radius + sph.center.length();
        m.traverse((o) => {
          if (o.isMesh) o.frustumCulled = false;
        });
        done(m);
      } catch (e) {
        console.warn("roadster model:", e);
        s.state = "failed";
      }
      return;
    }
    loadScmModel(s.spec.file).then(done, (e) => {
      console.warn("craft model", s.spec.file, e);
      s.state = "failed";
    });
  },
  _free(s) {
    if (s.holder) disposeTree(s.holder);
    s.holder = s.model = null;
    s.state = "none";
  },
  _worldPos(c, out) {
    if (c.world && c.world.isVector3) return out.copy(c.world);
    if (c.group) return c.group.getWorldPosition(out);
    return null;
  },
  // Orient and light the model for this frame.
  _pose(c, s, sky2) {
    const h = s.holder;
    const P = this._worldPos(c, this._p || (this._p = new Vector3()));
    if (!P) return;
    // The holder sits in the craft's group (placed at the craft) or, without
    // one, in the world at the craft's position.
    if (!c.group) h.position.copy(P);
    const sunPos = (this._s || (this._s = new Vector3())).copy(sky2.sunDir).multiplyScalar(sky2.sunDistKm);
    const toSun = sunPos.sub(P).normalize();
    const parentQ = (this._pq || (this._pq = new Quaternion()));
    if (h.parent) h.parent.getWorldQuaternion(parentQ);
    else parentQ.identity();
    const spec = s.spec;
    if (spec.axis) {
      let aim = null;
      if (spec.aim === "sun") aim = toSun.clone();
      else if (spec.aim === "earth") aim = P.clone().negate().normalize();
      else if (spec.aim === "zenith") aim = P.clone().normalize();
      if (aim && aim.lengthSq() > 0.5) {
        const wq = new Quaternion().setFromUnitVectors(new Vector3().fromArray(spec.axis), aim);
        h.quaternion.copy(parentQ.clone().invert().multiply(wq));
      }
    }
    // Sun direction in the model's own frame for the shader.
    if (s.model.userData.sunL) {
      const mq = h.getWorldQuaternion(new Quaternion()).invert();
      s.model.userData.sunL.value.copy(toSun).applyQuaternion(mq);
    }
  },
  _list() {
    const S = typeof Spacecraft !== "undefined" ? Spacecraft : null;
    return S && Array.isArray(S.list) ? S.list : null;
  },
  // Called for each pane just before it is drawn.
  beforeRender(cam, sky2, rig2) {
    const list = this._list();
    if (!list) return;
    const now = performance.now();
    const P = this._q || (this._q = new Vector3());
    let nearest = Infinity;
    for (const c of list) {
      const s = this._slot(c);
      if (!s) continue;
      if (!this._worldPos(c, P)) continue;
      const d = cam.position.distanceTo(P);
      const L = this.loadKm(s);
      if (d < L) {
        s.lastNear = now;
        if (s.state === "none") this._load(c, s);
      }
      if (s.state !== "ready") continue;
      // Shown while any pane's camera is within reach (with some slack so
      // it does not flicker at the edge); freed after a while away.
      if (c.visible !== false && (d < L || (s.holder.visible && d < L * 1.6))) s.shownAt = now;
      if (now - (s.shownAt || 0) < 400) {
        s.holder.visible = true;
        c.modelShown = true;
        this._pose(c, s, sky2);
        nearest = Math.min(nearest, d - s.radiusKm);
      } else {
        s.holder.visible = false;
        c.modelShown = false;
        if (now - s.lastNear > CRAFT_FREE_MS) this._free(s);
      }
    }
    // Near plane: pulled in only while a model is close to this camera.
    if (cam._craftNear0 === void 0) cam._craftNear0 = cam.near || CRAFT_NEAR0;
    const want = nearest < 20 ? Math.min(cam._craftNear0, Math.max(1e-4, nearest * 0.3)) : cam._craftNear0;
    if (Math.abs(cam.near - want) > want * 0.02) {
      cam.near = want;
      cam.updateProjectionMatrix();
    }
    // Let the rig come in to about 3 model radii when it is on a craft.
    if (rig2 && rig2.planets && rig2.body) {
      const pb = rig2.planets[rig2.body];
      const c = list.find((x) => x.key === rig2.body || (x.cfg && x.cfg.focusKey === rig2.body));
      const s = c && this.slots[c.key];
      if (pb && pb.cfg && Array.isArray(pb.cfg.zoom) && s && !pb.cfg._craftZoom) {
        const R = pb.cfg.R || 0;
        const minAlt = Math.max(1e-3, s.radiusKm * 3 - R);
        if (minAlt < pb.cfg.zoom[0]) pb.cfg.zoom = [minAlt, pb.cfg.zoom[1]];
        pb.cfg._craftZoom = true;
      }
    }
  },
  // Label text with the light time, for Voyager 1 and 2 (null: keep the plain name).
  labelText(c) {
    const k = craftKind(c);
    if (k !== "voyager1" && k !== "voyager2") return null;
    const s = craftLightSec(c);
    if (!Number.isFinite(s)) return null;
    return `${craftName(c)} \xB7 ${(s / 3600).toFixed(1)} light-hours`;
  },
  // One sentence for the info panel.
  lightSentence(c) {
    const s = craftLightSec(c);
    if (!Number.isFinite(s)) return "";
    let t = `Light takes ${fmtLightTime(s)} to get here from Earth.`;
    if (craftKind(c) === "voyager1") {
      const h = Math.round(s / 3600);
      t += h === 24 ? " Voyager 1 is about one light-day from Earth: a radio signal takes about 24 hours each way." : ` Voyager 1 is about ${h} light-hours from Earth: a radio signal takes about ${h} hours each way.`;
    }
    if (c.stale && c.dataDate) t += ` (Distance from data of ${c.dataDate instanceof Date ? c.dataDate.toISOString().slice(0, 10) : String(c.dataDate).slice(0, 10)}.)`;
    return t;
  }
};

// ---- Webb's and Hubble's latest photos ----
// Read straight from ESA/Webb's and ESA/Hubble's public image feeds (they allow
// web pages to), only while that telescope is selected and at most every 6 hours; the photos are kept
// in the browser's store for offline. Until that answers, or when it can't:
// the last set, or (Webb) data/webb-gallery.json (the local fetcher's copy).
// The same choice of pictures as fetcher/webb_gallery.py: observations only,
// one per release, each with the credit line from its own page.
let photoGallery = (o) => ({ items: null, t: 0, tried: 0, failed: false, loading: null, i: 0, node: null, view: null, ...o });
let GALLERIES = {
  webb: photoGallery({ key: "webb", site: "esawebb.org", file: "data/webb-gallery.json", lic: "ESA/Webb, CC BY 4.0", head: "Webb's latest photos", wait: "Getting Webb's latest photos\u2026", none: "Webb's photos are not available right now." }),
  // (Its feed also carries some of Webb's own pictures: "not".)
  hubble: photoGallery({ key: "hubble", site: "esahubble.org", not: /\bwebb\b|nircam|miri\b|newsletter|workshop/i, by: /hubble/i, lic: "ESA/Hubble, CC BY 4.0", head: "Hubble's latest photos", wait: "Getting Hubble's latest photos\u2026", none: "Hubble's photos are not available right now." })
};
let WEBB_NOT_PHOTO = /spectr(um|a|al\b|oscop)|\bchart|diagram|graphic|\bgraphs?\b|\bplot\b|light curve|artist|impression|illustrat|\bconcept\b|animation|render|calendar|cover page|poster|compass|annotated|\blogo\b|timeline|comparison|\bscale\b|model of|simulation|transmission/i;
let webbTidy = (s) => String(s || "").replace(/\s+/g, " ").trim();
// Where in the sky a photo was taken, from its page: J2000 [RA, Dec] in
// degrees, or null when the page does not say.
let webbSkyPos = function webbSkyPos(page) {
  const cell = (re) => {
    const h = [...page.querySelectorAll("th")].find((x) => re.test(webbTidy(x.textContent)));
    return h && h.nextElementSibling ? webbTidy(h.nextElementSibling.textContent) : "";
  };
  const sexa = (s) => {
    const n = (s.match(/\d+(\.\d+)?/g) || []).map(Number);
    return n.length === 3 ? (/^\s*[-\u2212]/.test(s) ? -1 : 1) * (n[0] + n[1] / 60 + n[2] / 3600) : NaN;
  };
  const ra = sexa(cell(/^Position \(RA\)/i)) * 15, dec = sexa(cell(/^Position \(Dec\)/i));
  return ra >= 0 && ra < 360 && Math.abs(dec) <= 90 ? [ra, dec] : null;
};
let webbFeedItems = async function webbFeedItems(G, have) {
  const text = async (url) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(G.key + " photos " + r.status);
    return r.text();
  };
  // DOMParser documents are inert: nothing in them runs or loads.
  const parse = (s, type) => new DOMParser().parseFromString(s, type);
  const feed = parse(await text(`https://${G.site}/images/feed/`), "text/xml");
  const out = [], seen = new Set();
  for (const it of feed.querySelectorAll("channel > item")) { // newest first
    if (out.length >= 5) break;
    const get = (tag) => webbTidy(it.querySelector(tag) && it.querySelector(tag).textContent);
    const title = get("title"), link = get("link");
    const m = new RegExp(`^https://${G.site}/images/([A-Za-z0-9-]+)/?$`).exec(link);
    const enc = it.querySelector("enclosure");
    const url = enc ? enc.getAttribute("url") || "" : "";
    if (!m || !url.startsWith(`https://cdn.${G.site}/archives/images/screen/`)) continue;
    const release = m[1].replace(/(\d)[a-z]$/, "$1");
    if (seen.has(release)) continue;
    const words = /\[\s*Image\s+description([\s\S]*?)\]/i.exec(parse(get("description"), "text/html").body.textContent);
    if (G.not && G.not.test(title) || WEBB_NOT_PHOTO.test(title) || words && WEBB_NOT_PHOTO.test(words[1])) continue;
    const old = have.find((x) => x.link === link && x.blob && x.pos !== void 0);
    if (old) {
      out.push(old);
      seen.add(release);
      continue;
    }
    // Its own page says what kind of picture it is, and whom to credit.
    const page = parse(await text(link), "text/html");
    const row = [...page.querySelectorAll("th")].find((h) => /^type:?$/i.test(webbTidy(h.textContent)));
    const type = row && row.nextElementSibling ? webbTidy(row.nextElementSibling.textContent) : "";
    const credit = webbTidy(page.querySelector(".credit") && page.querySelector(".credit").textContent);
    if (type.toLowerCase() !== "observation" || !credit) continue;
    // Only this telescope's own pictures.
    if (G.by && !G.by.test(credit)) continue;
    if (page.querySelector('th + td a[href*="/category/graphics/"], th + td a[href*="/category/illustrations/"], th + td a[href*="/category/artwork/"], th + td a[href*="/category/charts/"]')) continue;
    if (credit.includes(":") && WEBB_NOT_PHOTO.test(credit.split(":")[0])) continue;
    const t = Date.parse(get("pubDate"));
    const pic = await fetch(url);
    const blob = pic.ok ? await pic.blob() : null;
    if (!blob || blob.type !== "image/jpeg") continue;
    out.push({ title, link, credit, date: Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : "", pos: webbSkyPos(page), blob });
    seen.add(release);
  }
  if (!out.length) throw new Error(G.key + " photos: none in the feed");
  return out;
};
// Show a set; the photo being looked at stays in view when it is in both.
let webbGalleryTake = function webbGalleryTake(G, items, t) {
  const cur = G.items && G.items[G.i], old = G.items || [];
  G.items = items.map((x) => {
    const o = old.find((p) => p.blob && p.blob === x.blob);
    return { ...x, src: x.blob ? (o ? o.src : URL.createObjectURL(x.blob)) : "data/" + x.file };
  });
  G.t = t;
  for (const o of old) if (o.blob && !G.items.some((x) => x.src === o.src)) URL.revokeObjectURL(o.src);
  G.i = Math.max(0, cur ? G.items.findIndex((x) => x.link === cur.link) : 0);
  webbGalleryShow(G);
};
let webbGalleryLoad = function webbGalleryLoad(G) {
  const now = Date.now();
  if (G.loading || now - G.tried < (G.failed ? 5 * 6e4 : 6 * 36e5)) return;
  G.loading = (async () => {
    let kept = await kvGet(G.key + "-photos");
    if (!kept || !Array.isArray(kept.items) || !kept.items.length) kept = null;
    if (!G.items) {
      if (kept) webbGalleryTake(G, kept.items, kept.t);
      const doc = G.file && await fetch(G.file, { cache: "no-store" }).then((r) => r.ok ? r.json() : null).catch(() => null);
      const t = doc && Array.isArray(doc.items) && doc.items.length ? Date.parse(doc.generated) || 0 : 0;
      if (t > G.t) webbGalleryTake(G, doc.items, t);
    }
    // (Sets kept before photos had a sky position are read again.)
    if (!kept || now - kept.t > 6 * 36e5 || kept.items.some((x) => x.pos === void 0)) {
      const items = await webbFeedItems(G, kept ? kept.items : []);
      webbGalleryTake(G, items, Date.now());
      await kvSet(G.key + "-photos", { t: G.t, items });
    }
    G.failed = false;
  })().catch((err) => {
    G.failed = true;
    note(err);
  }).finally(() => {
    G.tried = Date.now();
    G.loading = null;
    webbGalleryShow(G);
  });
};
let webbDate = (t) => new Date(t).toLocaleDateString(I18N.dateLocale(void 0), { year: "numeric", month: "short", day: "numeric" });
// Clicks here must not reach the globe or start a drag.
let webbButton = function webbButton(cls, text, title, fn) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = cls;
  b.textContent = text;
  b.title = title;
  b.setAttribute("aria-label", title);
  b.addEventListener("click", (ev) => {
    ev.stopPropagation();
    fn();
  });
  return b;
};
// The full photo behind a panel's 1280-pixel one: the biggest of ESA's sizes
// that is not huge (12 MB), asked for once per photo. it.web: the link a
// click opens, the original itself, or its page when that is very big.
let PHOTO_MAX = 12e6;
// Wallpaper Engine lets no wallpaper open web pages: there a click shows the
// large view instead.
let PHOTO_WEB = typeof window.wallpaperRegisterAudioListener !== "function";
let photoFull = function photoFull(G, it) {
  if (it.fullP) return it.fullP;
  const m = /\/images\/([A-Za-z0-9-]+)\/?$/.exec(it.link || "");
  if (!m) return it.fullP = Promise.resolve(null);
  const at = (size) => `https://cdn.${G.site}/archives/images/${size}/${m[1]}.jpg`;
  return it.fullP = (async () => {
    let best = null;
    for (const size of ["large", "publicationjpg"]) {
      const r = await fetch(at(size), { method: "HEAD" }).catch(() => null);
      const n = r && r.ok ? +r.headers.get("content-length") : 0;
      if (!(n > 0)) continue;
      if (size === "large" && n < 4e7) it.web = at(size);
      if (n <= PHOTO_MAX) {
        best = at(size);
        break;
      }
    }
    it.full = best;
    return best;
  })();
};
// The full photo, put in place of the small one once it is all there.
let photoSharpen = async function photoSharpen(G, img, it) {
  const url = await photoFull(G, it);
  if (!url || !G.view || G.view._img !== img) return;
  const big = new Image();
  big.src = url;
  try {
    await big.decode();
  } catch (err) {
    return;
  }
  if (G.view && G.view._img === img && G.items && G.items[G.i] === it) img.src = url;
};
let photoClick = function photoClick(G) {
  const it = G.items && G.items[G.i];
  if (it && PHOTO_WEB && (it.web || it.link)) window.open(it.web || it.link, "_blank", "noopener");
  else webbViewOpen(G);
};
let webbStep = function webbStep(G, d) {
  const n = G.items ? G.items.length : 0;
  if (!n) return;
  G.i = (G.i + d + n) % n;
  webbGalleryShow(G);
};
// The picture, title, date and credit, for the panel and the large view.
let webbCaption = function webbCaption() {
  const cap = document.createElement("figcaption");
  cap._b = cap.appendChild(document.createElement("b"));
  cap._b.setAttribute("data-noi18n", "");
  cap._d = cap.appendChild(document.createElement("span"));
  cap._d.className = "wg-date";
  cap._c = cap.appendChild(document.createElement("span"));
  cap._c.className = "wg-credit";
  cap._c.setAttribute("data-noi18n", "");
  return cap;
};
let webbFill = function webbFill(img, cap, it) {
  if (img._it !== it) {
    img._it = it;
    img.src = it.src;
  }
  img.alt = it.title;
  const set = (e, s) => {
    if (e._s !== s) e.textContent = e._s = s;
  };
  set(cap._b, it.title);
  set(cap._d, it.date ? webbDate(it.date + "T12:00:00") : "");
  // The names stay as written; only "Credit:" is translated (as one text, the
  // page translator would take it for another "{x}: {y} {date}" line).
  const tpl = "Credit: {who}";
  set(cap._c, (I18N.exact && I18N.exact.get(tpl) || tpl).replace("{who}", () => it.credit));
};
// The photo whose place js/core/sky.js marks while its telescope is in focus.
let webbSkyMark = function webbSkyMark(key) {
  const G = GALLERIES[key];
  if (!G) return null;
  const it = G.items && G.items[G.i];
  return it && it.pos ? it : null;
};
// Turn the camera, still at the telescope, toward the place the photo shows. It sits
// a little below it, so neither hides the other. Any click or wheel ends it.
let webbSkyLook = function webbSkyLook(key) {
  const pb = planetBodies[key], it = webbSkyMark(key);
  if (!pb || !it) return;
  const d = Math.max(1, rig.camera.position.distanceTo(pb.pos));
  rig.interrupt();
  const up = new Vector3(0, 1, 0);
  let last = null;
  rig.startShot((dt) => {
    const now = webbSkyMark(key), dir = now && sky.j2000Dir(now.pos[0], now.pos[1]);
    if (dir) {
      // The next photo: glide over to its place.
      dir.normalize();
      const far = !!last && last.angleTo(dir) > 1e-3;
      last = far ? last.lerp(dir, 1 - Math.exp(-3 * (dt || 0.03))).normalize() : dir;
      if (rig.shot) rig.shot.moving = far;
    }
    if (!last) return null;
    const side = new Vector3().crossVectors(last, up);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    const v = new Vector3().crossVectors(side.normalize(), last);
    const pos = pb.pos.clone().addScaledVector(last, -d).addScaledVector(v, d * 0.16);
    return { pos, look: pos.clone().addScaledVector(last, d), up: v };
  }, 3);
};
let webbGalleryNode = function webbGalleryNode(key) {
  const G = GALLERIES[key];
  webbGalleryLoad(G);
  if (!G.node) {
    const box = G.node = document.createElement("div");
    box.className = "webb-gallery webb-pics";
    box.appendChild(document.createElement("h3")).textContent = G.head;
    box._fig = box.appendChild(document.createElement("figure"));
    const big = webbButton("wg-open", "", PHOTO_WEB ? "Open the full-size photo" : "Show larger", () => photoClick(G));
    if (PHOTO_WEB) box._fig.appendChild(webbButton("wg-step wg-big", "\u2922", "Show larger", () => webbViewOpen(G)));
    box._img = big.appendChild(document.createElement("img"));
    box._img.decoding = "async";
    box._cap = webbCaption();
    box._fig.append(big, box._cap);
    box._note = box.appendChild(document.createElement("p"));
    box._note.className = "wg-license";
    box._nav = box.appendChild(document.createElement("div"));
    box._nav.className = "wg-nav";
    box._n = document.createElement("span");
    const lic = document.createElement("span");
    lic.className = "wg-lic";
    lic.textContent = G.lic;
    box._nav.append(webbButton("wg-step", "\u2039", "Previous photo", () => webbStep(G, -1)), box._n, webbButton("wg-step", "\u203A", "Next photo", () => webbStep(G, 1)), lic);
    box._sky = webbButton("wg-step wg-sky", "Show in the sky", "Show in the sky", () => webbSkyLook(key));
    box._nav.insertBefore(box._sky, lic);
  }
  webbGalleryShow(G);
  return G.node;
};
let webbGalleryShow = function webbGalleryShow(G) {
  const box = G.node;
  if (!box) return;
  const it = G.items && G.items[G.i];
  box._fig.hidden = box._nav.hidden = !it;
  let msg = "";
  if (!it) msg = G.loading ? G.wait : G.none;
  else if (G.failed) msg = `Photos last updated ${webbDate(G.t)}. Newer ones can't be loaded right now.`;
  if (box._note._s !== msg) box._note.textContent = box._note._s = msg;
  box._note.hidden = !msg;
  if (!it) return;
  const count = `${G.i + 1} / ${G.items.length}`;
  webbFill(box._img, box._cap, it);
  if (PHOTO_WEB) photoFull(G, it);
  if (box._n.textContent !== count) box._n.textContent = count;
  box._sky.hidden = !it.pos;
  if (G.view) {
    webbFill(G.view._img, G.view._cap, it);
    if (G.view._sharp !== it) {
      G.view._sharp = it;
      photoSharpen(G, G.view._img, it);
    }
    G.view._n.textContent = count;
  }
  webbGalleryFit(G);
};
// The picture takes the room the panel has left (js/main.js sets the panel's
// tallest height); on a short screen the text about Webb gives way first.
let webbGalleryFit = function webbGalleryFit(G) {
  const box = G.node, el = document.getElementById("craftinfo");
  if (!el || !box || !el.contains(box) || box._fig.hidden) return;
  const cs = getComputedStyle(el), max = parseFloat(cs.maxHeight);
  if (!(max > 0)) return;
  const img = box._img, about = el._info;
  const pad = cs.boxSizing === "border-box" ? 0 : parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  if (about && !about.hidden) box._about = about.offsetHeight + 6;
  const rest = el.scrollHeight - img.offsetHeight - (about && !about.hidden ? box._about : 0);
  let room = max + pad - rest - (box._about || 0);
  const tight = room < 110;
  if (tight) room += box._about || 0;
  if (about && about.hidden !== tight) about.hidden = tight;
  const h = Math.round(clamp2(room, 60, 340)) + "px";
  if (img.style.height !== h) img.style.height = h;
};
// One photo over the main screen; a click anywhere, or Esc, closes it.
let webbViewKey = function webbViewKey(ev) {
  const G = Object.values(GALLERIES).find((x) => x.view);
  if (!G) return;
  if (ev.key === "Escape") webbViewClose(G);
  else if (ev.key === "ArrowLeft") webbStep(G, -1);
  else if (ev.key === "ArrowRight") webbStep(G, 1);
  else return;
  ev.stopPropagation();
  ev.preventDefault();
};
let webbViewOpen = function webbViewOpen(G) {
  if (G.view || !G.items) return;
  const v = G.view = document.createElement("div");
  v.className = "webb-view";
  v._img = v.appendChild(document.createElement("img"));
  if (PHOTO_WEB) {
    v._img.style.cursor = "pointer";
    v._img.title = "Open the full-size photo";
    v._img.addEventListener("click", (ev) => {
      // (The empty strips beside the photo close the view, as elsewhere.)
      const im = v._img, k = Math.min(im.offsetWidth / im.naturalWidth, im.offsetHeight / im.naturalHeight);
      if (Math.abs(ev.offsetX - im.offsetWidth / 2) > im.naturalWidth * k / 2) return;
      ev.stopPropagation();
      photoClick(G);
    });
  }
  const bar = v.appendChild(document.createElement("div"));
  bar.className = "wv-bar";
  v._cap = webbCaption();
  v._n = document.createElement("span");
  bar.append(webbButton("wg-step", "\u2039", "Previous photo", () => webbStep(G, -1)), v._n, webbButton("wg-step", "\u203A", "Next photo", () => webbStep(G, 1)), v._cap);
  const lic = v._cap.appendChild(document.createElement("span"));
  lic.className = "wg-credit";
  lic.textContent = G.lic;
  v.appendChild(webbButton("wg-step wv-close", "\u2715", "Close", () => webbViewClose(G)));
  v.addEventListener("click", () => webbViewClose(G));
  (document.getElementById("mainui") || document.body).appendChild(v);
  window.addEventListener("keydown", webbViewKey, true);
  webbGalleryShow(G);
};
let webbViewClose = function webbViewClose(G) {
  if (!G.view) return;
  G.view.remove();
  G.view = null;
  window.removeEventListener("keydown", webbViewKey, true);
};

// ---- Info panel extras: light time for every craft, Webb's gallery ----
let CRAFT_EXTRA_NODES = {};
let craftInfoExtra = function craftInfoExtra(c) {
  let n = CRAFT_EXTRA_NODES[c.key];
  if (!n) {
    n = CRAFT_EXTRA_NODES[c.key] = document.createElement("div");
    n.className = "craft-extra";
    n._light = document.createElement("p");
    n._light.className = "craft-light";
    n.appendChild(n._light);
  }
  const t = CraftLook.lightSentence(c);
  if (n._light.textContent !== t) n._light.textContent = t;
  if (GALLERIES[craftKind(c)]) {
    const g = webbGalleryNode(craftKind(c));
    if (g && g.parentNode !== n) {
      if (n._gal && n._gal.parentNode === n) n.removeChild(n._gal);
      n.appendChild(g);
      n._gal = g;
    }
  }
  return n;
};
// Called at the end of the spacecraft start-up (js/spacecraft/spacecraft.js),
// before the first frame: SunX then wraps these with its own lines, and would
// wrap nothing (no light time, no Webb photos) if it came first.
let craftLookRegister = function craftLookRegister() {
  const S = typeof Spacecraft !== "undefined" ? Spacecraft : null;
  if (!S || !Array.isArray(S.list) || !S.list.length) return;
  S.infoExtras = S.infoExtras || {};
  for (const c of S.list) {
    // Not the small bodies (70-smallbodies.js): they have extras of their own.
    if (!S.infoExtras[c.key] && c.cfg.group !== "sb") S.infoExtras[c.key] = craftInfoExtra;
  }
  if (S.labelExtras && typeof S.labelExtras === "object") {
    for (const c of S.list) if (CraftLook.labelText(c) !== null || ["voyager1", "voyager2"].includes(craftKind(c))) S.labelExtras[c.key] = (x) => CraftLook.labelText(x);
  }
};

// Browser testing only (index.html?dbg=1).
if (new URLSearchParams(location.search).has("dbg")) window.__craftLook = { CraftLook, loadScmModel, webbGalleryNode, craftInfoExtra, fmtLightTime, craftKind };

  // saturn-src/60-heliosphere.js
// ---- Heliosphere: a very faint heliopause bubble (bundle-style) -------------
// Shape: the heliopause about 120 AU from the Sun on the nose side (Voyager 1
// crossed it in Aug 2012 at ~122 AU, Voyager 2 on 2018-11-05 at ~119 AU;
// arXiv 1912.02476). The nose faces the interstellar wind, which comes from
// ecliptic J2000 longitude 255.7, latitude 5.1 (IBEX, arXiv 1704.06316).
// r(theta) = r0 * (1 + b * (1 - cos theta)^p), theta measured from the nose:
// ~120 AU out to 50 deg (where both Voyagers crossed), ~146 AU at 90 deg,
// tailFactor * r0 straight downwind. The tail's true shape is not known: the
// shell fades to nothing past ~100 deg, so it never shows a closing edge.
// Voyager check (Horizons, 2026-12-19, heliocentric ecliptic): V1 172.7 AU at
// 30 deg from the nose (surface 120.1 AU, 52.6 AU outside); V2 144.8 AU at
// 54 deg (surface 121.9 AU, 22.9 AU outside).
// Cost: hidden (one length per pane per frame) unless the camera is more than
// fade.startAU from the Sun; the camera cannot go that far today except
// through a tour. Data: data/heliosphere.json (read once, the first time it
// shows; the defaults below match it).
let HELIO_DEFAULTS = {
  noseLonDeg: 255.7,
  noseLatDeg: 5.1,
  noseAU: 120,
  tailFactor: 2.75,
  shapePower: 3,
  fadeStartAU: 35,
  fadeFullAU: 80
};

let heliosphereInfo = {
  title: "Heliosphere",
  text: "The Sun's wind blows a bubble in the gas between the stars. Its edge, the heliopause, is about 120 AU away on the side facing the interstellar wind; both Voyagers have crossed it. Scientists still debate the shape of the heliosphere's tail.",
  debate: "Scientists still debate the shape of the heliosphere's tail.",
  sources: "Voyager crossings: arXiv 1912.02476; interstellar wind direction (IBEX): arXiv 1704.06316"
};

let HELIO_VERT = (
  /* glsl */
  `
varying vec3 vDir;     // shell-local direction from the Sun (nose = +x)
varying vec3 vN;       // view-space normal
varying vec3 vV;       // view-space position
${LOG_VERT}
void main() {
  vDir = normalize(position);
  vN = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vV = mv.xyz;
  gl_Position = projectionMatrix * mv;
  logVert();
  // The shell lies far beyond the camera's far plane (4e9 km): keep it
  // inside the clip volume; its depth is the log depth, clamped to 1.
  if (gl_Position.w > 0.0) gl_Position.z = min(gl_Position.z, gl_Position.w * 0.999999);
}
`
);

let HELIO_FRAG = (
  /* glsl */
  `
precision highp float;
uniform float uK;      // overall fade by the camera's distance from the Sun
uniform float uTime;   // seconds
varying vec3 vDir;
varying vec3 vN;
varying vec3 vV;
${LOG_FRAG}
void main() {
  vec3 N = normalize(vN);
  vec3 V = normalize(-vV);
  float rim = pow(1.0 - abs(dot(N, V)), 3.0);
  // Downwind: fade out between ~100 and ~150 deg from the nose.
  float tail = 1.0 - smoothstep(0.17, 0.87, -vDir.x);
  // A very slow shimmer, a few percent.
  float sh = 1.0 + 0.06 * sin(dot(vDir, vec3(7.0, 5.0, 3.0)) + uTime * 0.12)
                 * sin(dot(vDir, vec3(-4.0, 6.0, 5.0)) - uTime * 0.07);
  float a = uK * tail * sh * (0.004 + 0.10 * rim);
  if (a < 0.002) discard;
  gl_FragColor = vec4(0.55, 0.72, 1.0, a);
  logFrag();
  gl_FragDepth = min(gl_FragDepth, 1.0);
}
`
);

// Unit shell (nose distance 1) around the x axis, with exact normals.
let helioShellGeometry = function helioShellGeometry(b, p, segT, segP) {
  const P = [], Nn = [], I = [];
  for (let i = 0; i <= segT; i++) {
    const t = i / segT * Math.PI;
    const c = Math.cos(t), s = Math.sin(t);
    const r = 1 + b * Math.pow(1 - c, p);
    const dr = b * p * Math.pow(1 - c, p - 1) * s;
    // meridian tangent (x, rho) and its outward normal (t_rho, -t_x)
    const tx = dr * c - r * s, tr = dr * s + r * c;
    const nl = Math.hypot(tx, tr) || 1;
    const nx = tr / nl, nr = -tx / nl;
    for (let j = 0; j <= segP; j++) {
      const f = j / segP * Math.PI * 2;
      const cf = Math.cos(f), sf = Math.sin(f);
      P.push(r * c, r * s * cf, r * s * sf);
      Nn.push(nx, nr * cf, nr * sf);
      if (i < segT && j < segP) {
        const k = i * (segP + 1) + j, k2 = k + segP + 1;
        I.push(k, k2, k + 1, k + 1, k2, k2 + 1);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(P, 3));
  g.setAttribute("normal", new Float32BufferAttribute(Nn, 3));
  g.setIndex(I);
  return g;
};

class Heliosphere {
  constructor(parent) {
    this.parent = parent;
    this.cfg = Object.assign({}, HELIO_DEFAULTS);
    this.info = heliosphereInfo;
    this.tour = null; // from data/heliosphere.json
    this.mesh = null;
    this._asked = false;
    this._sun = new Vector3();
    this._X = new Vector3();
    this._Y = new Vector3();
    this._Z = new Vector3();
  }
  _load() {
    this._asked = true;
    fetch("data/heliosphere.json").then((r) => r.json()).then((j) => {
      const c = this.cfg, n = j.nose || {};
      if (isFinite(n.eclipticLon_deg)) c.noseLonDeg = n.eclipticLon_deg;
      if (isFinite(n.eclipticLat_deg)) c.noseLatDeg = n.eclipticLat_deg;
      if (isFinite(j.noseDistance_AU)) c.noseAU = j.noseDistance_AU;
      if (isFinite(j.tailFactor)) c.tailFactor = j.tailFactor;
      if (isFinite(j.shapePower)) c.shapePower = j.shapePower;
      if (j.fade && isFinite(j.fade.startAU)) c.fadeStartAU = j.fade.startAU;
      if (j.fade && isFinite(j.fade.fullAU)) c.fadeFullAU = j.fade.fullAU;
      if (j.info) this.info = Object.assign({}, heliosphereInfo, { debate: j.info });
      this.tour = j.tour || null;
      if (this.mesh) this._build(); // the shape may differ from the defaults
    }).catch(note);
  }
  _build() {
    const c = this.cfg;
    const b = (c.tailFactor - 1) / Math.pow(2, c.shapePower);
    const g = helioShellGeometry(b, c.shapePower, 72, 96);
    if (this.mesh) {
      this.mesh.geometry.dispose();
      this.mesh.geometry = g;
      return;
    }
    this.material = new ShaderMaterial({
      uniforms: { uK: { value: 0 }, uTime: { value: 0 }, logDepthBufFC: { value: 1 } },
      vertexShader: HELIO_VERT,
      fragmentShader: HELIO_FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide
    });
    materials.push(this.material);
    this.mesh = new Mesh(g, this.material);
    this.mesh.name = "heliosphere";
    this.mesh.matrixAutoUpdate = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    this.mesh.visible = false;
    this.parent.add(this.mesh);
  }
  // Ecliptic J2000 unit vector -> world frame (Earth-fixed, km axes).
  _eclToWorld(sky2, x, y, z, out) {
    const eps = 23.4392911 * Math.PI / 180, ce = Math.cos(eps), se = Math.sin(eps);
    const w = geographicFromEquatorial(
      RotateVector(rotationEqjEqd(sky2.date), { x, y: y * ce - z * se, z: y * se + z * ce }),
      sky2.gast
    );
    return out.set(w.x, w.y, w.z);
  }
  _noseEcl() {
    const d = Math.PI / 180, c = this.cfg;
    const lo = c.noseLonDeg * d, la = c.noseLatDeg * d;
    return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
  }
  // Shell axes in the world frame: X nose, Y toward ecliptic north.
  _axes(sky2) {
    const n = this._noseEcl();
    const X = this._eclToWorld(sky2, n[0], n[1], n[2], this._X).normalize();
    const Y = this._eclToWorld(sky2, 0, 0, 1, this._Y);
    Y.addScaledVector(X, -Y.dot(X)).normalize();
    this._Z.crossVectors(X, Y);
  }
  update(sky2, camera2) {
    const sun = this._sun.copy(sky2.sunDir).multiplyScalar(sky2.sunDistKm);
    const c = this.cfg;
    const dAU = camera2.position.distanceTo(sun) / AU_KM;
    const t = Math.min(1, Math.max(0, (dAU - c.fadeStartAU) / (c.fadeFullAU - c.fadeStartAU)));
    const k = t * t * (3 - 2 * t);
    if (k <= 0) {
      if (this.mesh) this.mesh.visible = false;
      return;
    }
    if (!this._asked) this._load();
    if (!this.mesh) this._build();
    this._axes(sky2);
    const s = c.noseAU * AU_KM, X = this._X, Y = this._Y, Z = this._Z;
    const m = this.mesh;
    m.matrix.set(
      X.x * s, Y.x * s, Z.x * s, sun.x,
      X.y * s, Y.y * s, Z.y * s, sun.y,
      X.z * s, Y.z * s, Z.z * s, sun.z,
      0, 0, 0, 1
    );
    m.matrixWorldNeedsUpdate = true;
    this.material.uniforms.uK.value = k;
    this.material.uniforms.uTime.value = performance.now() / 1e3 % 1e4;
    m.visible = true;
  }
  // Heliopause distance (AU) along a heliocentric ecliptic J2000 direction
  // (any length): a craft is outside when its distance is larger.
  surfaceAU(eclDir) {
    const c = this.cfg, n = this._noseEcl();
    const l = Math.hypot(eclDir[0], eclDir[1], eclDir[2]);
    const cs = (eclDir[0] * n[0] + eclDir[1] * n[1] + eclDir[2] * n[2]) / l;
    const b = (c.tailFactor - 1) / Math.pow(2, c.shapePower);
    return c.noseAU * (1 + b * Math.pow(1 - cs, c.shapePower));
  }
  // For the tour: centre (the Sun, world km), safe radius, view distance and
  // the direction from the centre to the camera (world unit vector).
  tourTarget(sky2) {
    const T = this.tour || {};
    const pos = new Vector3().copy(sky2.sunDir).multiplyScalar(sky2.sunDistKm);
    // default: side-on (ecliptic lon 165.7, lat 25), nose to one side
    const vd = T.viewDir_ecliptic || [-0.8782, 0.2239, 0.4226];
    const dir = this._eclToWorld(sky2, vd[0], vd[1], vd[2], new Vector3()).normalize();
    return {
      id: "heliosphere",
      pos,
      safeRadius: T.safeRadius_km || this.cfg.noseAU * this.cfg.tailFactor * AU_KM,
      viewDistance: T.viewDistance_km || 900 * AU_KM,
      viewDir: dir
    };
  }
}
