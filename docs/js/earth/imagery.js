  // src/layers/sources.js
  let sources = {
    day: { label: "Blue Marble", detail: "Bundled NASA fallback", time: null, license: "Public domain (NASA)" },
    cloud: { label: "Waiting", detail: "Cloud layer has not loaded yet", time: null, license: "Public domain (NOAA / NASA)" },
    aurora: { label: "OVATION", detail: "Loading the aurora forecast", time: null, license: "Public domain (NOAA SWPC)" },
    lightning: { label: "GLM", detail: "No recent strikes loaded", time: null, license: "Public domain (NOAA)" },
    location: { label: "Locating", detail: "" },
    kp: null,
    kpForecast: [],
    storm: null,
    tide: null,
    errors: []
  };
  let note = function note(err) {
    const text = String(err && err.message ? err.message : err);
    sources.errors.push(text);
    if (sources.errors.length > 12) sources.errors.shift();
    console.info("earth:", text);
  };

  // src/layers/imagery.js
  let GIBS = "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi";
  let DAY_LAYERS = [
    "VIIRS_NOAA21_CorrectedReflectance_TrueColor",
    "VIIRS_NOAA20_CorrectedReflectance_TrueColor",
    "VIIRS_SNPP_CorrectedReflectance_TrueColor",
    "MODIS_Terra_CorrectedReflectance_TrueColor"
  ];
  let GOES = [
    { layer: "GOES-East_ABI_GeoColor", lon: -75.2, name: "GOES-East GeoColor" },
    { layer: "GOES-West_ABI_GeoColor", lon: -137, name: "GOES-West GeoColor" }
  ];
  // Seasons and snow. The ground is the snow-free Blue Marble Next Generation
  // month maps (textures/bmng, 5400 x 2700), two nearest months blended by
  // date. Snow and sea ice: data/earth/snowice.png, written by the fetcher
  // (fetch_earthdata.py) from IMS 4 km (NSIDC G02156) and the Sea Ice Index
  // (G02135), because NSIDC sends no CORS header. Without that file, or when
  // the clock is set more than 3 days from its date, the 2004 snow that was
  // taken out of the month maps is drawn instead, and the panel says so.
  let MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  Seasons = {
    key: "",
    canvas: null,
    label: "",
    snowKey: "",
    meta: null,
    metaAt: 0,
    // Each month's map stands for the middle of its month.
    blend(date) {
      const t = date.getTime(), y = date.getUTCFullYear(), m = date.getUTCMonth();
      const mid = (mm) => (Date.UTC(y, mm, 1) + Date.UTC(y, mm + 1, 1)) / 2;
      const lo = t < mid(m) ? m - 1 : m;
      const w = (t - mid(lo)) / (mid(lo + 1) - mid(lo));
      return { a: (lo % 12 + 12) % 12, b: ((lo + 1) % 12 + 12) % 12, w: Math.max(0, Math.min(1, w)) };
    },
    async ground(date) {
      const { a, b, w } = this.blend(date);
      // 96 steps between month centres: under 8 hours each, so the colours
      // move a little every day.
      const key = `${a}:${b}:${Math.round(w * 96)}`;
      const label = `${MONTH_NAMES[a]} ${Math.round((1 - w) * 100)}% and ${MONTH_NAMES[b]} ${Math.round(w * 100)}%`;
      if (key === this.key && this.tex) return { fresh: false, label };
      const url = (m) => `textures/bmng/world-snowfree.2004${String(m + 1).padStart(2, "0")}.jpg`;
      const [A, B] = await Promise.all([loadBitmap(url(a)), w > 0.004 ? loadBitmap(url(b)) : null]);
      if (!A) return null;
      // (The canvas is let go once it is on the GPU, see _fromWeb. Drawn on the
      // CPU: a GPU canvas leaves copies of every image in the browser's cache.)
      if (!this.canvas) this.canvas = document.createElement("canvas");
      this.canvas.width = A.width;
      this.canvas.height = A.height;
      const g = this.canvas.getContext("2d", { willReadFrequently: true });
      g.globalAlpha = 1;
      g.drawImage(A, 0, 0, this.canvas.width, this.canvas.height);
      if (B) {
        g.globalAlpha = w;
        g.drawImage(B, 0, 0, this.canvas.width, this.canvas.height);
        g.globalAlpha = 1;
      }
      A.close && A.close();
      B && B.close && B.close();
      this.key = key;
      this.label = label;
      return { canvas: this.canvas, fresh: true, label };
    },
    async loadMeta() {
      if (this.meta && Date.now() - this.metaAt < 20 * 6e4) return this.meta;
      this.metaAt = Date.now();
      const m = await loadJson("data/earth/earth-live.json");
      if (m) this.meta = m;
      return this.meta;
    },
    // RG texture from an image's red and green channels (row 0 = north).
    _rg(img, w, h, fill) {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const g = c.getContext("2d", { willReadFrequently: true });
      fill(g);
      const src = g.getImageData(0, 0, w, h).data;
      const out = new Uint8Array(w * h * 2);
      for (let y = 0; y < h; y++) {
        // DataTextures are not flipped: the bottom row (south) goes first.
        const si = (h - 1 - y) * w * 4, di = y * w * 2;
        for (let x = 0; x < w; x++) {
          out[di + x * 2] = src[si + x * 4];
          out[di + x * 2 + 1] = src[si + x * 4 + 1];
        }
      }
      const tex = new DataTexture(out, w, h, RGFormat, UnsignedByteType);
      tex.wrapS = RepeatWrapping;
      tex.wrapT = ClampToEdgeWrapping;
      tex.magFilter = LinearFilter;
      tex.minFilter = LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.unpackAlignment = 2;
      tex.needsUpdate = true;
      // Once on the GPU the 16 MB copy is not needed (as dropCanvasAfterUpload).
      tex.onUpdate = () => {
        tex.image = { data: null, width: w, height: h };
        tex.onUpdate = null;
      };
      return tex;
    },
    async snow(earth2, date) {
      const meta = await this.loadMeta();
      const si = meta && meta.snowice;
      const near = si && Math.abs(date.getTime() - Date.parse(si.ims_date + "T12:00:00Z")) < 3.5 * 864e5;
      if (near) {
        const key = "ims:" + si.generated_at;
        if (key === this.snowKey) return;
        const bmp = await loadBitmap("data/earth/" + si.file + "?t=" + encodeURIComponent(si.generated_at));
        if (bmp) {
          earth2.setSnowTexture(this._rg(bmp, bmp.width, bmp.height, (g) => {
            // IMS cells are all or nothing, 4 km wide: soften the stair steps.
            // Its snow line is where half the ground is covered, so the snow
            // thins toward it over some 60 km instead of stopping dead.
            const w = bmp.width, h = bmp.height;
            g.filter = "blur(5px)";
            g.drawImage(bmp, 0, 0);
            const wide = g.getImageData(0, 0, w, h).data;
            g.filter = "blur(1.2px)";
            g.drawImage(bmp, 0, 0);
            g.filter = "none";
            const near = g.getImageData(0, 0, w, h), d = near.data;
            for (let i = 0; i < d.length; i += 4) d[i] *= 0.35 + 0.65 * smooth(110, 245, wide[i]);
            g.putImageData(near, 0, 0);
          }));
          bmp.close && bmp.close();
          this.snowKey = key;
          const old = Date.now() - Date.parse(si.generated_at) > 2 * 864e5;
          sources.snow = {
            label: "IMS + Sea Ice Index",
            detail: `Snow and northern ice: IMS (U.S. National Ice Center) for ${si.ims_date}. Southern sea ice: Sea Ice Index for ${si.seaice_date}.${old ? " (saved copy; no newer map yet)" : ""}`,
            time: si.generated_at,
            license: "U.S. National Ice Center / NSIDC"
          };
          return;
        }
      }
      // No map for this date: the 2004 snow taken out of the month maps.
      const { a, b, w } = this.blend(date);
      const key = `2004:${a}:${b}:${Math.round(w * 24)}`;
      if (key === this.snowKey) return;
      const url = (m) => `textures/bmng/snow2004.${String(m + 1).padStart(2, "0")}.png`;
      const [A, B] = await Promise.all([loadBitmap(url(a)), loadBitmap(url(b))]);
      if (!A) return;
      const tex = this._rg(A, A.width, A.height, (g) => {
        g.drawImage(A, 0, 0);
        if (B) {
          g.globalAlpha = w;
          g.drawImage(B, 0, 0, A.width, A.height);
        }
      });
      A.close && A.close();
      B && B.close && B.close();
      // Snow only (red channel); 2004's maps hold no sea ice.
      const d = tex.image.data;
      for (let i = 1; i < d.length; i += 2) d[i] = 0;
      earth2.setSnowTexture(tex);
      this.snowKey = key;
      sources.snow = {
        label: "Typical snow (2004)",
        detail: si ? `Today's snow map is for ${si.ims_date}, too far from the clock's date, so this shows the snow of the same weeks in 2004.` : "Today's snow map has not been fetched, so this shows the snow of the same weeks in 2004 (Blue Marble Next Generation).",
        time: null,
        license: "Public domain (NASA)"
      };
    }
  };
  let Imagery = class {
    constructor(earth2) {
      this.earth = earth2;
      this.timer = 0;
      this.detailKey = "";
      this.detailBusy = false;
      this.tileCache = /* @__PURE__ */ new Map();
      this.ref = null;
    }
    start() {
      this.refresh();
      this.timer = liveInterval(() => this.refresh(), 40 * 60 * 1e3);
    }
    async refresh() {
      const sun = new Ephemeris().update(/* @__PURE__ */ new Date());
      window.__earthSun = sun && sun.sunDir ? { x: sun.sunDir.x, y: sun.sunDir.y, z: sun.sunDir.z } : null;
      const local = FORCE_LIVE ? null : await readLocal();
      if (local && local.dayFresh) {
        const tex = await textureFromUrl("textures/earth-live.jpg?t=" + encodeURIComponent(local.meta.generated_at));
        if (tex) {
          this.ref = smallCopy(tex.image);
          this.earth.setDayTexture(tex);
          this._surfaceWidth = 0;
          sources.day = {
            label: "Local mosaic",
            detail: (local.meta.sources && local.meta.sources.day || []).join(", ") || "Fetcher mosaic",
            time: local.meta.day_time || local.meta.generated_at,
            license: "Public domain (NASA / NOAA)"
          };
          return;
        }
      }
      await this._fromWeb();
    }
    async _fromWeb() {
      // The ground as it usually looks this time of year: Blue Marble Next
      // Generation monthly maps (2004), with that year's snow taken out
      // (tools/build_bmng_snowfree.py), the two nearest months blended by day.
      // Today's snow and sea ice go on top in the shader (Seasons below).
      const sea = await Seasons.ground(simDate());
      if (sea) {
        // One texture, refilled from the same canvas when the blend moves on.
        if (sea.fresh) {
          Seasons.ref = smallCopy(sea.canvas);
          if (!Seasons.tex) Seasons.tex = new CanvasTexture(sea.canvas);
          else Seasons.tex.needsUpdate = true;
          dropCanvasAfterUpload(Seasons.tex);
        }
        this.ref = Seasons.ref;
        if (this.earth.dayTex !== Seasons.tex) {
          const prev = this.earth.dayTex;
          this.earth.setDayTexture(Seasons.tex);
          if (prev && prev !== Seasons.tex) prev.dispose();
        }
        this._surfaceWidth = -2;
        sources.day = {
          label: "Blue Marble Next Generation, by month",
          detail: `NASA Earth Observatory monthly maps (2004), ${sea.label}; snow removed, today's snow added from IMS`,
          time: null,
          license: "Public domain (NASA)"
        };
        Seasons.snow(this.earth, simDate());
        return;
      }
      // Cloud-free ground: the live cloud layer is the only cloud on the globe,
      // so there are no hours-apart swath edges or doubled clouds.
      const width = (state.quality | 0) >= 2 ? 8192 : 4096;
      if (this._surfaceWidth === width) return;
      const bmp = await surfaceBitmap(width);
      if (bmp) {
        const canvas = bitmapCanvas(bmp);
        bmp.close && bmp.close();
        this.ref = smallCopy(canvas);
        this.earth.setDayTexture(dropCanvasAfterUpload(new CanvasTexture(canvas)));
        this._surfaceWidth = width;
        sources.day = {
          label: "NASA Blue Marble",
          detail: "Cloud-free Blue Marble Next Generation; clouds come only from the live layer",
          time: null,
          license: "Public domain (NASA)"
        };
        return;
      }
      // Offline: the bundled Blue Marble (also cloud-free). The daily swath
      // mosaic (_fromWebSwaths) is kept but no longer used.
      if (this.earth.dayTex && this._surfaceWidth === -1) return;
      const tex = await textureFromUrl("textures/earth-day.jpg");
      if (tex) {
        this.ref = smallCopy(tex.image);
        this.earth.setDayTexture(tex);
        this._surfaceWidth = -1;
      }
    }
    async _fromWebSwaths() {
      if (!this.canvas) {
        this.canvas = document.createElement("canvas");
        this.canvas.width = (state.quality | 0) >= 2 ? 4096 : 2048;
        this.canvas.height = this.canvas.width / 2;
        this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });
      }
      const W = this.canvas.width;
      const H = this.canvas.height;
      const base = await loadBitmap("textures/earth-day.jpg");
      this.ctx.drawImage(base, 0, 0, W, H);
      const img = this.ctx.getImageData(0, 0, W, H);
      let dayLabel = "Blue Marble";
      let dayTime = null;
      const today = /* @__PURE__ */ new Date();
      for (const layer of DAY_LAYERS) {
        let hit = null;
        for (let back = 0; back < 5 && !hit; back++) {
          const time = ymd(addDays(today, -back));
          const bmp = await loadBitmap(wms({ layers: layer, time, w: W, h: H }));
          if (!bmp) continue;
          if (blackFraction(bmp, 96, 48) > 0.55) continue;
          hit = { bmp, time, layer };
        }
        if (hit) {
          paintWhere(img, hit.bmp, W, H);
          dayLabel = layer.replaceAll("_", " ");
          dayTime = hit.time + "T00:00:00Z";
          break;
        }
      }
      const sun = new Ephemeris().update(/* @__PURE__ */ new Date());
      window.__earthSun = sun && sun.sunDir ? { x: sun.sunDir.x, y: sun.sunDir.y, z: sun.sunDir.z } : null;
      const used = [];
      if (sun) {
        for (const sat of GOES) {
          const bmp = await loadBitmap(wms({
            layers: sat.layer,
            time: ymd(today),
            w: W,
            h: H,
            format: "image/jpeg"
          }));
          if (!bmp) continue;
          const n = paintGoes(img, bmp, W, H, sun.sunDir, sat.lon);
          if (n > 1e3) used.push(sat.name);
        }
      }
      this.ctx.putImageData(img, 0, 0);
      this.ref = this.canvas;
      const tex = new CanvasTexture(this.canvas);
      this.earth.setDayTexture(tex);
      sources.day = {
        label: used.length ? `${dayLabel} + ${used.join(" + ")}` : dayLabel,
        detail: used.length ? "VIIRS daily composite with geostationary GeoColor on the sunlit disk" : "NASA GIBS corrected reflectance",
        time: dayTime,
        license: "Public domain (NASA / NOAA)"
      };
    }
    async detail(settings) {
      const status2 = window.__earth;
      if (settings.quality === 0 || settings.altitudeKm > 3200) {
        if (this.earth.surf) this.earth.surf.uniforms.uDetailOn.value = 0;
        if (status2) status2.detail = "idle";
        return;
      }
      if (this.detailBusy) return;
      const aspect2 = Math.max(1, VIEW.w / Math.max(1, VIEW.h));
      const halfKm = settings.altitudeKm * Math.tan(20 * Math.PI / 180) * 1.35;
      // The screen turned by the view's heading (north need not be up): its
      // north-south and east-west reach on the ground.
      const hd = (settings.viewHeading || 0) * Math.PI / 180;
      const sh = Math.abs(Math.sin(hd)), ch = Math.abs(Math.cos(hd));
      const halfLat = Math.max(0.35, Math.min(14, halfKm * (ch + aspect2 * sh) / 111));
      const coslat = Math.max(0.25, Math.cos(settings.viewLat * Math.PI / 180));
      const halfLon = Math.min(60, Math.max(0.35, halfKm * (sh + aspect2 * ch) / 111) / coslat);
      const lat = settings.viewLat;
      const lon = settings.viewLon;
      const night = this._viewIsNight(lat, lon);
      // Ultra asks for about Blue Marble's native 500 m a pixel at the closest zoom.
      const px = (settings.quality | 0) >= 3 ? 3072 : (settings.quality | 0) >= 2 ? 2048 : 1024;
      // Keep the current image while the view is still inside it and it is
      // not much coarser than the zoom needs; small pans no longer refetch.
      const cur = this.detailArea;
      if (cur && cur.night === night && cur.px === px && halfLat >= cur.halfLat * 0.6 && halfLat <= cur.halfLat * 1.05) {
        const dl = Math.abs(wrap180(lon - cur.lon));
        if (dl + halfLon / 1.3 <= cur.halfLon && Math.abs(lat - cur.lat) + halfLat / 1.3 <= cur.halfLat) return;
      }
      const key = `${night ? "n" : "d"}:${lat.toFixed(1)},${lon.toFixed(1)},${halfLat.toFixed(2)},${halfLon.toFixed(2)},${px}`;
      if (key === this.detailKey) return;
      const south = Math.max(-85, lat - halfLat);
      const north = Math.min(85, lat + halfLat);
      const west = lon - halfLon;
      const east = lon + halfLon;
      // The image matches the shape of the area (wide on an ultrawide) so the
      // sides are as sharp as the middle. GIBS allows up to 8192 px.
      // px is for the shorter side.
      const shape = halfLon * coslat / halfLat;
      this.detailArea = { lat, lon, halfLat, halfLon, night, px };
      const cached = this.tileCache.get(key);
      if (cached) {
        this._applyDetail(cached.tex, west, south, east, north, night);
        this.detailKey = key;
        if (status2) status2.detail = "cached";
        return;
      }
      this.detailBusy = true;
      if (status2) status2.detail = "loading";
      // Cloud-free ground for the zoom tile too: a day-old VIIRS swath brought its
      // own clouds and swath edges, which doubled the live cloud layer.
      const layer = night ? "VIIRS_Black_Marble" : "BlueMarble_NextGeneration";
      const W = shape >= 1 ? Math.min(7680, Math.round(px * shape)) : px;
      const H = shape >= 1 ? px : Math.min(7680, Math.round(px / shape));
      // GIBS renders a big image slowly (about 5 s for 7680 x 3072) but small
      // ones fast and in parallel. So: a quick low-res image first, shown as
      // soon as it lands, and the sharp one fetched as pieces at the same time.
      const quick = loadBitmap(wms({ layers: layer, time: "", w: Math.round(W / 4), h: Math.round(H / 4), bbox: `${south},${west},${north},${east}` })).then((q) => {
        if (!q || !this.earth.surf || this.detailArea === null || this._detailSharp === key) return;
        const qb = night ? bitmapCanvas(q) : matchTileToBase(q, this.ref, west, south, east, north);
        q.close && q.close();
        const qt = dropCanvasAfterUpload(polishTexture(new CanvasTexture(qb), true));
        const prev = this.earth.surf.uniforms.uDetail.value;
        this._applyDetail(qt, west, south, east, north, night);
        if (prev && prev !== qt && ![...this.tileCache.values()].some((c) => c.tex === prev)) prev.dispose();
        this._quickTex = qt;
      });
      const nx = Math.ceil(W / 2560);
      const ny = Math.ceil(H / 1536);
      const sheet = document.createElement("canvas");
      sheet.width = W;
      sheet.height = H;
      const sg = sheet.getContext("2d", { willReadFrequently: true });
      const parts = [];
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const x0 = Math.round(i * W / nx), x1 = Math.round((i + 1) * W / nx);
          const y0 = Math.round(j * H / ny), y1 = Math.round((j + 1) * H / ny);
          const pw = west + (east - west) * x0 / W, pe = west + (east - west) * x1 / W;
          const pn = north - (north - south) * y0 / H, ps = north - (north - south) * y1 / H;
          parts.push(loadBitmap(wms({ layers: layer, time: "", w: x1 - x0, h: y1 - y0, bbox: `${ps},${pw},${pn},${pe}` })).then((b) => {
            if (!b) return false;
            sg.drawImage(b, x0, y0);
            b.close && b.close();
            return true;
          }));
        }
      }
      const ok = (await Promise.all(parts)).every(Boolean);
      await quick;
      this._detailSharp = key;
      let bmp = ok ? sheet : null;
      this.detailBusy = false;
      if (!bmp || !this.earth.surf) {
        if (status2) status2.detail = "miss";
        this.detailArea = null;
        return;
      }
      if (!night) matchToBase(bmp, this.ref, west, south, east, north);
      const tex = dropCanvasAfterUpload(polishTexture(new CanvasTexture(bmp), true));
      this.tileCache.set(key, { tex });
      // These are large now (up to 7680 x 3072), so keep only a couple and free
      // their GPU memory when they drop out.
      while (this.tileCache.size > 2) {
        const k = this.tileCache.keys().next().value;
        const gone = this.tileCache.get(k);
        this.tileCache.delete(k);
        if (gone && gone.tex && gone.tex !== tex) gone.tex.dispose();
      }
      this._applyDetail(tex, west, south, east, north, night);
      if (this._quickTex) {
        this._quickTex.dispose();
        this._quickTex = null;
      }
      this.detailKey = key;
      if (status2) status2.detail = "ready";
    }
    _applyDetail(tex, west, south, east, north, night) {
      const u = this.earth.surf.uniforms;
      u.uDetail.value = tex;
      u.uDetailBox.value.set(
        west * Math.PI / 180,
        south * Math.PI / 180,
        east * Math.PI / 180,
        north * Math.PI / 180
      );
      u.uDetailNight.value = night ? 1 : 0;
      u.uDetailOn.value = 1;
    }
    _viewIsNight(lat, lon) {
      const sun = window.__earthSun;
      if (!sun) return false;
      const la = lat * Math.PI / 180;
      const lo = lon * Math.PI / 180;
      const cl = Math.cos(la);
      const mu = cl * Math.cos(lo) * sun.x + Math.sin(la) * sun.y + -cl * Math.sin(lo) * sun.z;
      return mu < 0.02;
    }
  };
  let wms = function wms({ layers, time, w, h, bbox, format }) {
    const p = new URLSearchParams({
      SERVICE: "WMS",
      REQUEST: "GetMap",
      VERSION: "1.3.0",
      LAYERS: layers,
      FORMAT: format || "image/jpeg",
      CRS: "EPSG:4326",
      BBOX: bbox || "-90,-180,90,180",
      WIDTH: String(w),
      HEIGHT: String(h)
    });
    if (time) p.set("TIME", time);
    return `${GIBS}?${p}`;
  };
  // size (optional): a width in pixels, or a fraction (<= 1) of the image's
  // own width; the resize happens in the decoder, off the main thread.
  let loadBitmap = async function loadBitmap(url, size) {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const type = res.headers.get("content-type") || "";
      if (!type.includes("image")) return null;
      const blob = await res.blob();
      if (blob.size < 800) return null;
      if (size > 1) return await createImageBitmap(blob, { resizeWidth: Math.round(size), resizeQuality: "high" });
      const bmp = await createImageBitmap(blob);
      if (!(size > 0 && size < 1)) return bmp;
      const small = await createImageBitmap(bmp, { resizeWidth: Math.max(1, Math.round(bmp.width * size)), resizeQuality: "high" });
      bmp.close && bmp.close();
      return small;
    } catch (err) {
      note(err);
      return null;
    }
  };
  let textureFromUrl = async function textureFromUrl(url, size) {
    const bmp = await loadBitmap(url, size);
    if (!bmp) return null;
    const tex = new CanvasTexture(bitmapCanvas(bmp));
    bmp.close && bmp.close();
    return dropCanvasAfterUpload(tex);
  };
  // A small copy (at most `wide` across) of a map whose canvas is about to be let go.
  let smallCopy = function smallCopy(src, wide = 2048) {
    const c = document.createElement("canvas");
    c.width = Math.min(wide, src.width);
    c.height = Math.round(c.width * src.height / src.width);
    const g = c.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingQuality = "high";
    g.drawImage(src, 0, 0, c.width, c.height);
    return c;
  };
  let matchTileToBase = function matchTileToBase(bmp, ref, west, south, east, north) {
    return matchToBase(bitmapCanvas(bmp), ref, west, south, east, north);
  };
  // Shifts a canvas's colours, in place, to the average of the map under it.
  let matchToBase = function matchToBase(tile, ref, west, south, east, north) {
    if (!ref || !ref.width) return tile;
    const g = tile.getContext("2d", { willReadFrequently: true });
    const img = g.getImageData(0, 0, tile.width, tile.height);
    const rc = ref;
    const base = ref.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, ref.width, ref.height).data;
    let n = 0;
    const sm = [0, 0, 0];
    const bm = [0, 0, 0];
    const step = 4;
    for (let y = 0; y < tile.height; y += step) {
      const lat = north - (y + 0.5) / tile.height * (north - south);
      const by = Math.max(0, Math.min(rc.height - 1, Math.floor((90 - lat) / 180 * rc.height)));
      for (let x = 0; x < tile.width; x += step) {
        let lon = west + (x + 0.5) / tile.width * (east - west);
        lon = ((lon + 180) % 360 + 360) % 360 - 180;
        const bx = Math.max(0, Math.min(rc.width - 1, Math.floor((lon + 180) / 360 * rc.width)));
        const si = (y * tile.width + x) * 4;
        if (img.data[si] + img.data[si + 1] + img.data[si + 2] < 24) continue;
        const bi = (by * rc.width + bx) * 4;
        n++;
        for (let c = 0; c < 3; c++) {
          sm[c] += img.data[si + c];
          bm[c] += base[bi + c];
        }
      }
    }
    if (n < 40) return tile;
    const bias = [0, 1, 2].map((c) => Math.max(-28, Math.min(28, bm[c] / n - sm[c] / n)));
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] + d[i + 1] + d[i + 2] < 24) continue;
      d[i] = Math.max(0, Math.min(255, d[i] + bias[0]));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + bias[1]));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + bias[2]));
    }
    g.putImageData(img, 0, 0);
    return tile;
  };
  let bitmapCanvas = function bitmapCanvas(bmp) {
    const c = document.createElement("canvas");
    c.width = bmp.width;
    c.height = bmp.height;
    // (On the CPU: see Seasons.ground.)
    c.getContext("2d", { willReadFrequently: true }).drawImage(bmp, 0, 0);
    return c;
  };
  let blackFraction = function blackFraction(bmp, w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(bmp, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    let black = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 12) black++;
    return black / (d.length / 4);
  };
  let paintWhere = function paintWhere(dest, bmp, W, H) {
    const sat = pixels(bmp, W, H);
    const matched = toneMatch(sat, dest.data, W, H);
    const weight = seamAndGapWeight(sat, W, H);
    for (let y = 0; y < H; y++) {
      const lat = (0.5 - (y + 0.5) / H) * Math.PI;
      const cl = Math.cos(lat);
      const sl = Math.sin(lat);
      for (let x = 0; x < W; x++) {
        const lon = (-0.5 + (x + 0.5) / W) * Math.PI * 2;
        const nx = cl * Math.cos(lon);
        const ny = sl;
        const nz = -cl * Math.sin(lon);
        const sun = window.__earthSun;
        let sunW = 1;
        if (sun) {
          const mu = nx * sun.x + ny * sun.y + nz * sun.z;
          sunW = smooth01((mu - 0.04) / 0.28);
        }
        const i = (y * W + x) * 4;
        const a = weight[y * W + x] * sunW;
        dest.data[i] = dest.data[i] * (1 - a) + matched[i] * a;
        dest.data[i + 1] = dest.data[i + 1] * (1 - a) + matched[i + 1] * a;
        dest.data[i + 2] = dest.data[i + 2] * (1 - a) + matched[i + 2] * a;
      }
    }
  };
  smooth01 = function smooth01(x) {
    const t = Math.max(0, Math.min(1, x));
    return t * t * (3 - 2 * t);
  };
  let pixels = function pixels(bmp, W, H) {
    const c = bitmapCanvas(bmp);
    if (c.width !== W || c.height !== H) {
      const s = document.createElement("canvas");
      s.width = W;
      s.height = H;
      s.getContext("2d").drawImage(c, 0, 0, W, H);
      return s.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    }
    return c.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  };
  let blurChannel = function blurChannel(src, W, H, radius) {
    const r = Math.max(1, Math.round(radius * 0.55));
    let cur = src;
    for (let pass = 0; pass < 3; pass++) {
      const tmp = new Float32Array(cur.length);
      const out = new Float32Array(cur.length);
      const k = r * 2 + 1;
      for (let y = 0; y < H; y++) {
        let acc2 = 0;
        for (let x = -r; x <= r; x++) acc2 += cur[y * W + Math.max(0, Math.min(W - 1, x))];
        for (let x = 0; x < W; x++) {
          tmp[y * W + x] = acc2 / k;
          acc2 -= cur[y * W + Math.max(0, x - r)];
          acc2 += cur[y * W + Math.min(W - 1, x + r + 1)];
        }
      }
      for (let x = 0; x < W; x++) {
        let acc2 = 0;
        for (let y = -r; y <= r; y++) acc2 += tmp[Math.max(0, Math.min(H - 1, y)) * W + x];
        for (let y = 0; y < H; y++) {
          out[y * W + x] = acc2 / k;
          acc2 -= tmp[Math.max(0, y - r) * W + x];
          acc2 += tmp[Math.min(H - 1, y + r + 1) * W + x];
        }
      }
      cur = out;
    }
    return cur;
  };
  let toneMatch = function toneMatch(sat, base, W, H) {
    const n = W * H;
    const out = new Float32Array(sat.length);
    for (let c = 0; c < 3; c++) {
      const s = new Float32Array(n);
      const b = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const p = i * 4;
        const sum = sat[p] + sat[p + 1] + sat[p + 2];
        s[i] = sum < 24 ? base[p + c] : sat[p + c];
        b[i] = base[p + c];
      }
      const lowS = blurChannel(s, W, H, 28);
      const lowB = blurChannel(b, W, H, 28);
      for (let i = 0; i < n; i++) {
        const p = i * 4;
        if (sat[p] + sat[p + 1] + sat[p + 2] < 24) {
          out[p + c] = base[p + c];
          continue;
        }
        const bias = Math.max(-20, Math.min(20, lowB[i] - lowS[i]));
        out[p + c] = Math.max(0, Math.min(255, sat[p + c] + bias));
      }
    }
    return out;
  };
  let seamAndGapWeight = function seamAndGapWeight(sat, W, H) {
    const w = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const s = sat[i * 4] + sat[i * 4 + 1] + sat[i * 4 + 2];
        let edge = 0;
        if (x > 0) {
          const p = (y * W + x - 1) * 4;
          edge = Math.max(edge, Math.abs(sat[i * 4] - sat[p]) + Math.abs(sat[i * 4 + 1] - sat[p + 1]) + Math.abs(sat[i * 4 + 2] - sat[p + 2]));
        }
        w[i] = s < 24 ? 0 : edge > 140 ? 0.45 : 1;
      }
    }
    const tmp = new Float32Array(w.length);
    for (let pass = 0; pass < 6; pass++) {
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          let acc2 = 0;
          let n = 0;
          for (let dy = -2; dy <= 2; dy++) {
            const yy = y + dy;
            if (yy < 0 || yy >= H) continue;
            for (let dx = -2; dx <= 2; dx++) {
              const xx = x + dx;
              if (xx < 0 || xx >= W) continue;
              acc2 += w[yy * W + xx];
              n++;
            }
          }
          tmp[y * W + x] = acc2 / n;
        }
      }
      w.set(tmp);
    }
    return w;
  };
  let paintGoes = function paintGoes(dest, bmp, W, H, sunDir, satLon) {
    const src = pixels(bmp, W, H);
    const matched = toneMatch(src, dest.data, W, H);
    const out = dest.data;
    const so = satLon * Math.PI / 180;
    const sx0 = Math.cos(so);
    const sz0 = -Math.sin(so);
    let n = 0;
    for (let y = 0; y < H; y++) {
      const lat = (0.5 - (y + 0.5) / H) * Math.PI;
      const cl = Math.cos(lat);
      const sl = Math.sin(lat);
      for (let x = 0; x < W; x++) {
        const lon = (-0.5 + (x + 0.5) / W) * Math.PI * 2;
        const nx = cl * Math.cos(lon);
        const nz = -cl * Math.sin(lon);
        const limb = nx * sx0 + nz * sz0;
        const sun = nx * sunDir.x + sl * sunDir.y + nz * sunDir.z;
        const limbW = smooth01((limb - 0.55) / 0.3);
        const sunW = smooth01((sun - 0.04) / 0.28);
        const si = (y * W + x) * 4;
        if (src[si] + src[si + 1] + src[si + 2] < 24) continue;
        const di = si;
        const edge = limbW * sunW * 0.45;
        if (edge <= 0) continue;
        out[di] = out[di] * (1 - edge) + matched[si] * edge;
        out[di + 1] = out[di + 1] * (1 - edge) + matched[si + 1] * edge;
        out[di + 2] = out[di + 2] * (1 - edge) + matched[si + 2] * edge;
        n++;
      }
    }
    return n;
  };
  let readLocal = async function readLocal() {
    try {
      const res = await fetch("textures/metadata.json?t=" + Date.now());
      if (!res.ok) return null;
      const meta = await res.json();
      const age = Date.now() - new Date(meta.generated_at).getTime();
      return { meta, dayFresh: age >= 0 && age < 50 * 60 * 1e3 };
    } catch (err) {
      return null;
    }
  };
  let ymd = function ymd(date) {
    return date.toISOString().slice(0, 10);
  };
  let addDays = function addDays(date, n) {
    return new Date(date.getTime() + n * 864e5);
  };

