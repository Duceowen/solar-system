  // src/layers/clouds.js
  let MODEL_LATS = [-75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75];
  let MODEL_LONS = Array.from({ length: 24 }, (_, i) => -180 + i * 15);
  let GIBS2 ="https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi";
  let IR = [
    { layer: "GOES-East_ABI_Band13_Clean_Infrared", name: "GOES-East band 13" },
    { layer: "GOES-West_ABI_Band13_Clean_Infrared", name: "GOES-West band 13" }
  ];
  let FRAG = (
    /* glsl */
    `
precision highp float;
uniform sampler2D uCloudMap;
uniform sampler2D uPrecip;
uniform float uDepth;
uniform float uOpacity;
uniform float uSource;
uniform float uPrecipOn;
uniform float uMoonBright;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vLat;
varying float vLon;
${LOG_FRAG}
${MOON_ECLIPSE}
${EARTH_TONE}
${CLOUD_DRIFT}
float chash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float cnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(chash(i), chash(i + vec3(1, 0, 0)), f.x), mix(chash(i + vec3(0, 1, 0)), chash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(chash(i + vec3(0, 0, 1)), chash(i + vec3(1, 0, 1)), f.x), mix(chash(i + vec3(0, 1, 1)), chash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// The model gives only how much of each 1,500 km cell is cloudy, not where.
// Draw that share as broken cloud (patches of a fixed noise pattern) rather
// than as an even grey veil, which read as fog over the whole globe.
float modelCloud(float cover) {
  vec3 p = vec3(cos(vLat) * cos(vLon), sin(vLat), -cos(vLat) * sin(vLon));
  // Stretched east-west, as weather is, and warped so it swirls.
  vec3 q = p * vec3(1.0, 1.7, 1.0);
  q += 0.22 * vec3(cnoise(q * 3.0), cnoise(q * 3.0 + 7.1), cnoise(q * 3.0 + 13.7)) - 0.11;
  float n = cnoise(q * 4.0) * 0.42 + cnoise(q * 9.0) * 0.27 + cnoise(q * 21.0) * 0.18 + cnoise(q * 47.0) * 0.13;
  float t = mix(0.2, 0.8, clamp(cover, 0.0, 1.0));
  // Soft edges, and thinner toward them, like real cloud decks.
  float c = smoothstep(n - 0.13, n + 0.13, t);
  return c * c * (0.55 + 0.2 * cnoise(q * 90.0));
}
void main() {
  // The texture wraps in u; fract() here broke mip selection into a seam.
  vec2 uv = vUv - cloudDrift(texture2D(uCloudMap, vUv).g);
  float satOp = texture2D(uCloudMap, uv).r;
  float mask = texture2D(uCloudMap, uv).g;
  float model = modelCloud(texture2D(uModel, gridUv()).r);
  float op = satOp;
  if (uSource > 1.5) op = model;
  // Auto: the satellites everywhere they see (an older image is still truer
  // than the model), the model only where they do not reach, near the poles.
  else if (uSource < 0.5) op = mix(model * 0.7, satOp, mask);
  vec3 L = normalize(uSunDir);
  vec3 Ng = normalize(vNormal);
  float mu = dot(Ng, L);
  // Cloud tops sit kilometres up, so they stay lit a little past the ground
  // terminator, and catch the same reddened low sun.
  float day = smoothstep(-0.035, 0.22, mu);
  vec3 ext = vec3(0.010, 0.024, 0.058);
  vec3 sunTint = exp(-ext / (max(mu, 0.0) + 0.045)) / exp(-ext / 1.045);
  float dens = 1.0 - exp(-op * 2.0);
  dens /= 1.0 - exp(-2.0);
  float lit = pow(clamp((mu + 0.03) / 1.03, 0.0, 1.0), 0.65);
  // Depth. The map is infrared: the colder a top, the higher it is, so the
  // same value that says how thick the cloud is gives its height (0-12 km).
  // Slopes facing the Sun are brighter, and taller tops shade what is behind.
  if (uDepth > 0.5 && mu > -0.05 && op > 0.02 && uSource < 1.5) {
    vec3 Tr = cross(vec3(0.0, 1.0, 0.0), Ng);
    vec3 T = Tr / max(length(Tr), 1e-4);
    vec3 B = cross(Ng, T);
    float footKm = max(fwidth(vLat), 0.0) * 6371.0;
    float e = max(9.0, footKm * 1.2);
    vec2 de = kmToUv(vec2(e, 0.0)), dn = kmToUv(vec2(0.0, e));
    vec2 slope = vec2(texture2D(uCloudMap, uv + de).r - texture2D(uCloudMap, uv - de).r,
                      texture2D(uCloudMap, uv + dn).r - texture2D(uCloudMap, uv - dn).r) * 12.0 / (2.0 * e);
    vec3 Nc = normalize(Ng - (T * slope.x + B * slope.y) * 1.6);
    lit = clamp(lit + (dot(Nc, L) - mu) * 1.15, 0.04, 1.25);
    vec2 sunEN = vec2(dot(L, T), dot(L, B));
    float across = max(length(sunEN), 1e-3);
    float rise = max(mu, 0.02) / across;
    float block = 0.0;
    for (int i = 1; i <= 3; i++) {
      float km = max(14.0, footKm * 1.5) * float(i * i) * 0.6;
      float top = texture2D(uCloudMap, uv + kmToUv(sunEN / across * km)).r;
      block = max(block, smoothstep(0.0, 4.0, (top - op) * 12.0 - km * rise));
    }
    lit *= 1.0 - 0.62 * block;
  }
  // Thin cloud is greyer and lets the ground through; thick cloud is white.
  vec3 body = mix(vec3(0.62, 0.66, 0.72), vec3(0.93, 0.94, 0.95), dens);
  vec3 sun = body * (sunTint * lit + vec3(0.07, 0.09, 0.13) * day);
  // In the Moon's shadow the cloud tops lose their sunlight too.
  sun *= mix(1.0, moonEclipse(vWorld, L), day);
  float moon = uMoonBright * max(dot(Ng, normalize(uMoonDir)), 0.0);
  vec3 nightC = vec3(0.012, 0.017, 0.030) + vec3(0.022, 0.032, 0.054) * moon;
  vec3 col = earthTone(sun * EXPOSURE + nightC * (1.0 - day));
  if (uPrecipOn > 0.5) {
    float s = sin(vLat);
    float yN = 0.5 - log((1.0 + s) / max(1e-3, 1.0 - s)) / (12.5663706);
    float v = 1.0 - clamp(yN, 0.0, 1.0);
    float x = fract((vLon + 3.14159265) / 6.2831853);
    vec4 pr = texture2D(uPrecip, vec2(x, v));
    col = mix(col, vec3(0.45, 0.82, 1.0), pr.a * 0.75);
    dens = max(dens, pr.a * 0.6);
  }
  float alpha = dens * uOpacity * mix(0.30, 0.97, day);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
  logFrag();
}
`
  );
  let Clouds = class {
    constructor(earth2) {
      this.earth = earth2;
      this.time = null;
      this.canvas = document.createElement("canvas");
      const edge = (state.quality | 0) >= 2 ? 2048 : 1024;
      this.canvas.width = edge;
      this.canvas.height = edge / 2;
      this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });
      this.flow = dataTex(64, 32);
      this.wind = dataTex(MODEL_LONS.length, MODEL_LATS.length);
      this.model = dataTex(MODEL_LONS.length, MODEL_LATS.length);
      this.model.image.data.fill(0);
      this.precip = new DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
      this.precip.needsUpdate = true;
      this._geo = null;
      this._ensure();
    }
    _ensure() {
      if (this._geo === this.earth.currentGeo && this.mesh) return;
      this._geo = this.earth.currentGeo;
      if (this.mesh) this.earth.group.remove(this.mesh);
      const q = this.earth.quality;
      const seg = [[96, 48], [144, 72], [192, 96], [256, 128]][q] || [144, 72];
      this.mat = new ShaderMaterial({
        uniforms: {
          uCloudMap: { value: this.tex || dataTex(2, 2) },
          uFlow: { value: this.flow },
          uWind: { value: this.wind },
          uModel: { value: this.model },
          uPrecip: { value: this.precip },
          uAge: { value: 0 },
          uAdvect: { value: 1 },
          uDepth: { value: q > 0 ? 1 : 0 },
          uOpacity: { value: 0.85 },
          uSource: { value: 0 },
          uPrecipOn: { value: 0 },
          uMoonBright: { value: 0 },
          uShell: { value: 0 },
          logDepthBufFC: { value: 1 }
        },
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        side: FrontSide
      });
      bindDeform(this.mat, 16);
      this.mat.uniforms.uSunDir = deform.uSunDir;
      this.mat.uniforms.uMoonDir = deform.uMoonDir;
      this.mesh = new Mesh(makeSphere(seg[0], seg[1]), this.mat);
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = 2;
      this.earth.group.add(this.mesh);
    }
    start() {
      this.refresh();
      liveInterval(() => this.refresh(), 12 * 60 * 1e3);
      this._modelLoop();
      // Open-Meteo's model runs hourly; the grid is kept for three hours.
      liveInterval(() => this._modelLoop(), 3 * 3600 * 1e3 + 6e4);
    }
    async refresh() {
      const local = FORCE_LIVE ? null : await localCloud();
      if (local) {
        if (local.encoding === "opacity") this._useOpacityMap(local);
        else await this._fromImage(local.bmp, local.time, local.label);
        return;
      }
      if (await this._fromLive()) return;
      await this._fromGibsIr();
    }
    async _fromLive() {
      const q = state.quality | 0;
      const status = { at: (/* @__PURE__ */ new Date()).toISOString(), quality: q };
      try {
        const args = { width: q >= 3 ? 8192 : 4096, sharpen: q >= 2 };
        if (!this._clearSent) {
          // The page keeps the clear-sky reference; the worker may not reach storage.
          const saved = await kvGet("clear-sky-v1");
          args.clear = saved && saved.ref ? saved : null;
          this._clearSent = true;
        }
        const res = await live.call("clouds", args);
        if (res.clear) await kvSet("clear-sky-v1", res.clear);
        status.result = res.unchanged ? "unchanged" : res.method + " " + (res.sharpened || []).join("+");
        status.worker = live.mode;
        status.pageStored = !!res.clear;
        status.log = live.log.slice(-12);
        kvSet("live-status", JSON.stringify(status));
        if (res.unchanged && this.tex && this.tex.isDataTexture) return true;
        if (!res.rgba) return false;
        // (Performance pass) Only red and green are read: stored as RG8.
        const rgba = res.rgba, rg = new Uint8Array(res.width * res.height * 2);
        for (let i = 0, j = 0; j < rg.length; i += 4, j += 2) {
          rg[j] = rgba[i];
          rg[j + 1] = rgba[i + 1];
        }
        const tex = new DataTexture(rg, res.width, res.height, RGFormat, UnsignedByteType);
        tex.unpackAlignment = 2;
        tex.wrapS = RepeatWrapping;
        tex.colorSpace = NoColorSpace;
        tex.needsUpdate = true;
        const old = this.tex;
        this.tex = tex;
        this.earth.setCloudTexture(tex);
        if (this.mat) this.mat.uniforms.uCloudMap.value = tex;
        if (old && old.isDataTexture) old.dispose();
        this.time = res.time;
        const sharp = res.sharpened && res.sharpened.length ? `, sharpened with ${res.sharpened.join(" + ")}` : "";
        sources.cloud = {
          label: "NOAA GMGSI longwave infrared",
          detail: `Hourly global infrared from five geostationary satellites, worked out in the wallpaper (${res.method}${sharp}).`,
          time: res.time,
          license: "Public domain (NOAA/NESDIS GMGSI, NASA GIBS)"
        };
        return true;
      } catch (err) {
        note(err);
        status.error = String(err && err.message || err);
        status.log = live.log.slice(-12);
        kvSet("live-status", JSON.stringify(status));
        this._clearSent = false;
        return false;
      }
    }
    async _fromGibsIr() {
      const now = /* @__PURE__ */ new Date();
      let frame2 = null;
      let prev = null;
      for (let step = 0; step < 6 && !frame2; step++) {
        const t = new Date(now.getTime() - step * 10 * 60 * 1e3);
        const stamp = floor10(t);
        const parts = [];
        for (const sat of IR) {
          const bmp = await loadBitmap2(wms2(sat.layer, stamp));
          if (bmp) parts.push({ bmp, name: sat.name });
        }
        if (parts.length) frame2 = { parts, stamp };
      }
      if (!frame2) {
        sources.cloud = { label: "Model only", detail: "Satellite IR did not load", time: null, license: "Open-Meteo / NOAA GFS" };
        return;
      }
      const older = floor10(new Date(new Date(frame2.stamp).getTime() - 30 * 60 * 1e3));
      const prevParts = [];
      for (const sat of IR) {
        const bmp = await loadBitmap2(wms2(sat.layer, older));
        if (bmp) prevParts.push(bmp);
      }
      this._compose(frame2.parts.map((p) => p.bmp), prevParts);
      this.time = frame2.stamp;
      sources.cloud = {
        label: frame2.parts.map((p) => p.name).join(" + "),
        detail: "Infrared brightness mapped to cloud opacity. Gray surface is clear; colored cold tops are cloud.",
        time: frame2.stamp,
        license: "Public domain (NOAA), via NASA GIBS"
      };
    }
    _compose(frames, prevFrames) {
      const W = this.canvas.width;
      const H = this.canvas.height;
      const img = this.ctx.createImageData(W, H);
      for (const bmp of frames) blitOpacity(img, bmp, W, H);
      this.ctx.putImageData(img, 0, 0);
      if (!this.tex || this.tex.isDataTexture) {
        this.tex = new CanvasTexture(this.canvas);
        this.tex.format = RGFormat;
        this.tex.wrapS = RepeatWrapping;
        this.tex.colorSpace = NoColorSpace;
      }
      this.tex.needsUpdate = true;
      this.earth.setCloudTexture(this.tex);
      if (this.mat) this.mat.uniforms.uCloudMap.value = this.tex;
      if (prevFrames.length) {
        const prev = opacityGrid(prevFrames, 64, 32);
        const curr = opacityGrid(frames, 64, 32);
        const flow = blockMatch(prev, curr, 64, 32, 0.5);
        writeFlow(this.flow, flow, 64, 32);
      }
    }
    _useOpacityMap(local) {
      this.canvas.width = local.bmp.width;
      this.canvas.height = local.bmp.height;
      this.ctx.drawImage(local.bmp, 0, 0);
      if (!this.tex || this.tex.isDataTexture) {
        this.tex = new CanvasTexture(this.canvas);
        this.tex.format = RGFormat;
        this.tex.wrapS = RepeatWrapping;
        this.tex.colorSpace = NoColorSpace;
      }
      this.tex.needsUpdate = true;
      this.earth.setCloudTexture(this.tex);
      if (this.mat) this.mat.uniforms.uCloudMap.value = this.tex;
      this.time = local.time;
      sources.cloud = {
        label: local.label,
        detail: "Hourly global longwave infrared, already on a latitude/longitude grid. Cold tops are the opaque clouds.",
        time: local.time,
        license: "Public domain (NOAA/NESDIS GMGSI)"
      };
    }
    async _fromImage(bmp, time, label) {
      this._compose([bmp], []);
      this.time = time;
      sources.cloud = { label, detail: "Local cloud mosaic from the fetcher", time, license: "Public domain (NOAA)" };
    }
    update(settings, sky2) {
      this._ensure();
      if (!this.mat) return;
      const ageH = this.time ? (Date.now() - new Date(this.time).getTime()) / 36e5 : 0;
      this.mat.uniforms.uAge.value = Math.max(0, ageH);
      this.mat.uniforms.uAdvect.value = settings.cloudMotion ? 1 : 0;
      this.mat.uniforms.uOpacity.value = settings.cloudOpacity;
      this.mat.uniforms.uSource.value = settings.cloudSource;
      this.mat.uniforms.uPrecipOn.value = settings.showPrecip ? 1 : 0;
      this.mat.uniforms.uMoonBright.value = sky2.moonBright;
      this.mesh.visible = settings.showClouds && settings.cloudOpacity > 0.01;
      // The ground draws these clouds' shadows, and its glint uses the wind.
      const g = this.earth.surf && this.earth.surf.uniforms;
      if (g) {
        g.uFlow.value = this.flow;
        g.uWind.value = this.wind;
        g.uModel.value = this.model;
        g.uAge.value = this.mat.uniforms.uAge.value;
        g.uAdvect.value = this.mat.uniforms.uAdvect.value;
      }
      if (settings.showPrecip && !this._precipAt) this._loadPrecip();
    }
    // Open-Meteo's cloud cover, 10 m and 500 hPa wind on a 15 degree grid, in one
    // request for all 264 points. Shared by the displays through storage.
    async _modelLoop() {
      const key = "earthwall-cloud-model4";
      const W = MODEL_LONS.length;
      const H = MODEL_LATS.length;
      const apply = (m) => {
        writeModel(this.model, m.cover, m.w10);
        writeFlow(this.wind, m.wind, W, H);
      };
      try {
        const cached = JSON.parse(localStorage.getItem(key) || "null");
        if (cached && cached.cover && cached.cover.length === H && Date.now() - cached.t < 3 * 3600 * 1e3) {
          apply(cached);
          return;
        }
      } catch (err) {
      }
      try {
        const la = [];
        const lo = [];
        for (const lat of MODEL_LATS) for (const lon of MODEL_LONS) {
          la.push(lat);
          lo.push(lon);
        }
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${la.join(",")}&longitude=${lo.join(",")}&hourly=cloud_cover_low,cloud_cover_mid,cloud_cover_high,wind_speed_500hPa,wind_direction_500hPa,wind_speed_10m&wind_speed_unit=kmh&forecast_hours=1&timezone=UTC`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Open-Meteo clouds: HTTP ${res.status}`);
        const data = await res.json();
        const list = Array.isArray(data) ? data : [data];
        if (list.length !== W * H) throw new Error(`Open-Meteo clouds: ${list.length} of ${W * H} points`);
        const cover = MODEL_LATS.map(() => MODEL_LONS.map(() => 0));
        const wind = MODEL_LATS.map(() => MODEL_LONS.map(() => [0, 0]));
        const w10 = MODEL_LATS.map(() => MODEL_LONS.map(() => 0));
        list.forEach((d, k) => {
          const j = Math.floor(k / W);
          const i = k % W;
          const h = d && d.hourly;
          if (!h) return;
          // Total cover counts a veil of thin cirrus as overcast, which
          // painted whole oceans white: high cloud counts for a third.
          const f = (a) => (a && Number.isFinite(a[0]) ? a[0] / 100 : 0);
          const lo = f(h.cloud_cover_low);
          const mid = f(h.cloud_cover_mid);
          const hi = f(h.cloud_cover_high);
          cover[j][i] = 1 - (1 - lo) * (1 - mid) * (1 - 0.35 * hi);
          const sfc = h.wind_speed_10m && h.wind_speed_10m[0];
          if (Number.isFinite(sfc)) w10[j][i] = Math.round(sfc / 3.6 * 10) / 10;
          const spd = h.wind_speed_500hPa && h.wind_speed_500hPa[0];
          const dir = h.wind_direction_500hPa && h.wind_direction_500hPa[0];
          if (Number.isFinite(spd) && Number.isFinite(dir)) wind[j][i] = windToUv(spd, dir, MODEL_LATS[j]);
        });
        const m = { t: Date.now(), cover, wind, w10 };
        apply(m);
        try {
          localStorage.setItem(key, JSON.stringify(m));
        } catch (err) {
        }
      } catch (err) {
        // Leave the last good model (or none): never a made-up cover.
        note(err);
      }
    }
    async _loadPrecip() {
      this._precipAt = Date.now();
      try {
        const meta = await (await fetch("https://api.rainviewer.com/public/weather-maps.json")).json();
        const host = meta.host;
        const frame2 = meta.radar.past[meta.radar.past.length - 1];
        if (!frame2) return;
        const z = 2;
        const n = 4;
        const c = document.createElement("canvas");
        c.width = n * 256;
        c.height = n * 256;
        const g = c.getContext("2d");
        for (let y = 0; y < n; y++) {
          for (let x = 0; x < n; x++) {
            const url = `${host}${frame2.path}/256/${z}/${x}/${y}/2/1_1.png`;
            const bmp = await loadBitmap2(url);
            if (bmp) g.drawImage(bmp, x * 256, y * 256);
          }
        }
        this.precip = new CanvasTexture(c);
        this.precip.colorSpace = NoColorSpace;
        this.precip.needsUpdate = true;
        this.mat.uniforms.uPrecip.value = this.precip;
      } catch (err) {
        note("RainViewer radar did not load");
      }
    }
  };
  let wms2 = function wms2(layer, time) {
    const p = new URLSearchParams({
      SERVICE: "WMS",
      REQUEST: "GetMap",
      VERSION: "1.3.0",
      LAYERS: layer,
      FORMAT: "image/png",
      TRANSPARENT: "TRUE",
      CRS: "EPSG:4326",
      BBOX: "-90,-180,90,180",
      WIDTH: "1024",
      HEIGHT: "512",
      TIME: time
    });
    return `${GIBS2}?${p}`;
  };
  let floor10 = function floor10(date) {
    const d = new Date(date);
    d.setUTCSeconds(0, 0);
    d.setUTCMinutes(Math.floor(d.getUTCMinutes() / 10) * 10);
    return d.toISOString().replace(".000Z", "Z");
  };
  let loadBitmap2 = async function loadBitmap2(url) {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const blob = await res.blob();
      if (blob.size < 1500) return null;
      return await createImageBitmap(blob);
    } catch (err) {
      return null;
    }
  };
  let blitOpacity = function blitOpacity(dest, bmp, W, H) {
    const c = document.createElement("canvas");
    c.width = bmp.width;
    c.height = bmp.height;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(bmp, 0, 0);
    const src = g.getImageData(0, 0, c.width, c.height).data;
    const out = dest.data;
    for (let y = 0; y < H; y++) {
      const sy = Math.min(c.height - 1, Math.floor(y / H * c.height));
      for (let x = 0; x < W; x++) {
        const sx = Math.min(c.width - 1, Math.floor(x / W * c.width));
        const si = (sy * c.width + sx) * 4;
        const a = src[si + 3];
        if (a < 40) continue;
        const r = src[si] / 255, gc = src[si + 1] / 255, b = src[si + 2] / 255;
        const mx = Math.max(r, gc, b);
        const mn = Math.min(r, gc, b);
        const sat = mx - mn;
        let op = smooth(0.08, 0.42, sat);
        if (r > gc && r > b && sat > 0.12) op = Math.max(op, 0.9);
        if (sat < 0.06) op = smooth(0.72, 0.95, (r + gc + b) / 3) * 0.35;
        const di = (y * W + x) * 4;
        out[di] = Math.max(out[di], op * 255);
        out[di + 1] = 255;
        out[di + 3] = 255;
      }
    }
  };
  let opacityGrid = function opacityGrid(bitmaps, W, H) {
    const grid = new Float32Array(W * H);
    for (const bmp of bitmaps) {
      const c = document.createElement("canvas");
      c.width = W;
      c.height = H;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(bmp, 0, 0, W, H);
      const d = g.getImageData(0, 0, W, H).data;
      for (let i = 0; i < W * H; i++) {
        if (d[i * 4 + 3] < 40) continue;
        const r = d[i * 4], gc = d[i * 4 + 1], b = d[i * 4 + 2];
        const sat = (Math.max(r, gc, b) - Math.min(r, gc, b)) / 255;
        grid[i] = Math.max(grid[i], sat);
      }
    }
    return grid;
  };
  let blockMatch = function blockMatch(prev, curr, W, H, hours) {
    const flow = [];
    for (let y = 0; y < H; y++) {
      const row = [];
      for (let x = 0; x < W; x++) {
        let best = 0;
        let bx = 0;
        let by = 0;
        const c0 = curr[y * W + x];
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const xx = (x + dx + W) % W;
            const yy = Math.max(0, Math.min(H - 1, y + dy));
            const err = Math.abs(prev[yy * W + xx] - c0);
            const score2 = -err - 0.02 * (dx * dx + dy * dy);
            if (score2 > best || dx === 0 && dy === 0 && best === 0) {
              best = score2;
              bx = dx;
              by = dy;
            }
          }
        }
        const du = bx / W / Math.max(0.2, hours);
        const dv = -by / H / Math.max(0.2, hours);
        row.push([du, dv]);
      }
      flow.push(row);
    }
    return flow;
  };
  let writeFlow = function writeFlow(tex, flow, W, H) {
    const data = tex.image.data;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const f = flow[y][x];
        const i = (y * W + x) * 4;
        data[i] = Math.max(0, Math.min(255, (0.5 + f[0] / 0.04) * 255));
        data[i + 1] = Math.max(0, Math.min(255, (0.5 + f[1] / 0.04) * 255));
        data[i + 2] = 0;
        data[i + 3] = 255;
      }
    }
    tex.needsUpdate = true;
  };
  // Rows go south to north, as the texture's v does (row 0 is the bottom).
  // (The old version wrote them north to south, so the model's clouds were
  // upside down: the Southern Ocean's overcast lay over the Arctic.)
  // Red: cloud cover. Green: 10 m wind, 0-25 m/s (0 = not known).
  let writeModel = function writeModel(tex, grid, w10) {
    const H = grid.length;
    const W = grid[0].length;
    if (tex.image.width !== W || tex.image.height !== H) return;
    const data = tex.image.data;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const v = Math.max(0, Math.min(1, grid[y][x]));
        data[i] = v * 255;
        data[i + 1] = w10 && w10[y][x] > 0 ? Math.max(2, Math.min(255, w10[y][x] / 25 * 255)) : 0;
        data[i + 2] = 0;
        data[i + 3] = 255;
      }
    }
    tex.needsUpdate = true;
  };
  let windToUv = function windToUv(speedKmH, dirFrom, lat) {
    const to = (dirFrom + 180) * Math.PI / 180;
    const east = speedKmH * Math.sin(to);
    const north = speedKmH * Math.cos(to);
    const dLat = north / 111;
    const dLon = east / (111 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
    return [dLon / 360, dLat / 180];
  };
  let dataTex = function dataTex(w, h) {
    const data = new Uint8Array(w * h * 4);
    data.fill(128);
    const tex = new DataTexture(data, w, h);
    tex.colorSpace = NoColorSpace;
    tex.magFilter = LinearFilter;
    tex.minFilter = LinearFilter;
    tex.wrapS = RepeatWrapping;
    tex.needsUpdate = true;
    return tex;
  };
  let smooth = function smooth(a, b, x) {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  let sleep = function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  };
  let localCloud = async function localCloud() {
    try {
      const res = await fetch("textures/metadata.json?t=" + Date.now());
      if (!res.ok) return null;
      const meta = await res.json();
      const stamp = meta.cloud_time || meta.generated_at;
      const age = Date.now() - new Date(stamp).getTime();
      const globalFile = meta.cloud_image === "cloud-global.jpg";
      if (!stamp || age < 0 || age > (globalFile ? 3 * 60 * 60 * 1e3 : 40 * 60 * 1e3)) return null;
      const file = globalFile ? "cloud-global.jpg" : "cloud-live.jpg";
      const bmp = await loadBitmap2("textures/" + file + "?t=" + encodeURIComponent(stamp));
      if (!bmp) return null;
      return {
        bmp,
        time: stamp,
        label: meta.cloud_source || (globalFile ? "NOAA GMGSI longwave" : "Local IR mosaic"),
        encoding: meta.cloud_encoding || (globalFile ? "opacity" : "ir-color")
      };
    } catch (err) {
      return null;
    }
  };

  // src/layers/aurora.js
  // The aurora as light in the air from 95 to 320 km up, added up along each
  // line of sight, so curtains stand up at the edge of the globe and thin out
  // seen from above. Where, and how strong: NOAA's OVATION map, eased from one
  // update to the next. How restless: the Kp index right now. The fold pattern
  // inside the oval is a model: nobody maps single curtains worldwide.
  let VERT_AURORA = (
    /* glsl */
    `
attribute vec2 latlon;
varying vec3 vP;
varying vec3 vCam;
${DEFORM}
${LOG_VERT}
void main() {
  vP = earthSurface(latlon.x, latlon.y);
  vCam = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.0);
  logVert();
}
`
  );
  let FRAG2 = (
    /* glsl */
    `
precision highp float;
uniform sampler2D uAurora;
uniform sampler2D uAuroraOld;
uniform float uMix;
uniform float uIntensity;
uniform float uTime;
uniform float uAct;
uniform vec3 uSunDir;
varying vec3 vP;
varying vec3 vCam;
${LOG_FRAG}
const float RG = 6378.137;
const float LO = RG + 95.0;
const float HI = RG + 320.0;
// The north geomagnetic pole (IGRF-14, 2025: 80.8 N, 72.8 W): curtains line up
// with the magnetic field, not with the map.
const vec3 MAG = vec3(0.0473, 0.9871, 0.1527);
uniform highp sampler3D uNoise;
// Gradient noise, about -0.6 to 0.6, looked up from a small ready-made block
// (auroraNoise) that repeats every 16 cells: working it out here was slow.
float gnoise(vec3 x) {
  return (texture(uNoise, x / 16.0).r - 0.5) * 1.6;
}
float ovation(vec3 n) {
  vec2 uv = vec2(atan(-n.z, n.x) / 6.2831853 + 0.5, asin(clamp(n.y, -1.0, 1.0)) / 3.14159265 + 0.5);
  return mix(texture2D(uAuroraOld, uv).r, texture2D(uAurora, uv).r, uMix);
}
// Light given off at direction n, height h (km); stepKm: how coarse the walk is.
vec3 glow(vec3 n, float h, float stepKm) {
  if (abs(n.y) < 0.5) return vec3(0.0);
  float raw = ovation(n);
  if (raw < 0.03) return vec3(0.0);
  float night = 1.0 - smoothstep(-0.12, -0.02, dot(n, normalize(uSunDir)));
  if (night <= 0.0) return vec3(0.0);
  float a = pow(clamp((raw - 0.03) / 0.6, 0.0, 1.0), 1.15);
  float ml = asin(clamp(dot(n, MAG), -1.0, 1.0));
  vec3 e = normalize(n - MAG * dot(n, MAG));
  // Large slow bends, then tighter folds; both livelier in a storm.
  float t = uTime * 0.013;
  // Folded through the place itself, not just along the arc, so arcs part,
  // join and curl instead of running side by side like contour lines.
  vec3 w = n * 11.0 + vec3(0.0, t, 0.0);
  float bend = gnoise(e * 3.1 + vec3(0.0, t, 0.0)) * 1.6 + (0.5 + 1.1 * uAct) * gnoise(w) + (0.12 + 0.35 * uAct) * gnoise(n * 34.0 + vec3(t * 2.0, 0.0, 3.0));
  float lane = degrees(abs(ml)) * 0.30 + bend * 1.5;
  float r1 = 1.0 - min(1.0, 2.6 * abs(gnoise(vec3(lane, e.xz * 2.7 + t * 0.6))));
  float r2 = 1.0 - min(1.0, 2.6 * abs(gnoise(vec3(lane * 1.9 + 5.3, e.zx * 6.1 - t))));
  float soft = smoothstep(12.0, 120.0, stepKm);
  float sheets = pow(r1, mix(9.0, 3.0, soft)) + 0.55 * pow(r2, mix(8.0, 3.0, soft));
  // Bright and dark stretches along an arc, that come and go.
  float along = smoothstep(-0.28, 0.32, gnoise(n * 8.0 + vec3(11.0, t * 2.2, 0.0)));
  // Fine rays along the field: some reach higher than others.
  float rays = 0.5 + 0.8 * gnoise(n * 120.0 + vec3(t * 9.0, bend * 2.0, 0.0));
  float amt = a * (0.13 + sheets * mix(0.12, 1.25, along) * mix(0.7 + 0.6 * rays, 1.0, soft));
  // Oxygen's green, sharp below and fading upward; its red high up, mostly in
  // storms; nitrogen's violet fringe under the strongest curtains.
  float top = mix(26.0, 62.0, rays * along);
  float g = smoothstep(97.0, 112.0, h) * exp(-max(h - 112.0, 0.0) / top);
  float r = smoothstep(170.0, 235.0, h) * (0.05 + 0.40 * smoothstep(0.30, 0.85, raw));
  float v = smoothstep(94.0, 99.0, h) * (1.0 - smoothstep(104.0, 116.0, h)) * smoothstep(0.35, 0.8, raw);
  return amt * night * (vec3(0.10, 1.0, 0.42) * g + vec3(1.0, 0.10, 0.20) * r + vec3(0.62, 0.22, 1.0) * v * 0.9);
}
void main() {
  vec3 k = vec3(1.0, 1.00336409, 1.0);
  vec3 q = vP * k;
  vec3 d = normalize(q - vCam * k);
  vec3 m = q - d * dot(q, d);
  float rm = length(m);
  if (rm >= HI) discard;
  // Near side, and the far side too where the ground is not in the way.
  float o = sqrt((HI - rm) * (HI + rm));
  float i0 = rm < LO ? sqrt((LO - rm) * (LO + rm)) : 0.0;
  float len = o - i0;
  bool past = rm > RG;
  float camT = dot(vCam * k - m, d);
  float total = past ? 2.0 * len : len;
  float dt = total / float(STEPS);
  // Nothing in this direction? A few looks at the map settle it cheaply.
  float any = 0.0;
  for (int j = 0; j < 5; j++) {
    float s = (float(j) + 0.5) / 5.0 * total;
    float t = s < len ? -o + s : i0 + s - len;
    any = max(any, ovation(normalize(m + d * t)));
  }
  if (any < 0.02) discard;
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 sum = vec3(0.0);
  for (int j = 0; j < STEPS; j++) {
    float s = (float(j) + jit) * dt;
    float t = s < len ? -o + s : i0 + s - len;
    if (t < camT) continue;
    vec3 p = m + d * t;
    float r = length(p);
    sum += glow(p / r, r - RG, dt * sqrt(max(0.0, 1.0 - pow(dot(p / r, d), 2.0)))) * dt;
  }
  // Long sight lines at the edge brighten the light, but only so far.
  vec3 c = sum / 46.0 * uIntensity;
  // Rolled off by its strongest colour, so bright folds stay green or red.
  float peak = max(c.r, max(c.g, c.b));
  c *= (1.0 - exp(-peak * 1.15)) / max(peak, 1e-4);
  if (max(c.r, max(c.g, c.b)) < 0.004) discard;
  gl_FragColor = vec4(c, 1.0);
  logFrag();
}
`
  );
  // 96 x 96 x 96, one byte each (under 1 MB), made once.
  let auroraNoiseTex = null;
  let auroraNoise = function auroraNoise() {
    if (auroraNoiseTex) return auroraNoiseTex;
    const C = 16, K = 6, N = C * K, grad = new Float32Array(C * C * C * 3);
    // A fixed shuffle, so every display draws the same folds.
    let seed = 20261225;
    for (let i = 0; i < grad.length; i++) {
      seed = Math.imul(seed ^ seed >>> 15, 2246822519) + 1013904223 | 0;
      grad[i] = ((seed ^ seed >>> 13) >>> 0) / 4294967296 * 2 - 1;
    }
    const out = new Uint8Array(N * N * N), fr = [], fu = [];
    for (let i = 0; i < K; i++) {
      const f = i / K;
      fr.push(f);
      fu.push(f * f * f * (f * (f * 6 - 15) + 10));
    }
    let o = 0;
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const cx = x / K | 0, cy = y / K | 0, cz = z / K | 0, ax = x % K, ay = y % K, az = z % K;
      let v = 0;
      for (let k = 0; k < 8; k++) {
        const dx = k & 1, dy = k >> 1 & 1, dz = k >> 2;
        const g = (((cz + dz) % C * C + (cy + dy) % C) * C + (cx + dx) % C) * 3;
        v += (dx ? fu[ax] : 1 - fu[ax]) * (dy ? fu[ay] : 1 - fu[ay]) * (dz ? fu[az] : 1 - fu[az]) * (grad[g] * (fr[ax] - dx) + grad[g + 1] * (fr[ay] - dy) + grad[g + 2] * (fr[az] - dz));
      }
      out[o++] = Math.max(0, Math.min(255, (v / 1.6 + 0.5) * 255 + 0.5));
    }
    const t = new Data3DTexture(out, N, N, N);
    t.format = RedFormat;
    t.type = UnsignedByteType;
    t.minFilter = t.magFilter = LinearFilter;
    t.wrapS = t.wrapT = t.wrapR = RepeatWrapping;
    t.unpackAlignment = 1;
    t.colorSpace = NoColorSpace;
    t.needsUpdate = true;
    auroraNoiseTex = t;
    return t;
  };
  let Aurora = class {
    constructor(earth2) {
      this.earth = earth2;
      // The newest map, and the one before it to ease over from.
      this.tex = this._map();
      this.old = this._map();
      this.mix = 1;
      this.mixAt = 0;
      this.act = 0.2;
      this._geo = null;
      this.t0 = performance.now();
    }
    _map() {
      const tex = new DataTexture(new Uint8Array(360 * 181 * 4), 360, 181);
      tex.colorSpace = NoColorSpace;
      tex.magFilter = LinearFilter;
      tex.minFilter = LinearFilter;
      tex.wrapS = RepeatWrapping;
      tex.flipY = true;
      tex.needsUpdate = true;
      return tex;
    }
    _ensure() {
      if (this.mesh && this._geo === this.earth.currentGeo) return;
      this._geo = this.earth.currentGeo;
      if (this.mesh) this.earth.group.remove(this.mesh);
      const seg = [[64, 32], [96, 48], [128, 64], [160, 80]][this.earth.quality] || [96, 48];
      this.mat = new ShaderMaterial({
        defines: { STEPS: [10, 14, 18, 26][this.earth.quality] || 16 },
        uniforms: {
          uAurora: { value: this.tex },
          uAuroraOld: { value: this.old },
          uMix: { value: 1 },
          uNoise: { value: auroraNoise() },
          uAct: { value: 0.2 },
          uIntensity: { value: 0.85 },
          uTime: { value: 0 },
          uShell: { value: 0 },
          logDepthBufFC: { value: 1 }
        },
        vertexShader: VERT_AURORA,
        fragmentShader: FRAG2,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending
      });
      bindDeform(this.mat, 325);
      this.mat.uniforms.uSunDir = deform.uSunDir;
      this.mesh = new Mesh(makeSphere(seg[0], seg[1]), this.mat);
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = 3;
      this.earth.group.add(this.mesh);
    }
    start() {
      this.refresh();
      liveInterval(() => this.refresh(), 5 * 60 * 1e3);
      this._kp();
      liveInterval(() => this._kp(), 5 * 60 * 1e3);
    }
    async refresh() {
      try {
        const res = await fetch("https://services.swpc.noaa.gov/json/ovation_aurora_latest.json");
        if (!res.ok) throw new Error("OVATION " + res.status);
        const json = await res.json();
        const first = !this.mapTime;
        const time = json["Forecast Time"] || json["Observation Time"];
        if (time && time === this.mapTime) return;
        this.mapTime = time;
        const spare = this.old;
        this.old = this.tex;
        this.tex = spare;
        const data = this.tex.image.data;
        data.fill(0);
        let max = 0;
        for (const row of json.coordinates) {
          // OVATION longitudes run 0..359 east; texture column 0 is 180W (u=0 in the shader).
          // Without the +180 the oval was drawn half a world away.
          const lon = ((row[0] + 180) % 360 + 360) % 360;
          const lat = row[1];
          const v = row[2];
          if (v > max) max = v;
          const x = Math.max(0, Math.min(359, Math.round(lon)));
          const y = Math.max(0, Math.min(180, Math.round(90 - lat)));
          const i = (y * 360 + x) * 4;
          const c = Math.max(0, Math.min(255, v * 2.55));
          data[i] = c;
          data[i + 1] = c;
          data[i + 2] = c;
          data[i + 3] = 255;
        }
        this.tex.needsUpdate = true;
        this.mixAt = first ? 0 : performance.now();
        sources.aurora = {
          label: "OVATION Prime",
          detail: `Forecast ${json["Forecast Time"] || ""}. Peak grid value ${Math.round(max)}.`,
          time: json["Forecast Time"] || json["Observation Time"],
          license: "Public domain (NOAA SWPC)"
        };
      } catch (err) {
        note(err);
      }
    }
    async _kp() {
      try {
        const latest = await (await fetch("https://services.swpc.noaa.gov/json/planetary_k_index_1m.json")).json();
        const row = latest[latest.length - 1];
        sources.kp = { value: row.estimated_kp, text: row.kp, time: row.time_tag };
        const fc = await (await fetch("https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json")).json();
        const storms = [];
        for (const item of fc) {
          if (!item || !item.time_tag) continue;
          const kp = Number(item.kp);
          const scale = item.noaa_scale;
          if (item.observed === "predicted" && (kp >= 5 || scale)) {
            const g = scale || `G${Math.min(5, Math.max(1, Math.floor(kp - 4)))}`;
            storms.push({
              t: new Date(item.time_tag),
              title: `Geomagnetic storm ${g}`,
              detail: `Predicted Kp ${kp}`
            });
          }
        }
        sources.kpForecast = storms;
        sources.storm = storms[0] || ((sources.kp.value || 0) >= 5 ? { title: `Geomagnetic storm Kp ${sources.kp.value}`, t: new Date(sources.kp.time) } : null);
      } catch (err) {
        note(err);
      }
    }
    update(settings) {
      this._ensure();
      this.mesh.visible = settings.showAurora;
      this.mat.uniforms.uIntensity.value = settings.auroraIntensity;
      const now = performance.now(), u = this.mat.uniforms;
      // A new map eases in over a minute, and so does a change of Kp.
      u.uAurora.value = this.tex;
      u.uAuroraOld.value = this.old;
      u.uMix.value = this.mixAt ? Math.min(1, (now - this.mixAt) / 6e4) : 1;
      const kp = sources.kp && Number.isFinite(sources.kp.value) ? sources.kp.value : 1.5;
      const dt = Math.min(1, (now - (this._last || now)) / 1e3);
      this._last = now;
      this.act += (Math.min(1, kp / 7) - this.act) * Math.min(1, dt / 20);
      u.uAct.value = this.act;
      // The pattern's own clock, so a change of pace never makes it jump.
      this.clock = (this.clock === void 0 ? Date.now() / 1e3 % 7200 : this.clock) + dt * (0.4 + 1.4 * this.act);
      u.uTime.value = this.clock;
    }
  };

  // src/layers/lightning.js
  // Real flashes from NOAA's GOES Geostationary Lightning Mapper (GOES-19 East,
  // GOES-18 West). The live worker reads each new 20 s L2 LCFA file (jsfive)
  // every 20 s, only while the Earth is on screen. Flashes replay at their
  // real times about a minute late (a file appears ~20 s after it ends): full
  // brightness for the flash's own duration (0.1 to 0.3 s), then gone within
  // 3 s. A flash seen by both satellites (within 0.1 deg and 0.5 s) is drawn
  // once. GLM sees the Americas and the oceans on either side only; nothing
  // is drawn anywhere else.
  let GLM_DELAY = 60e3;
  let GLM_CAP = 16384;
  let VERT2 = (
    /* glsl */
    `
attribute float aT;
attribute float aDur;
attribute float aSize;
varying float vA;
uniform float uNow;
uniform float uPxPerKm;
uniform float uIntensity;
uniform vec3 uSunDir;
${LOG_VERT}
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float age = uNow - aT;
  float peak = clamp(aDur, 0.1, 0.3);
  float a = 0.0;
  float grow = 1.0;
  if (aDur < 0.0) {
    // Saved flashes shown while offline: faint, still dots.
    a = 0.16;
    grow = 0.5;
  } else if (age >= 0.0 && age < 3.0) {
    if (age < peak) {
      // A flash flickers as its strokes come and go.
      a = 0.75 + 0.25 * sin(age * 95.0 + position.x * 0.37);
    } else {
      a = 0.42 * exp(-(age - peak) / 0.5) * (1.0 - smoothstep(2.0, 3.0, age));
      grow = 0.7;
    }
  }
  vec3 nW = normalize(mat3(modelMatrix) * normalize(position));
  vec3 nView = normalize(normalMatrix * normalize(position));
  float facing = dot(nView, normalize(-mv.xyz));
  // Bright on the night side, dimmer in daylight.
  float mu = dot(nW, normalize(uSunDir));
  a *= mix(1.0, 0.38, smoothstep(-0.05, 0.15, mu)) * smoothstep(0.03, 0.3, facing) * uIntensity;
  vA = a;
  float px = aSize * 2.0 * uPxPerKm / max(length(mv.xyz), 1.0);
  gl_PointSize = a > 0.004 ? clamp(px * grow, 1.5, 9.0) : 0.0;
  logVert();
}
`
  );
  let FRAG3 = (
    /* glsl */
    `
precision highp float;
varying float vA;
${LOG_FRAG}
void main() {
  if (vA < 0.004) discard;
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float d = dot(p, p);
  if (d > 1.0) discard;
  float core = exp(-d * 3.2);
  vec3 col = mix(vec3(0.68, 0.79, 1.0), vec3(1.0), core * 0.65);
  gl_FragColor = vec4(col, vA * core);
  logFrag();
}
`
  );
  let Lightning = class {
    constructor(earth2) {
      this.earth = earth2;
      this.points = null;
      this.mat = null;
      this.epoch = Date.now();
      this.head = 0;
      this.last = {};
      this.on = false;
      this.busy = false;
      this.offline = false;
      this.recent = /* @__PURE__ */ new Map();
      this.newestMs = 0;
      this.busiest = null;
      this.savedAt = 0;
      this.stats = { since: Date.now(), bytes: 0, files: 0, flashes: 0, dupes: 0, perFile: [] };
      sources.lightning = {
        label: "NOAA GOES GLM",
        detail: "Each flash is a real lightning flash seen from space by a NOAA GOES weather satellite, about a minute ago.",
        time: null,
        license: "Public domain (NOAA GOES GLM)"
      };
    }
    start() {
      this._build();
      setInterval(() => this.tick(), 20e3);
      setTimeout(() => this.tick(), 2e3);
    }
    _build() {
      const geo = new BufferGeometry();
      const attr = (n) => {
        const a = new Float32BufferAttribute(new Float32Array(GLM_CAP * n), n);
        return a;
      };
      geo.setAttribute("position", attr(3));
      geo.setAttribute("aT", attr(1));
      geo.setAttribute("aDur", attr(1));
      geo.setAttribute("aSize", attr(1));
      geo.getAttribute("aT").array.fill(-1e6);
      geo.setDrawRange(0, 0);
      this.mat = new ShaderMaterial({
        uniforms: {
          uNow: { value: 0 },
          uPxPerKm: { value: 1e3 },
          uIntensity: { value: 0.75 },
          uSunDir: deform.uSunDir,
          logDepthBufFC: { value: 1 }
        },
        vertexShader: VERT2,
        fragmentShader: FRAG3,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending
      });
      materials.push(this.mat);
      this.points = new Points(geo, this.mat);
      this.points.frustumCulled = false;
      this.points.renderOrder = 5;
      this.earth.group.add(this.points);
    }
    _wanted() {
      return state.showLightning && !offsetActive() && !isWallpaperPaused() && !!VIEW.earthOnScreen;
    }
    async tick() {
      if (!this._wanted()) {
        // Off screen: fetch nothing. Next time, start again from the newest file.
        this.on = false;
        return;
      }
      if (this.busy) return;
      this.busy = true;
      if (!this.on) {
        this.on = true;
        this.last = {};
      }
      let ok = 0;
      try {
        const got = await Promise.all(["G19", "G18"].map((sat) => live.call("glm", { sat, after: this.last[sat] || null, first: 4, max: 4 }).catch((err) => (note(err), null))));
        for (const r of got) {
          if (!r) continue;
          ok++;
          if (r.last) this.last[r.sat] = r.last;
          this.stats.bytes += r.bytes || 0;
          for (const f of r.files) this._add(f, r.sat);
        }
      } finally {
        this.busy = false;
      }
      if (ok) {
        if (this.offline) this._clear();
        this.offline = false;
        this._prune();
        this._summary();
        if (Date.now() - this.savedAt > 60e3) this._save();
      } else if (!this.newestMs) {
        await this._restore();
      }
    }
    _clear() {
      const g = this.points.geometry;
      g.getAttribute("aT").array.fill(-1e6);
      g.getAttribute("aDur").array.fill(0);
      g.getAttribute("aT").needsUpdate = true;
      g.getAttribute("aDur").needsUpdate = true;
    }
    // Same flash seen by both satellites: within 0.1 deg and 0.5 s.
    _dupe(lat, lon, t, sat) {
      const ci = Math.round(lat * 10), cj = Math.round(lon * 10);
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          const list = this.recent.get((ci + di) * 4e3 + (cj + dj));
          if (!list) continue;
          for (const e of list) {
            if (e.sat !== sat && Math.abs(e.t - t) < 500 && Math.abs(e.lat - lat) < 0.1 && Math.abs(e.lon - lon) < 0.1) return true;
          }
        }
      }
      const key = ci * 4e3 + cj;
      const list = this.recent.get(key);
      const e = { lat, lon, t, sat };
      if (list) list.push(e);
      else this.recent.set(key, [e]);
      return false;
    }
    _prune() {
      const cut = Date.now() - 4 * 6e4;
      for (const [k, list] of this.recent) {
        const keep = list.filter((e) => e.t > cut);
        if (keep.length) this.recent.set(k, keep);
        else this.recent.delete(k);
      }
    }
    _add(f, sat) {
      const g = this.points.geometry;
      const P = g.getAttribute("position").array, T = g.getAttribute("aT").array;
      const D = g.getAttribute("aDur").array, S = g.getAttribute("aSize").array;
      const a = f.flashes;
      let kept = 0;
      for (let i = 0; i < a.length; i += 5) {
        const lat = a[i], lon = a[i + 1], t0 = a[i + 2], t1 = a[i + 3], area = a[i + 4];
        if (this._dupe(lat, lon, t0, sat)) {
          this.stats.dupes++;
          continue;
        }
        const p = geoPoint(lat, lon);
        // In the storm, just under the 16 km cloud layer, not above it.
        p.addScaledVector(p.clone().normalize(), 10);
        const h = this.head;
        P[h * 3] = p.x;
        P[h * 3 + 1] = p.y;
        P[h * 3 + 2] = p.z;
        T[h] = (t0 - this.epoch) / 1e3;
        D[h] = Math.max(0, (t1 - t0) / 1e3);
        // Size from the flash's real area, within tight limits.
        S[h] = Math.max(4, Math.min(22, Math.sqrt(Math.max(area, 1) / Math.PI)));
        this.head = (h + 1) % GLM_CAP;
        if (t0 > this.newestMs) this.newestMs = t0;
        kept++;
      }
      this.stats.files++;
      this.stats.flashes += kept;
      this.stats.perFile.push({ sat, file: f.key.slice(f.key.lastIndexOf("_s") + 1, f.key.lastIndexOf("_e")), flashes: f.n, kept });
      if (this.stats.perFile.length > 40) this.stats.perFile.shift();
      for (const n of ["position", "aT", "aDur", "aSize"]) g.getAttribute(n).needsUpdate = true;
      g.setDrawRange(0, GLM_CAP);
    }
    _summary() {
      // Flashes of the last minute (as shown), and the busiest 5-degree box.
      const g = this.points.geometry;
      const T = g.getAttribute("aT").array, P = g.getAttribute("position").array;
      const now = (Date.now() - GLM_DELAY - this.epoch) / 1e3;
      const bins = /* @__PURE__ */ new Map();
      let n = 0;
      for (let i = 0; i < GLM_CAP; i++) {
        const age = now - T[i];
        if (age < 0 || age > 60) continue;
        n++;
        const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
        const ll = latLonOf(new Vector3(x, y, z));
        const k = Math.floor(ll.lat / 5) * 1e3 + Math.floor(ll.lon / 5);
        const b = bins.get(k) || { n: 0, lat: 0, lon: 0 };
        b.n++;
        b.lat += ll.lat;
        b.lon += ll.lon;
        bins.set(k, b);
      }
      let best = null;
      for (const b of bins.values()) if (!best || b.n > best.n) best = b;
      this.busiest = best && best.n >= 3 ? { lat: best.lat / best.n, lon: best.lon / best.n, flashes: best.n, at: Date.now() - GLM_DELAY } : null;
      const hours = Math.max(1 / 60, (Date.now() - this.stats.since) / 36e5);
      this.stats.mbPerHour = this.stats.bytes / 1048576 / hours;
      if (window.__earth) window.__earth.glm = this.stats;
      sources.lightning = {
        label: "NOAA GOES-19 and GOES-18 GLM",
        detail: `Each flash is a real lightning flash seen from space by a NOAA GOES weather satellite, about a minute ago. Lightning from the last minute: ${n.toLocaleString("en-US")} flashes.`,
        time: new Date(this.newestMs).toISOString(),
        license: "Public domain (NOAA GOES GLM)"
      };
    }
    async _save() {
      this.savedAt = Date.now();
      const g = this.points.geometry;
      const T = g.getAttribute("aT").array, P = g.getAttribute("position").array;
      const cut = (this.newestMs - 60e3 - this.epoch) / 1e3;
      const pts = [];
      for (let i = 0; i < GLM_CAP && pts.length < 9e3; i++) if (T[i] > cut) pts.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
      await kvSet("glm-last", { t: this.newestMs, p: new Float32Array(pts) });
    }
    async _restore() {
      const saved = await kvGet("glm-last");
      if (!saved || !saved.p || this.offline) return;
      this.offline = true;
      const g = this.points.geometry;
      const P = g.getAttribute("position").array, D = g.getAttribute("aDur").array, S = g.getAttribute("aSize").array;
      const n = Math.min(GLM_CAP, saved.p.length / 3);
      P.set(saved.p.subarray(0, n * 3));
      for (let i = 0; i < n; i++) {
        D[i] = -1;
        S[i] = 6;
      }
      for (const k of ["position", "aDur", "aSize"]) g.getAttribute(k).needsUpdate = true;
      g.setDrawRange(0, n);
      sources.lightning = {
        label: "NOAA GOES GLM (saved)",
        detail: `No connection. Faint dots: lightning flashes saved from ${new Date(saved.t).toISOString().slice(0, 16).replace("T", " ")} UTC, not live.`,
        time: new Date(saved.t).toISOString(),
        license: "Public domain (NOAA GOES GLM)"
      };
    }
    update(settings, sky2) {
      if (!this.points) return;
      this.points.visible = settings.showLightning && !offsetActive();
      this.mat.uniforms.uIntensity.value = settings.lightningIntensity;
      this.mat.uniforms.uNow.value = (Date.now() - GLM_DELAY - this.epoch) / 1e3;
      // Close to the Earth each flash is a big, bright event: draw it smoothly.
      // (Further out the idle rate still shows every flash: each is lit 0.1-0.3 s.)
      if (this.points.visible && VIEW.earthOnScreen && this.on && state.altitudeKm < 4e3) requestRate(state.performanceMode ? 12 : 24, "lightning", 400);
      const fov = camera && camera.fov ? camera.fov : 40;
      this.mat.uniforms.uPxPerKm.value = (VIEW.h || window.innerHeight) * (renderer ? renderer.getPixelRatio() : 1) / (2 * Math.tan(fov * Math.PI / 360));
      // Came back on screen: fetch now instead of waiting up to 20 s.
      if (!this.on && !this.busy && this._wanted() && Date.now() - (this._kick || 0) > 5e3) {
        this._kick = Date.now();
        this.tick();
      }
    }
  };
  let loadJson = async function loadJson(url) {
    try {
      const res = await fetch(url + "?t=" + Date.now());
      if (!res.ok) return null;
      return await res.json();
    } catch (err) {
      return null;
    }
  };
  let fresh = function fresh(iso, minutes) {
    if (!iso) return false;
    return Date.now() - new Date(iso).getTime() < minutes * 6e4;
  };

