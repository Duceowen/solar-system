  // src/data/live.js
  // Live satellite data worked out in the wallpaper itself (js/live-worker.js),
  // so no separate fetcher program is needed. Files the optional Python fetcher
  // writes into textures/ still win while they are fresh; ?live=1 ignores them.
  let FORCE_LIVE = /[?&]live=1\b/.test(location.search);
  let LIVE_WORKER_V = 3;
  let LiveData = class {
    constructor() {
      this.worker = null;
      this.starting = null;
      this.seq = 1;
      this.pending = /* @__PURE__ */ new Map();
      this.log = [];
    }
    _attach(w) {
      w.onmessage = (ev) => {
        const msg = ev.data || {};
        if (msg.type === "log") {
          this.log.push(new Date().toISOString().slice(11, 19) + " " + msg.text);
          if (this.log.length > 60) this.log.shift();
          return;
        }
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error));
        else p.resolve(msg.result);
      };
      w.onerror = (ev) => {
        for (const p of this.pending.values()) p.reject(new Error(ev.message || "worker error"));
        this.pending.clear();
      };
    }
    _ping(w, ms) {
      return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(false), ms);
        const id = this.seq++;
        this.pending.set(id, { resolve: () => (clearTimeout(timer), resolve(true)), reject: () => (clearTimeout(timer), resolve(false)) });
        w.postMessage({ id, type: "ping" });
      });
    }
    async _start() {
      if (this.worker) return this.worker;
      if (!this.starting) {
        this.starting = (async () => {
          // A worker straight from its file; where the page's origin does not
          // allow that, the same code from a blob.
          try {
            // Versioned, like app.js in index.html: Wallpaper Engine keeps old copies.
            const w = new Worker("js/live-worker.js?v=" + LIVE_WORKER_V);
            this._attach(w);
            if (await this._ping(w, 5e3)) return this.mode = "file", this.worker = w;
            w.terminate();
          } catch (err) {
          }
          const [lib, code] = await Promise.all([
            fetch("js/vendor/hdf5.js").then((r) => r.text()),
            fetch("js/live-worker.js?v=" + LIVE_WORKER_V).then((r) => r.text())
          ]);
          const w = new Worker(URL.createObjectURL(new Blob([lib, "\n", code], { type: "text/javascript" })));
          this._attach(w);
          if (!await this._ping(w, 1e4)) throw new Error("live data worker did not start");
          this.mode = "blob";
          return this.worker = w;
        })();
        this.starting.catch(() => this.starting = null);
      }
      return this.starting;
    }
    async call(type, args) {
      const w = await this._start();
      const id = this.seq++;
      return new Promise((resolve, reject) => {
        this.pending.set(id, { resolve, reject });
        w.postMessage({ id, type, args });
      });
    }
  };
  let live = new LiveData();
  window.__earthLive = live;
  let kvDb = null;
  let kvOpen = function kvOpen() {
    if (kvDb) return kvDb;
    kvDb = new Promise((resolve) => {
      try {
        const req = indexedDB.open("realtime-earth", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("kv");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (err) {
        resolve(null);
      }
    });
    return kvDb;
  };
  let kvGet = async function kvGet(key) {
    const db = await kvOpen();
    if (!db) return void 0;
    return new Promise((resolve) => {
      try {
        const q = db.transaction("kv").objectStore("kv").get(key);
        q.onsuccess = () => resolve(q.result);
        q.onerror = () => resolve(void 0);
      } catch (err) {
        resolve(void 0);
      }
    });
  };
  let kvSet = async function kvSet(key, value) {
    const db = await kvOpen();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(value, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (err) {
        resolve(false);
      }
    });
  };
  // Cloud-free ground from NASA, fetched once a month and kept locally.
  let surfaceBitmap = async function surfaceBitmap(width) {
    const key = "surface-bmng-" + width;
    const cached = await kvGet(key);
    if (cached && cached.blob && Date.now() - cached.t < 30 * 864e5) {
      try {
        return await createImageBitmap(cached.blob);
      } catch (err) {
      }
    }
    try {
      const url = `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=BlueMarble_NextGeneration&FORMAT=image/jpeg&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=${width}&HEIGHT=${width / 2}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error("Blue Marble " + res.status);
      const blob = await res.blob();
      if (blob.size < 2e5) throw new Error("Blue Marble came back empty");
      await kvSet(key, { blob, t: Date.now() });
      return await createImageBitmap(blob);
    } catch (err) {
      note(err);
      if (cached && cached.blob) return createImageBitmap(cached.blob).catch(() => null);
      return null;
    }
  };

  // src/core/pause.js
  // Wallpaper Engine calls setPaused when the wallpaper is covered (games,
  // fullscreen apps). While paused, skip rendering and network refreshes;
  // anything that came due runs once on resume.
  let wallpaperPause = { paused: false, jobs: [] };
  let isWallpaperPaused = function isWallpaperPaused() {
    return wallpaperPause.paused || document.hidden;
  };
  let liveInterval = function liveInterval(fn, ms) {
    const job = { fn, due: false };
    wallpaperPause.jobs.push(job);
    return setInterval(() => {
      if (isWallpaperPaused()) job.due = true;
      else fn();
    }, ms);
  };
  let setWallpaperPaused = function setWallpaperPaused(paused) {
    wallpaperPause.paused = !!paused;
    // Off the graphics card while paused, back on it first thing (js/core/gpu-memory.js).
    GpuMem.paused(isWallpaperPaused());
    if (isWallpaperPaused()) return;
    if (wallpaperPause.onResume) wallpaperPause.onResume();
    for (const job of wallpaperPause.jobs) {
      if (!job.due) continue;
      job.due = false;
      try {
        job.fn();
      } catch (_) {
      }
    }
  };
  document.addEventListener("visibilitychange", () => setWallpaperPaused(wallpaperPause.paused));

