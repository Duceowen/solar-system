  // src/scene/earth.js
  let maxAniso = 8;
  let setGpuLimits = function setGpuLimits(renderer2) {
    maxAniso = renderer2.capabilities.getMaxAnisotropy() || 8;
    renderer2.outputColorSpace = SRGBColorSpace;
  };
  // A map drawn once on a canvas: once it is on the GPU the canvas is only
  // a second copy in memory (32 MB at 4096 x 2048), so it is shrunk away.
  // The part of the window being drawn: the whole of it, or one screen's
  // pane when the view is split across screens.
  let VIEW = { w: window.innerWidth, h: window.innerHeight, panes: 1, anySun: false };
  // The canvas is shrunk to 1 x 1 once on the GPU: keep its real size in
  // userData (texSize), for shaders that need it (texCR).
  let dropCanvasAfterUpload = function dropCanvasAfterUpload(tex) {
    if (tex.image) tex.userData.size = [tex.image.width, tex.image.height];
    tex.onUpdate = () => {
      const c = tex.image;
      if (c && c.getContext) {
        c.width = 1;
        c.height = 1;
      }
      tex.onUpdate = null;
    };
    return tex;
  };
  let polishTexture = function polishTexture(tex, color) {
    if (!tex) return tex;
    tex.wrapS = RepeatWrapping;
    tex.wrapT = ClampToEdgeWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = LinearMipmapLinearFilter;
    tex.magFilter = LinearFilter;
    tex.anisotropy = maxAniso;
    tex.colorSpace = NoColorSpace;
    tex.userData.srgb = !!color;
    tex.needsUpdate = true;
    return tex;
  };
  let QUALITY = [
    { seg: [96, 48], bump: 0, spec: 0 },
    { seg: [144, 72], bump: 1, spec: 1 },
    { seg: [192, 96], bump: 1, spec: 1 },
    { seg: [256, 128], bump: 1, spec: 1 }
  ];
  let SURF = (
    /* glsl */
    `
precision highp float;
uniform sampler2D uDay;
uniform sampler2D uNight;
uniform sampler2D uSpec;
uniform sampler2D uNormal;
uniform sampler2D uCloud;
uniform float uLights;
uniform float uBump;
uniform float uSpecOn;
uniform float uMoonBright;
uniform float uTideVis;
uniform float uCloudShadow;
uniform sampler2D uDetail;
uniform vec4 uDetailBox;
uniform float uDetailOn;
uniform float uDetailNight;
uniform float uSharpen;
uniform sampler2D uSnow;
uniform float uSnowOn;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform float uMoonAmp;
uniform float uSunAmp;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vLat;
varying float vLon;
${LOG_FRAG}
${MOON_ECLIPSE}
vec3 toLinear(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }
vec3 toSrgb(vec3 c) { return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2)); }
vec3 sharpened(sampler2D tex, vec2 uv, vec3 center) {
  vec2 t = vec2(dFdx(uv.x), dFdy(uv.y));
  vec3 blur = (
    texture2D(tex, uv + vec2(t.x, 0.0)).rgb +
    texture2D(tex, uv - vec2(t.x, 0.0)).rgb +
    texture2D(tex, uv + vec2(0.0, t.y)).rgb +
    texture2D(tex, uv - vec2(0.0, t.y)).rgb
  ) * 0.25;
  return clamp(center + (center - blur) * uSharpen, 0.0, 1.0);
}
void main() {
  vec3 Ng = normalize(vNormal);
  vec3 L = normalize(uSunDir);
  float muGeo = dot(Ng, L);
  vec3 N = Ng;
  if (uBump > 0.5) {
    vec2 nXY = texture2D(uNormal, vUv).xy * 2.0 - 1.0;
    vec3 mapN = vec3(nXY, sqrt(max(0.0, 1.0 - dot(nXY, nXY))));
    // Grazing sun picks up the ridges; overhead sun stays gentle.
    mapN.xy *= mix(0.9, 0.42, smoothstep(0.02, 0.5, max(muGeo, 0.0)));
    // Analytic east/north frame. Screen-space derivatives change per 2x2
    // pixel block and per triangle, which showed as faceted stitching.
    vec3 Tr = cross(vec3(0.0, 1.0, 0.0), Ng);
    float tl = length(Tr);
    vec3 T = tl > 1e-4 ? Tr / tl : vec3(0.0, 0.0, -1.0);
    vec3 B = cross(Ng, T);
    N = normalize(mat3(T, B, Ng) * normalize(mapN));
  }
  float mu = dot(N, L);
  // The day/night edge follows the smooth ellipsoid, not the bump map, so
  // terrain noise cannot fray the terminator. fwidth keeps it antialiased.
  float aa = fwidth(muGeo);
  float horizon = smoothstep(-0.012 - aa, 0.02 + aa, muGeo);
  float day = smoothstep(-0.05, 0.06, muGeo);
  // Low sun passes through more air: dimmer and warmer near the terminator.
  vec3 ext = vec3(0.010, 0.024, 0.058);
  vec3 trans = exp(-ext / (max(muGeo, 0.0) + 0.035)) / exp(-ext / 1.035);
  float diffuse = pow(clamp(mu, 0.0, 1.0), 0.78) * horizon;
  float skyAmb = 0.08 * smoothstep(-0.08, 0.30, muGeo);
  // Twilight: the ground beyond the terminator is lit faintly by the sky,
  // warm at first and fading to blue-grey by about 6 degrees below.
  float twil = smoothstep(-0.105, 0.0, muGeo) * (1.0 - smoothstep(0.0, 0.08, muGeo));
  vec3 twCol = mix(vec3(0.020, 0.024, 0.045), vec3(0.085, 0.048, 0.026), smoothstep(-0.05, 0.0, muGeo));
  vec3 lightCol = trans * diffuse + vec3(0.86, 0.93, 1.05) * skyAmb + twCol * twil * 1.5;
  // A solar eclipse: the Moon's shadow dims the sunlight and the sky with it.
  float ecl = moonEclipse(vWorld, L);
  lightCol *= ecl;
  vec3 dayRaw = texture2D(uDay, vUv).rgb;
  if (uSharpen > 0.001) dayRaw = sharpened(uDay, vUv, dayRaw);
  vec3 dayC = toLinear(dayRaw);
  vec3 nightRaw = texture2D(uNight, vUv).rgb;
  if (uDetailOn > 0.5 && vLon >= uDetailBox.x && vLon <= uDetailBox.z && vLat >= uDetailBox.y && vLat <= uDetailBox.w) {
    vec2 duv = vec2(
      (vLon - uDetailBox.x) / max(1e-4, uDetailBox.z - uDetailBox.x),
      (vLat - uDetailBox.y) / max(1e-4, uDetailBox.w - uDetailBox.y)
    );
    vec3 det = texture2D(uDetail, duv).rgb;
    float edge = smoothstep(0.0, 0.05, duv.x) * smoothstep(0.0, 0.05, duv.y);
    edge *= smoothstep(0.0, 0.05, 1.0 - duv.x) * smoothstep(0.0, 0.05, 1.0 - duv.y);
    if (det.r + det.g + det.b > 0.04) {
      if (uDetailNight > 0.5) nightRaw = mix(nightRaw, det, edge);
      else dayC = mix(dayC, toLinear(det), edge);
    }
  }
  // Today's snow (IMS, R) and sea ice (IMS north, Sea Ice Index south, G) on
  // the snow-free monthly ground. Lit like the ground under it, so it keeps
  // the terrain's shading; snow over dark forest stays a little greyer.
  float iceA = 0.0;
  if (uSnowOn > 0.5) {
    vec2 si = texture2D(uSnow, vUv).rg;
    float snowA = smoothstep(0.08, 0.7, si.r);
    float groundL = dot(dayC, vec3(0.2126, 0.7152, 0.0722));
    vec3 snowC = vec3(0.70, 0.73, 0.78) * mix(0.80, 1.0, smoothstep(0.01, 0.08, groundL));
    dayC = mix(dayC, snowC, snowA * 0.94);
    // Concentration 15 % and up, fading in toward full cover.
    iceA = smoothstep(0.15, 0.80, si.g);
    dayC = mix(dayC, vec3(0.56, 0.64, 0.75), iceA * 0.92);
  }
  // u increases to the east. East is -Z, so the sun's eastward part is -L.z
  // and the shadow on the ground sits on the other side of that.
  float cop = texture2D(uCloud, vUv + vec2(L.z, 0.0) * 0.003).r;
  dayC *= 1.0 - uCloudShadow * cop * smoothstep(0.05, 0.45, muGeo) * 0.55;
  vec3 lit = dayC * lightCol;
  vec3 nightC = toLinear(nightRaw);
  nightC *= 0.55 + nightC * 3.2;
  // City lights come on through dusk instead of switching at a hard line.
  float night = (1.0 - smoothstep(-0.07, 0.05, muGeo)) * uLights;
  float moon = uMoonBright * max(dot(N, normalize(uMoonDir)), 0.0) * (1.0 - day);
  vec3 color = lit + nightC * night + dayC * moon * 0.28;
  if (uSpecOn > 0.5) {
    float ocean = texture2D(uSpec, vUv).r * (1.0 - iceA);
    vec3 V = normalize(cameraPosition - vWorld);
    vec3 H = normalize(V + L);
    float spec = pow(max(dot(N, H), 0.0), 64.0) * ocean * smoothstep(0.0, 0.3, muGeo);
    color += vec3(1.0, 0.97, 0.92) * trans * spec * 0.9 * ecl;
    if (uTideVis > 0.5) {
      float pm = dot(normalize(vNormal), normalize(uMoonDir));
      float ps = dot(normalize(vNormal), normalize(uSunDir));
      float eta = uMoonAmp * (1.5 * pm * pm - 0.5) + uSunAmp * (1.5 * ps * ps - 0.5);
      float meters = eta * 6378137.0 * (0.7 / 0.6);
      float t = clamp(meters / 0.55, -1.0, 1.0);
      vec3 tideCol = mix(vec3(0.20, 0.45, 0.85), vec3(0.85, 0.38, 0.22), t * 0.5 + 0.5);
      color = mix(color, tideCol, ocean * 0.32);
    }
  }
  gl_FragColor = vec4(toSrgb(color), 1.0);
  logFrag();
}
`
  );
  let ATMO = (
    /* glsl */
    `
precision highp float;
uniform vec3 uSunDir;
varying vec3 vNormal;
varying vec3 vWorld;
${LOG_FRAG}
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 2.6);
  float mu = dot(N, normalize(uSunDir));
  float day = smoothstep(-0.02, 0.35, mu);
  float tw = smoothstep(-0.06, -0.01, mu) * (1.0 - smoothstep(0.0, 0.05, mu));
  vec3 col = vec3(0.28, 0.48, 0.92) * day;
  col = mix(col, vec3(0.55, 0.25, 0.12), tw * 0.35);
  float alpha = fres * (0.05 + 0.55 * day + 0.18 * tw);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
  logFrag();
}
`
  );
  let loadTex = function loadTex(url, color) {
    return new Promise((resolve) => {
      const loader = new TextureLoader();
      loader.load(url, (tex) => resolve(polishTexture(tex, color)), void 0, () => resolve(null));
    });
  };
  let hdPromise;
  let hdMap = function hdMap() {
    if (!hdPromise) {
      hdPromise = fetch("textures/hd.json").then((res) => res.ok ? res.json() : {}).catch(() => ({}));
    }
    return hdPromise;
  };
  let loadFirst = async function loadFirst(stem, color, quality) {
    const hd = await hdMap();
    const names = [];
    if ((quality | 0) >= 3 && hd[`${stem}-16k`]) names.push(`textures/${hd[`${stem}-16k`]}`);
    if ((quality | 0) >= 2 && hd[`${stem}-8k`]) names.push(`textures/${hd[`${stem}-8k`]}`);
    names.push(`textures/${stem}.jpg`);
    for (const url of names) {
      const tex = await loadTex(url, color);
      if (tex && tex.image && tex.image.width > 2) return tex;
    }
    return null;
  };
  let Earth = class extends Body2 {
    constructor(parent) {
      super("earth", parent);
      this.quality = -1;
      this.dayTex = null;
      this.nightTex = null;
      this.specTex = null;
      this.normalTex = null;
      this.cloudTex = placeholder(0, 0, 0, 0);
      this.group.name = "Earth";
      this._texTier = -1;
      this.setQuality(state.quality | 0);
      this._loadBase();
    }
    async _loadBase() {
      const q = this.quality | 0;
      const [day, night, spec, normal] = await Promise.all([
        loadFirst("earth-day", true, q),
        loadFirst("earth-night", true, q),
        loadFirst("earth-specular", false, 1),
        loadFirst("earth-normal", false, q)
      ]);
      this._texTier = q >= 3 ? 3 : q >= 2 ? 2 : 1;
      if (day) {
        this.dayTex = day;
        this.surf.uniforms.uDay.value = day;
      }
      if (night) {
        this.nightTex = night;
        this.surf.uniforms.uNight.value = night;
      }
      // (Performance pass) Single-channel maps stored as such: the specular
      // mask is read as .r only (R8); the normal map's z is rebuilt from x
      // and y (RG8). A quarter and a half of the GPU memory, same picture.
      if (spec) spec.format = RedFormat;
      if (normal) normal.format = RGFormat;
      if (spec) {
        this.specTex = spec;
        this.surf.uniforms.uSpec.value = spec;
      }
      if (normal) {
        this.normalTex = normal;
        this.surf.uniforms.uNormal.value = normal;
      }
      this._reportMemory();
    }
    _reportMemory() {
      const textures = [this.dayTex, this.nightTex, this.specTex, this.normalTex, this.cloudTex];
      let bytes = 0;
      const info = [];
      for (const tex of textures) {
        const img = tex && tex.image;
        const w = img && (img.width || img.image && img.image.width) || 0;
        const h = img && (img.height || img.image && img.image.height) || 0;
        if (!w || !h) continue;
        const n = Math.round(w * h * 4 * 4 / 3);
        bytes += n;
        info.push({ w, h, bytes: n });
      }
      if (window.__earth) {
        window.__earth.textures = info;
        window.__earth.vramBytes = bytes;
      }
    }
    setQuality(level) {
      const q = QUALITY[Math.max(0, Math.min(3, level | 0))];
      if (this.quality === level && this.surf) {
        this.surf.uniforms.uBump.value = q.bump;
        this.surf.uniforms.uSpecOn.value = q.spec;
        this.surf.uniforms.uSharpen.value = level > 0 ? 0.2 : 0;
        return;
      }
      const prev = this.quality;
      this.quality = level;
      const tierOf = (n) => n >= 3 ? 3 : n >= 2 ? 2 : 1;
      if (prev !== -1 && tierOf(level) !== tierOf(prev)) this._loadBase();
      const geo = makeSphere(q.seg[0], q.seg[1]);
      const prevDay = this.dayTex || (this.surf ? this.surf.uniforms.uDay.value : placeholder(12, 28, 64, 255));
      const prevNight = this.nightTex || (this.surf ? this.surf.uniforms.uNight.value : placeholder(0, 0, 0, 255));
      if (this.surface) this.group.remove(this.surface);
      if (this.atmoMesh) this.group.remove(this.atmoMesh);
      this.surf = new ShaderMaterial({
        uniforms: {
          uDay: { value: prevDay },
          uNight: { value: prevNight },
          uSpec: { value: this.specTex || placeholder(255, 255, 255, 255) },
          uNormal: { value: this.normalTex || placeholder(128, 128, 255, 255) },
          uCloud: { value: this.cloudTex },
          uLights: { value: 1 },
          uBump: { value: q.bump },
          uSpecOn: { value: q.spec },
          uMoonBright: { value: 0 },
          uTideVis: { value: 0 },
          uCloudShadow: { value: 1 },
          uDetail: { value: placeholder(0, 0, 0, 0) },
          uDetailBox: { value: new Vector4() },
          uDetailOn: { value: 0 },
          uDetailNight: { value: 0 },
          uSharpen: { value: level > 0 ? 0.2 : 0 },
          uSnow: { value: this.snowTex || placeholder(0, 0, 0, 0) },
          uSnowOn: { value: this.snowTex ? 1 : 0 },
          uSunDir: { value: new Vector3() },
          uMoonDir: { value: new Vector3() },
          uMoonAmp: { value: 0 },
          uSunAmp: { value: 0 },
          uShell: { value: 0 },
          logDepthBufFC: { value: 1 }
        },
        vertexShader: VERT,
        fragmentShader: SURF
      });
      bindDeform(this.surf, 0);
      this.surf.uniforms.uSunDir = deform.uSunDir;
      this.surf.uniforms.uMoonDir = deform.uMoonDir;
      this.surf.uniforms.uMoonAmp = deform.uMoonAmp;
      this.surf.uniforms.uSunAmp = deform.uSunAmp;
      this.surface = new Mesh(geo, this.surf);
      this.surface.frustumCulled = false;
      this.surface.renderOrder = 0;
      this.group.add(this.surface);
      this.currentGeo = geo;
      this.atmo = new ShaderMaterial({
        uniforms: {
          uSunDir: deform.uSunDir,
          uShell: { value: 0 },
          logDepthBufFC: { value: 1 },
          uExag: deform.uExag,
          uMoonAmp: deform.uMoonAmp,
          uSunAmp: deform.uSunAmp,
          uMoonDir: deform.uMoonDir,
          uRadiusKm: deform.uRadiusKm
        },
        vertexShader: VERT,
        fragmentShader: ATMO,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: FrontSide
      });
      bindDeform(this.atmo, 140);
      this.atmo.uniforms.uSunDir = deform.uSunDir;
      this.atmoMesh = new Mesh(geo, this.atmo);
      this.atmoMesh.frustumCulled = false;
      this.atmoMesh.renderOrder = 4;
      this.group.add(this.atmoMesh);
      this._geo = geo;
    }
    setDayTexture(tex) {
      polishTexture(tex, true);
      this.dayTex = tex;
      this.surf.uniforms.uDay.value = tex;
      this._reportMemory();
    }
    setSnowTexture(tex) {
      if (this.snowTex && this.snowTex !== tex) this.snowTex.dispose();
      this.snowTex = tex;
      this.surf.uniforms.uSnow.value = tex || placeholder(0, 0, 0, 0);
      this.surf.uniforms.uSnowOn.value = tex ? 1 : 0;
    }
    setCloudTexture(tex) {
      polishTexture(tex, false);
      this.cloudTex = tex;
      this.surf.uniforms.uCloud.value = tex;
      this._reportMemory();
    }
    update(sky2, settings) {
      deform.uExag.value = bulgeExaggeration();
      deform.uMoonAmp.value = sky2.moonAmp;
      deform.uSunAmp.value = sky2.sunAmp;
      deform.uMoonDir.value.copy(sky2.moonDir);
      deform.uSunDir.value.copy(sky2.sunDir);
      if (sky2.moonDistKm) deform.uMoonPos.value.copy(sky2.moonDir).multiplyScalar(sky2.moonDistKm);
      if (sky2.sunDistKm) deform.uSunAng.value = 696e3 / sky2.sunDistKm;
      this.surf.uniforms.uLights.value = settings.showLights ? 1 : 0;
      this.surf.uniforms.uMoonBright.value = sky2.moonBright;
      this.surf.uniforms.uTideVis.value = settings.showTide ? 1 : 0;
      this.surf.uniforms.uCloudShadow.value = settings.showClouds ? 1 : 0;
      this.atmoMesh.visible = settings.quality > 0;
      const ex = bulgeExaggeration();
      if (!this.moonLine) {
        this.moonLine = new Line(
          new BufferGeometry(),
          new LineBasicMaterial({ color: 11056324, transparent: true, opacity: 0.45 })
        );
        this.group.add(this.moonLine);
      }
      this.moonLine.visible = ex > 20;
      if (ex > 20) {
        const tip = sky2.moonDir.clone().multiplyScalar(12e3);
        this.moonLine.geometry.setFromPoints([new Vector3(0, 0, 0), tip]);
      }
    }
  };
  let placeholder = function placeholder(r, g, b, a) {
    const c = document.createElement("canvas");
    c.width = 2;
    c.height = 2;
    const g2 = c.getContext("2d");
    g2.fillStyle = `rgba(${r},${g},${b},${a / 255})`;
    g2.fillRect(0, 0, 2, 2);
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    return tex;
  };

