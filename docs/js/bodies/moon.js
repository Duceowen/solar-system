  // src/scene/moon.js
  // The Moon as a real body: true size and distance, oriented by the IAU
  // rotation model (so libration comes out right), lit by the Sun with a
  // lunar-regolith reflectance, earthshine on the night side, and Earth's
  // shadow during lunar eclipses. Maps: NASA SVS CGI Moon Kit (LRO).
  let MOON_R = 1737.4;
  // NASA Moon Trek WMTS, LRO WAC global mosaic. 256 px tiles; level z is
  // 2^(z+1) by 2^z tiles from 180 W, 90 N. Public domain, CORS *.
  let MOON_TREK = "https://trek.nasa.gov/tiles/Moon/EQ/LRO_WAC_Mosaic_Global_303ppd_v02/1.0.0/default/default028mm";
  let MOON_VERT = (
    /* glsl */
    `
attribute vec2 latlon;
varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vWorld;
${LOG_VERT}
void main() {
  float lat = latlon.x;
  float lon = latlon.y;
  // Local frame: +x prime meridian, +y north pole, -z 90 degrees east.
  vLocal = vec3(cos(lat) * cos(lon), sin(lat), -cos(lat) * sin(lon));
  vUv = uv;
  vec4 w = modelMatrix * vec4(vLocal, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  logVert();
}
`
  );
  let MOON_FRAG = (
    /* glsl */
    `
precision highp float;
uniform sampler2D uColor;
uniform sampler2D uNormal;
uniform mat3 uRot;
uniform vec3 uSun;
uniform vec3 uEarthDir;
uniform vec3 uShadowAxis;
uniform float uEarthshine;
uniform float uLamp; // the explorer light (js/ui/pioneer.js)
uniform float uReady;
uniform sampler2D uDetail;
uniform vec4 uDetailBox; // west lon, south lat, width, height (degrees)
uniform float uDetailOn;
uniform float uDetailGain;
varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vWorld;
${LOG_FRAG}
vec3 toLin(vec3 c) { return pow(c, vec3(2.2)); }
vec3 toS(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }
void main() {
  vec3 p = normalize(vLocal);
  vec3 albedo = uReady > 0.5 ? toLin(texture2D(uColor, vUv).rgb) : vec3(0.12);
  if (uDetailOn > 0.0) {
    // Close-up: LRO Wide Angle Camera tiles (about 100 m a pixel), in grey,
    // tinted with the colour map so the two blend without a seam.
    float lon = degrees(atan(-p.z, p.x));
    float lat = degrees(asin(clamp(p.y, -1.0, 1.0)));
    float dl = mod(lon - uDetailBox.x + 720.0, 360.0);
    vec2 duv = vec2(dl / uDetailBox.z, (lat - uDetailBox.y) / uDetailBox.w);
    if (duv.x >= 0.0 && duv.x <= 1.0 && duv.y >= 0.0 && duv.y <= 1.0) {
      float g = toLin(texture2D(uDetail, duv).rgb).g * uDetailGain;
      float lum = max(dot(albedo, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
      vec3 det = albedo / lum * g;
      float edge = smoothstep(0.0, 0.08, duv.x) * smoothstep(0.0, 0.08, 1.0 - duv.x)
                 * smoothstep(0.0, 0.08, duv.y) * smoothstep(0.0, 0.08, 1.0 - duv.y);
      albedo = mix(albedo, det, edge * uDetailOn);
    }
  }
  // Relief from the LOLA elevation map in an east/north/up frame.
  vec3 m = texture2D(uNormal, vUv).xyz * 2.0 - 1.0;
  // The close-up tiles already hold real shading, and the 7.6 km relief map
  // would only paint false shadows that big: let it fade out under them.
  m.xy *= 1.0 - 0.85 * uDetailOn;
  vec3 eR = vec3(p.z, 0.0, -p.x);
  float el = length(eR);
  vec3 e = el > 1e-4 ? eR / el : vec3(0.0, 0.0, -1.0);
  vec3 nn = cross(p, e);
  vec3 Ng = normalize(uRot * p);
  vec3 N = uReady > 0.5 ? normalize(uRot * (e * m.x + nn * m.y + p * m.z)) : Ng;
  vec3 V = normalize(cameraPosition - vWorld);
  float muG = dot(Ng, uSun);
  float mu0 = max(dot(N, uSun), 0.0);
  float mu = max(dot(Ng, V), 0.0);
  // Lommel-Seeliger with a little Lambert: the full Moon looks evenly bright
  // to the limb, as the real one does, while shadows still model relief.
  float ls = 2.0 * mu0 / (mu0 + mu + 0.02);
  float brdf = mix(ls, mu0 * 1.6, 0.3);
  // No air: a sharp terminator, softened only by a pixel of antialiasing.
  float aa = fwidth(muG);
  brdf *= smoothstep(-aa, aa + 0.004, muG);
  // Earth's shadow: umbra and penumbra cones, reddened by refraction.
  // In the penumbra the Earth's limb crosses the Sun's disc: the light left
  // is the share of the disc still showing (a circular segment), so the
  // penumbra is a gentle shading that deepens only near the umbra. Inside the
  // umbra only light bent through the Earth's air arrives, dim and red.
  float along = dot(vWorld, uShadowAxis);
  float sun = 1.0;
  float red = 0.0;
  if (along > 0.0) {
    float perp = length(vWorld - uShadowAxis * along);
    float ru = 6378.0 * 1.02 - along * 0.00465;
    float rp = 6378.0 * 1.02 + along * 0.00465;
    float a = 1.0 - 2.0 * clamp((perp - ru) / (rp - ru), 0.0, 1.0);
    sun = (acos(a) - a * sqrt(max(0.0, 1.0 - a * a))) / 3.14159265;
    red = (1.0 - smoothstep(ru * 0.97, ru * 1.03, perp)) * mix(0.55, 1.0, smoothstep(0.0, ru, perp));
  }
  vec3 col = albedo * brdf * 1.25 * sun;
  col += albedo * brdf * 0.06 * red * vec3(1.0, 0.35, 0.15);
  // Earthshine: sunlight off the Earth lights the Moon's night side.
  col += albedo * uEarthshine * max(dot(Ng, uEarthDir), 0.0) * (1.0 - smoothstep(-0.05, 0.05, muG));
  // A lamp held a little to one side of the camera, so hills still show.
  if (uLamp > 0.0) col += albedo * uLamp * 0.6 * max(dot(N, normalize(V + 0.9 * normalize(cross(V, vec3(0.13, 0.9, 0.42))))), 0.0) * (1.0 - smoothstep(-0.05, 0.12, muG));
  gl_FragColor = vec4(toS(col), 1.0);
  logFrag();
}
`
  );
  // IAU (2009) orientation of the Moon in J2000 equatorial coordinates.
  let moonAxesEqj = function moonAxesEqj(date) {
    const d = (date.getTime() - Date.UTC(2e3, 0, 1, 12)) / 864e5;
    const T = d / 36525;
    const r = Math.PI / 180;
    const E = [
      125.045 - 0.0529921 * d,
      250.089 - 0.1059842 * d,
      260.008 + 13.0120009 * d,
      176.625 + 13.3407154 * d,
      357.529 + 0.9856003 * d,
      311.589 + 26.4057084 * d,
      134.963 + 13.064993 * d,
      276.617 + 0.3287146 * d,
      34.226 + 1.7484877 * d,
      15.134 - 0.1589763 * d,
      119.743 + 0.0036096 * d,
      239.961 + 0.1643573 * d,
      25.053 + 12.9590088 * d
    ].map((x) => x * r);
    const s = (i) => Math.sin(E[i - 1]);
    const c = (i) => Math.cos(E[i - 1]);
    const ra = (269.9949 + 31e-4 * T - 3.8787 * s(1) - 0.1204 * s(2) + 0.07 * s(3) - 0.0172 * s(4) + 72e-4 * s(6) - 52e-4 * s(10) + 43e-4 * s(13)) * r;
    const dec = (66.5392 + 0.013 * T + 1.5419 * c(1) + 0.0239 * c(2) - 0.0278 * c(3) + 68e-4 * c(4) - 29e-4 * c(6) + 9e-4 * c(7) + 8e-4 * c(10) - 9e-4 * c(13)) * r;
    const W = (38.3213 + 13.17635815 * d - 14e-13 * d * d + 3.561 * s(1) + 0.1208 * s(2) - 0.0642 * s(3) + 0.0158 * s(4) + 0.0252 * s(5) - 66e-4 * s(6) - 47e-4 * s(7) - 46e-4 * s(8) + 28e-4 * s(9) + 52e-4 * s(10) + 4e-3 * s(11) + 19e-4 * s(12) - 44e-4 * s(13)) * r;
    const pole = { x: Math.cos(dec) * Math.cos(ra), y: Math.cos(dec) * Math.sin(ra), z: Math.sin(dec) };
    // Node of the lunar equator on the J2000 equator, then W along it.
    const node = { x: -Math.sin(ra), y: Math.cos(ra), z: 0 };
    const q = {
      x: pole.y * node.z - pole.z * node.y,
      y: pole.z * node.x - pole.x * node.z,
      z: pole.x * node.y - pole.y * node.x
    };
    const prime = {
      x: node.x * Math.cos(W) + q.x * Math.sin(W),
      y: node.y * Math.cos(W) + q.y * Math.sin(W),
      z: node.z * Math.cos(W) + q.z * Math.sin(W)
    };
    return { pole, prime };
  };
  let MoonBody = class {
    constructor(parent) {
      this.pos = new Vector3(0, 0, 384400);
      this.rot = new Matrix3();
      this.rot4 = new Matrix4();
      this.ready = false;
      this.mat = new ShaderMaterial({
        uniforms: {
          uColor: { value: null },
          uNormal: { value: null },
          uRot: { value: this.rot },
          uSun: { value: new Vector3(1, 0, 0) },
          uEarthDir: { value: new Vector3(-1, 0, 0) },
          uShadowAxis: { value: new Vector3(-1, 0, 0) },
          uEarthshine: { value: 0.02 },
          uLamp: { value: 0 },
          uReady: { value: 0 },
          uDetail: { value: null },
          uDetailBox: { value: new Vector4(0, 0, 1, 1) },
          uDetailOn: { value: 0 },
          uDetailGain: { value: 1 },
          logDepthBufFC: { value: 1 }
        },
        vertexShader: MOON_VERT,
        fragmentShader: MOON_FRAG
      });
      materials.push(this.mat);
      this.mesh = new Mesh(makeSphere(192, 96), this.mat);
      this.mesh.frustumCulled = false;
      this.mesh.matrixAutoUpdate = false;
      this.mesh.name = "moon";
      parent.add(this.mesh);
      // Close-up tiles: which body, where they come from, how deep they go.
      this.cfg = { key: "moon", R: MOON_R, closeAlt: 4e3, tex: { hi: "textures/moon-color.jpg", near: 3e4 } };
      this.layer = { trek: MOON_TREK, ext: "jpg", zMax: 7, label: "Moon Trek LRO WAC" };
      this._load();
    }
    async _load() {
      try {
        // 2K always (the Moon is a small disc at normal zoom); the full 4K map
        // comes through the close-zoom loader (PlanetBody._lod) when near.
        const [c, n] = await Promise.all([textureFromUrl("textures/moon-color.jpg", 2048), textureFromUrl("textures/moon-normal.jpg")]);
        if (!c || !n) throw new Error("Moon maps did not load");
        c.userData.small = smallCopy(c.image, 1024); // for _detailGain
        this.mat.uniforms.uColor.value = polishTexture(c, true);
        this.mat.uniforms.uNormal.value = polishTexture(n, false);
        this.mat.uniforms.uReady.value = 1;
        this.ready = true;
      } catch (err) {
        note(err);
      }
    }
    // The close-zoom loader's free step (shared with PlanetBody).
    _dropHi() {
      PlanetBody.prototype._dropHi.call(this);
    }
    update(sky2, settings, camera2, rig2) {
      const date = sky2.date;
      this.pos.copy(sky2.moonDir).multiplyScalar(sky2.moonDistKm);
      const rotQ = Rotation_EQJ_EQD(date);
      const toWorld = (v) => geographicFromEquatorial(RotateVector(rotQ, v), sky2.gast).normalize();
      const { pole, prime } = moonAxesEqj(date);
      const X = toWorld(prime);
      const Y = toWorld(pole);
      // Re-orthogonalise against rounding, then local -z points east.
      X.addScaledVector(Y, -X.dot(Y)).normalize();
      const Z = new Vector3().crossVectors(X, Y);
      this.rot.set(X.x, Y.x, Z.x, X.y, Y.y, Z.y, X.z, Y.z, Z.z);
      this.rot4.set(
        X.x * MOON_R, Y.x * MOON_R, Z.x * MOON_R, this.pos.x,
        X.y * MOON_R, Y.y * MOON_R, Z.y * MOON_R, this.pos.y,
        X.z * MOON_R, Y.z * MOON_R, Z.z * MOON_R, this.pos.z,
        0, 0, 0, 1
      );
      // "Easier to see": far away, draw the Moon big enough to read (at least
      // about 1.6 degrees across) instead of its true half a degree.
      let k = 1;
      if (settings.moonSize !== 0 && camera2) {
        const dist = camera2.position.distanceTo(this.pos);
        // Capped so it never rivals the Earth (true ratio is about 0.27).
        k = clamp2(0.014 * dist / MOON_R, 1, 2.2);
      }
      this.scale = k;
      this.radius = MOON_R * k;
      for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) this.rot4.elements[i] *= k;
      this.mesh.matrix.copy(this.rot4);
      this.mesh.matrixWorldNeedsUpdate = true;
      if (rig2) this._detail(rig2);
      if (rig2 && camera2) PlanetBody.prototype._lod.call(this, headingDist(this.cfg, rig2, camera2.position.distanceTo(this.pos)));
      const sunPos = sky2.sunDir.clone().multiplyScalar(sky2.sunDistKm);
      const u = this.mat.uniforms;
      u.uSun.value.copy(sunPos).sub(this.pos).normalize();
      u.uEarthDir.value.copy(this.pos).negate().normalize();
      u.uShadowAxis.value.copy(sky2.sunDir).negate().normalize();
      // Earth seen from the Moon is "full" when the Moon is new.
      u.uEarthshine.value = 0.016 * (1 - sky2.moonBright);
      this.mesh.visible = settings.showMoon3d !== false;
    }
    // Close-up imagery: when the camera is low over the Moon, fetch a patch of
    // NASA Moon Trek tiles around the view and blend it over the global map.
    _detail(rig2) {
      const u = this.mat.uniforms;
      // Plan for where the camera is heading, not where it is mid-ease, so
      // loading starts the moment you zoom or let go of a drag.
      const alt = rig2.zoom ? rig2.zoom.alt : rig2.alt;
      const closeAlt = this.layer && this.layer.closeAlt || this.cfg.closeAlt;
      const close = rig2.body === this.cfg.key && this.mesh.visible && this.ready && !!this.layer && alt < closeAlt;
      const on = close && u.uDetail.value ? 1 : 0;
      // Eased on the real clock (as 0.15 a frame at 30 fps), not per frame.
      const tNow = performance.now();
      const dtD = Math.min(0.25, (tNow - (this._detT || tNow)) / 1e3);
      this._detT = tNow;
      u.uDetailOn.value += (on - u.uDetailOn.value) * (1 - Math.exp(-dtD * 4.875));
      if (u.uDetailOn.value < 1e-3) u.uDetailOn.value = 0;
      if (!close || rig2.dragging) return;
      const lat = rig2.lat;
      const lon = wrap180(rig2.lon);
      const KM_DEG = this.cfg.R * Math.PI / 180;
      const aspect = Math.max(0.5, VIEW.w / Math.max(1, VIEW.h));
      const halfH = alt * Math.tan(20 * Math.PI / 180);
      const halfW = halfH * aspect;
      const coslat = Math.max(0.2, Math.cos(lat * Math.PI / 180));
      // The screen turned by the view's heading: its north-south and
      // east-west reach on the ground.
      const hd = (rig2.heading ? rig2.heading() : 0) * Math.PI / 180;
      const extN = Math.abs(halfH * Math.cos(hd)) + Math.abs(halfW * Math.sin(hd));
      const extE = Math.abs(halfH * Math.sin(hd)) + Math.abs(halfW * Math.cos(hd));
      // What is on screen (in degrees), and what to fetch: a margin around it.
      const viewLat = Math.min(85, extN / KM_DEG);
      const viewLon = Math.min(180, extE / KM_DEG / coslat);
      // The view is 2x these half-extents; fetch about 15% more plus a degree.
      const needLat = Math.min(180, viewLat * 2.3 + 1);
      const needLon = Math.min(360, viewLon * 2.3 + 1);
      // About one texel per screen pixel across the full width, so the sides
      // of an ultrawide are as sharp as the middle.
      const ppd = VIEW.w * Math.min(2, window.devicePixelRatio || 1) / (2 * halfW / KM_DEG);
      // Tiles are 256 px (Trek) or 512 px (Esri); level 0 is two tiles wide.
      const px = this.layer.px || 256;
      let z = clamp2(Math.ceil(Math.log2(ppd / (px / 180))), 2, this.layer.zMax);
      let tileDeg, nC, nR;
      for (; ; z--) {
        tileDeg = 180 / 2 ** z;
        nC = Math.min(2 ** (z + 1), Math.ceil(needLon / tileDeg) + 1);
        nR = Math.min(2 ** z, Math.ceil(needLat / tileDeg) + 1);
        // Up to 6144 x 3072 px, enough for an ultrawide at full detail.
        if (z <= 2 || nC * px <= 6144 && nR * px <= 3072) break;
      }
      const cols = 2 ** (z + 1);
      const rows = 2 ** z;
      const c0 = Math.floor((lon - needLon / 2 + 180) / tileDeg);
      const r0 = clamp2(Math.floor((90 - lat - needLat / 2) / tileDeg), 0, rows - nR);
      // Keep the current patch while it still covers the view at this detail.
      const d = this._det;
      if (d && d.box && d.z >= z && d.layer === this.layer) {
        const b = d.box;
        const off = ((lon - viewLon - b.x) % 360 + 360) % 360;
        const lonOk = b.z >= 359 || off + 2 * viewLon <= b.z;
        const latOk = (lat - viewLat >= b.y || b.y <= -89.9) && (lat + viewLat <= b.y + b.w || b.y + b.w >= 89.9);
        if (lonOk && latOk) return;
      }
      if (this._detBusy) return;
      this._fetchDetail(z, c0, r0, nC, nR, tileDeg, cols, rows);
    }
    // One Moon Trek tile, cached so panning and zooming back reuse it.
    _tile(z, row, col) {
      if (!this._tiles) this._tiles = new Map();
      const L = this.layer;
      const key = L.tpl ? L.tpl.replace("{z}", z).replace("{y}", row).replace("{x}", col) : `${L.trek}/${z}/${row}/${col}.${L.ext}`;
      let p = this._tiles.get(key);
      if (p) {
        this._tiles.delete(key);
        this._tiles.set(key, p);
        return p;
      }
      p = fetch(key).then((res) => res.ok ? res.blob() : null).then((b) => b ? createImageBitmap(b) : null).catch(() => null);
      this._tiles.set(key, p);
      while (this._tiles.size > 280) {
        const oldKey = this._tiles.keys().next().value;
        const old = this._tiles.get(oldKey);
        this._tiles.delete(oldKey);
        old.then((b) => b && b.close && b.close());
      }
      return p;
    }
    async _fetchDetail(z, c0, r0, nC, nR, tileDeg, cols, rows) {
      this._detBusy = true;
      const layer = this.layer;
      try {
        const W = nC * (layer.px || 256);
        const H = nR * (layer.px || 256);
        const canvas = document.createElement("canvas");
        canvas.width = W;
        canvas.height = H;
        const g = canvas.getContext("2d", { willReadFrequently: true });
        // Under tiles with gaps (transparent where there is no data).
        if (layer.fill) {
          g.fillStyle = layer.fill;
          g.fillRect(0, 0, W, H);
        }
        const west = -180 + c0 * tileDeg;
        const north = 90 - r0 * tileDeg;
        const box = new Vector4(west, north - nR * tileDeg, nC * tileDeg, nR * tileDeg);
        // Paint a tile of any level into the patch, by its lon/lat extent.
        const paint = (bmp, lev, row, ucol) => {
          const td = 180 / 2 ** lev;
          const x = (ucol * td - 180 - west) / box.z * W;
          const y = (90 - row * td - north) / -box.w * H;
          g.drawImage(bmp, x, y, td / box.z * W + 0.5, td / box.w * H + 0.5);
        };
        // Stage 1: two levels coarser, only a handful of tiles, shown at once.
        const zc = Math.max(0, z - 2);
        const tdc = 180 / 2 ** zc;
        const colsC = 2 ** (zc + 1);
        const rowsC = 2 ** zc;
        const coarse = [];
        const cc0 = Math.floor((west + 180) / tdc);
        const cc1 = Math.floor((west + box.z + 180 - 1e-9) / tdc);
        const rc0 = clamp2(Math.floor((90 - north) / tdc), 0, rowsC - 1);
        const rc1 = clamp2(Math.floor((90 - box.y - 1e-9) / tdc), 0, rowsC - 1);
        for (let r = rc0; r <= rc1; r++) {
          for (let c = cc0; c <= cc1; c++) {
            const col = (c % colsC + colsC) % colsC;
            coarse.push(this._tile(zc, r, col).then((bmp) => bmp && paint(bmp, zc, r, c)));
          }
        }
        await Promise.all(coarse);
        // The view changed layers while these loaded: drop them.
        if (layer !== this.layer) return;
        const gain = layer.gain === false ? 1 : this._detailGain(canvas, box);
        const tex = new CanvasTexture(canvas);
        tex.colorSpace = NoColorSpace;
        tex.wrapS = ClampToEdgeWrapping;
        tex.wrapT = ClampToEdgeWrapping;
        tex.minFilter = LinearMipmapLinearFilter;
        tex.magFilter = LinearFilter;
        tex.anisotropy = maxAniso;
        tex.needsUpdate = true;
        const u = this.mat.uniforms;
        const old = u.uDetail.value;
        u.uDetail.value = tex;
        u.uDetailBox.value.copy(box);
        u.uDetailGain.value = gain;
        if (old && old !== tex) old.dispose();
        this._det = { z, box: box.clone(), layer };
        // Stage 2: the full-detail tiles, painted in as each one arrives.
        let shown = performance.now();
        let got = 0;
        const fine = [];
        for (let r = 0; r < nR; r++) {
          for (let c = 0; c < nC; c++) {
            const col = ((c0 + c) % cols + cols) % cols;
            fine.push(this._tile(z, r0 + r, col).then((bmp) => {
              if (!bmp) return;
              paint(bmp, z, r0 + r, c0 + c);
              got += 1;
              const now = performance.now();
              if (now - shown > 300) {
                shown = now;
                tex.needsUpdate = true;
              }
            }));
          }
        }
        await Promise.all(fine);
        tex.needsUpdate = true;
        sources[this.cfg.key + "Detail"] = `${layer.label} level ${z}, ${got} of ${fine.length} tiles`;
        if (got < fine.length * 0.8) throw new Error(`${this.cfg.key} close-up: ${got} of ${fine.length} tiles loaded`);
      } catch (err) {
        note(err);
        // Wait a while before trying again rather than hammering the server.
        this._det = null;
        await new Promise((r) => setTimeout(r, 15e3));
      } finally {
        this._detBusy = false;
      }
    }
    _detailGain(canvas, box) {
      // The always-loaded map (the close-zoom 4K one keeps no image on the CPU).
      const baseTex = this._loTex || this.mat.uniforms.uColor.value;
      const base = baseTex && (baseTex.userData.small || baseTex.image);
      if (!base || !base.width) return 1;
      const mean = (src, sx, sy, sw, sh) => {
        const c = document.createElement("canvas");
        c.width = 32;
        c.height = 32;
        const cg = c.getContext("2d", { willReadFrequently: true });
        cg.drawImage(src, sx, sy, sw, sh, 0, 0, 32, 32);
        const px = cg.getImageData(0, 0, 32, 32).data;
        let s = 0;
        for (let i = 0; i < px.length; i += 4) {
          const l = 0.2126 * (px[i] / 255) ** 2.2 + 0.7152 * (px[i + 1] / 255) ** 2.2 + 0.0722 * (px[i + 2] / 255) ** 2.2;
          s += l;
        }
        return s / (px.length / 4);
      };
      const W = base.width;
      const H = base.height;
      let x = ((box.x + 180) % 360 + 360) % 360 / 360 * W;
      const w = Math.min(W - x, box.z / 360 * W);
      const y = (90 - (box.y + box.w)) / 180 * H;
      const h = box.w / 180 * H;
      const bm = mean(base, x, y, Math.max(1, w), Math.max(1, h));
      const dm = mean(canvas, 0, 0, canvas.width * (w / (box.z / 360 * W)), canvas.height);
      return dm > 1e-4 ? clamp2(bm / dm, 0.2, 5) : 1;
    }
    // Local (body-frame) unit vector for selenographic lat/lon in degrees.
    localDir(lat, lon) {
      const a = lat * Math.PI / 180;
      const o = lon * Math.PI / 180;
      return new Vector3(Math.cos(a) * Math.cos(o), Math.sin(a), -Math.cos(a) * Math.sin(o));
    }
    worldDir(lat, lon) {
      return this.localDir(lat, lon).applyMatrix3(this.rot);
    }
    northAt(lat, lon) {
      const a = lat * Math.PI / 180;
      const o = lon * Math.PI / 180;
      return new Vector3(-Math.sin(a) * Math.cos(o), Math.cos(a), Math.sin(a) * Math.sin(o)).applyMatrix3(this.rot);
    }
    // Selenographic lat/lon of a world-space direction from the Moon's centre.
    latLonOfDir(dir) {
      const l = dir.clone().applyMatrix3(this.rot.clone().transpose()).normalize();
      return { lat: Math.asin(clamp2(l.y, -1, 1)) * 180 / Math.PI, lon: Math.atan2(-l.z, l.x) * 180 / Math.PI };
    }
    // The point on the Moon facing the Earth, so the default view shows the
    // phase as we see it from home.
    subEarth() {
      return this.latLonOfDir(this.pos.clone().negate());
    }
  };

  // <saturn-modules>
