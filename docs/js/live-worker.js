/* Real-Time Earth: live satellite data, worked out inside the wallpaper.
 *
 * A port of the old Python fetcher. Runs in a Web Worker so none of this
 * touches the frame rate:
 *   - NOAA GMGSI global longwave infrared (hourly, five geostationary satellites)
 *     turned into cloud opacity against a per-pixel clear-sky reference,
 *   - sharper GOES-East/West infrared from NASA GIBS, from the same 10 minutes,
 *     level-matched and folded in on the well-viewed part of each disk,
 *   - NOAA GOES GLM lightning flashes.
 * Every source is public domain and served with CORS, so nothing is hosted
 * anywhere for this wallpaper. HDF5/netCDF4 files are read with jsfive
 * (vendor/hdf5.js, public domain).
 */
if (typeof hdf5 === "undefined") importScripts("vendor/hdf5.js");

const GMGSI = "https://noaa-gmgsi-pds.s3.amazonaws.com";
const GIBS = "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi";
const GOES = [
  { name: "GOES-East", ir: "GOES-East_ABI_Band13_Clean_Infrared", lon: -75.2 },
  { name: "GOES-West", ir: "GOES-West_ABI_Band13_Clean_Infrared", lon: -137.0 }
];
const GLM = [
  { bucket: "https://noaa-goes19.s3.amazonaws.com", sat: "G19" },
  { bucket: "https://noaa-goes18.s3.amazonaws.com", sat: "G18" }
];

// GMGSI v3 grid. Rows are evenly spaced in Mercator y, columns evenly in
// longitude, and column 0 repeats the dateline. Measured from the files, so
// the 60 MB lat/lon arrays never have to be decompressed here.
const GRID = { rows: 3000, cols: 4999, latMax: 72.71541, latMin: -72.73677, lon0: -179.928377, dLon: 0.0720089572 };

// Clear-sky reference (see fetch_earth.py for the reasoning).
const CLEAR_KEY = "clear-sky-v1";
const DRIFT_PER_HOUR = 0.6;
const MARGIN = 12;
const SCALE = 58;
const MIN_FRAMES = 6;
const BOOTSTRAP_HOURS = [22, 20, 18, 16, 14, 12, 10, 8, 6, 4, 2]; // oldest first

// ---------------------------------------------------------------- utilities
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth01 = (x) => {
  x = clamp01(x);
  return x * x * (3 - 2 * x);
};
const merc = (latDeg) => Math.log(Math.tan(Math.PI / 4 + (latDeg * Math.PI) / 360));
const pad = (n, w = 2) => String(n).padStart(w, "0");

function log(text) {
  postMessage({ type: "log", text });
}

async function getBuffer(url, min = 800) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  const buf = await res.arrayBuffer();
  if (buf.byteLength < min) throw new Error(`short response from ${url}`);
  return buf;
}

async function listKeys(bucket, prefix, max = 5) {
  const res = await fetch(`${bucket}/?list-type=2&prefix=${encodeURIComponent(prefix)}&max-keys=${max}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`listing ${res.status}`);
  const text = await res.text();
  return [...text.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1]);
}

function keyTime(key) {
  const m = /_s(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(key);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : Date.now();
}

// ------------------------------------------------------------ small key/value store
let dbPromise = null;
function db() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open("realtime-earth", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("kv");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (err) {
      resolve(null);
    }
  });
  return dbPromise;
}
async function kvGet(key) {
  const d = await db();
  if (!d) return undefined;
  return new Promise((resolve) => {
    try {
      const q = d.transaction("kv").objectStore("kv").get(key);
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => resolve(undefined);
    } catch (err) {
      resolve(undefined);
    }
  });
}
async function kvSet(key, value) {
  const d = await db();
  if (!d) return false;
  return new Promise((resolve) => {
    try {
      const tx = d.transaction("kv", "readwrite");
      tx.objectStore("kv").put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (err) {
      resolve(false);
    }
  });
}

// ------------------------------------------------------------------- GMGSI
async function latestGmgsiKey() {
  const now = Date.now();
  for (let back = 0; back < 6; back++) {
    const d = new Date(now - back * 3600e3);
    const prefix = `GMGSI_LW/${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}/${pad(d.getUTCHours())}/`;
    const keys = (await listKeys(GMGSI, prefix)).filter((k) => k.endsWith(".nc"));
    if (keys.length) return keys[keys.length - 1];
  }
  throw new Error("no GMGSI image in the last 6 hours");
}

async function gmgsiKeyAt(ms) {
  const d = new Date(ms);
  const prefix = `GMGSI_LW/${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}/${pad(d.getUTCHours())}/`;
  const keys = (await listKeys(GMGSI, prefix)).filter((k) => k.endsWith(".nc"));
  return keys.length ? keys[keys.length - 1] : null;
}

/** Brightness values (0-255, high = cold) on the GMGSI grid, dateline column dropped. */
async function readGmgsi(key) {
  const buf = await getBuffer(`${GMGSI}/${key}`, 100000);
  const file = new hdf5.File(buf, key);
  const ds = file.get("data");
  const shape = ds.shape;
  if (shape.length !== 3 || shape[1] !== GRID.rows || shape[2] !== GRID.cols) {
    throw new Error(`unexpected GMGSI grid ${shape.join("x")}`);
  }
  const raw = ds.value;
  const rows = GRID.rows;
  const cols = GRID.cols - 1;
  const data = new Float32Array(rows * cols);
  for (let r = 0; r < rows; r++) {
    const src = r * GRID.cols + 1;
    const dst = r * cols;
    for (let c = 0; c < cols; c++) data[dst + c] = raw[src + c];
  }
  return { data, rows, cols, time: keyTime(key) };
}

const isValid = (v) => v > 1 && v < 254;

function foldClear(st, data, t) {
  const n = data.length;
  if (!st.ref) {
    st.ref = new Float32Array(n);
    for (let i = 0; i < n; i++) st.ref[i] = isValid(data[i]) ? data[i] : 255;
    st.n = 1;
    st.t = t;
    return;
  }
  let add = 0;
  if (t >= st.t) {
    add = DRIFT_PER_HOUR * Math.min(48, Math.max(0, (t - st.t) / 3600e3));
    st.t = t;
  }
  const ref = st.ref;
  for (let i = 0; i < n; i++) {
    let r = ref[i] + add;
    if (r > 255) r = 255;
    const v = data[i];
    const f = isValid(v) ? v : 255;
    ref[i] = f < r ? f : r;
  }
  st.n++;
}

// The page passes in the saved reference and stores what comes back: storage
// is not always open to workers (a wallpaper loaded from a local file).
let clearMem = null; // this session's copy, so the page sends it only once
async function updateClearSky(frame, key, saved) {
  const st = { ref: null, n: 0, t: 0, seen: [] };
  if (clearMem) saved = clearMem;
  else if (saved === undefined) saved = await kvGet(CLEAR_KEY);
  if (saved && saved.ref) clearMem = saved;
  if (saved && saved.ref && saved.ref.length === frame.data.length) {
    st.ref = Float32Array.from(saved.ref);
    st.n = saved.n;
    st.t = saved.t;
    st.seen = saved.seen || [];
  }
  let changed = false;
  if (!st.ref) {
    // First run: fold in the past day so the reference works now, not tomorrow.
    log("building clear-sky reference from the past day");
    for (const back of BOOTSTRAP_HOURS) {
      try {
        const old = await gmgsiKeyAt(frame.time - back * 3600e3);
        if (!old || st.seen.includes(old)) continue;
        const f = await readGmgsi(old);
        foldClear(st, f.data, f.time);
        st.seen.push(old);
      } catch (err) {
        log(`clear-sky history -${back}h skipped: ${err.message}`);
      }
    }
    changed = true;
  }
  if (!st.seen.includes(key)) {
    foldClear(st, frame.data, frame.time);
    st.seen.push(key);
    changed = true;
  }
  if (changed) {
    const ref8 = new Uint8Array(st.ref.length);
    for (let i = 0; i < ref8.length; i++) ref8[i] = Math.min(255, Math.max(0, Math.round(st.ref[i])));
    st.save = { ref: ref8, n: st.n, t: st.t, seen: st.seen.slice(-40) };
    clearMem = { ...st.save, ref: ref8.slice() }; // st.save.ref may be handed to the page
    st.stored = await kvSet(CLEAR_KEY, st.save);
  }
  return st;
}

function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const k = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let d = -r; d <= r; d++) s += src[row + Math.min(w - 1, Math.max(0, x + d))];
      tmp[row + x] = s / k;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let d = -r; d <= r; d++) s += tmp[Math.min(h - 1, Math.max(0, y + d)) * w + x];
      out[y * w + x] = s / k;
    }
  }
  return out;
}

/** Cloud opacity 0..1 on the GMGSI grid; -1 where there is no data. */
function gridOpacity(frame, ref) {
  const { data, rows, cols } = frame;
  const op = new Float32Array(rows * cols);
  let soft = null;
  const sw = Math.floor(cols / 4);
  const sh = Math.floor(rows / 4);
  if (ref) {
    // Spots under cloud the whole time are filled from their neighbours.
    let small = new Float32Array(sw * sh);
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        let s = 0;
        for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) s += ref[(y * 4 + j) * cols + x * 4 + i];
        small[y * sw + x] = s / 16;
      }
    }
    for (let p = 0; p < 3; p++) small = boxBlur(small, sw, sh, 1);
    soft = small;
  }
  for (let r = 0; r < rows; r++) {
    const sy = Math.min(sh - 1.001, Math.max(0, (r + 0.5) / 4 - 0.5));
    const y0 = Math.floor(sy);
    const fy = sy - y0;
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const v = data[i];
      if (!isValid(v)) {
        op[i] = -1;
        continue;
      }
      const absolute = clamp01((v - 125) / 65);
      let out = absolute;
      if (ref) {
        const sx = Math.min(sw - 1.001, Math.max(0, (c + 0.5) / 4 - 0.5));
        const x0 = Math.floor(sx);
        const fx = sx - x0;
        const a = soft[y0 * sw + x0];
        const b = soft[y0 * sw + x0 + 1];
        const cc = soft[(y0 + 1) * sw + x0];
        const d = soft[(y0 + 1) * sw + x0 + 1];
        const blurred = (a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy;
        const rf = Math.min(ref[i], blurred + 4);
        const rel = clamp01((v - rf - MARGIN) / SCALE);
        // Lower of the two: frozen ground fools the absolute reading, a desert
        // at night fools the daytime-warm reference.
        out = Math.min(rel, absolute);
      }
      out = Math.max(out, clamp01((v - 175) / 40)); // very cold tops: always cloud
      op[i] = out;
    }
  }
  return op;
}

const cubic = (t, p0, p1, p2, p3) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));

/** Mercator grid -> equirectangular W x H (row 0 = north). Returns op and mask. */
function resample(op, rows, cols, W, H) {
  const outOp = new Float32Array(W * H);
  const outMask = new Float32Array(W * H);
  const y0m = merc(GRID.latMax);
  const y1m = merc(GRID.latMin);
  const colF = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    const lon = -180 + ((x + 0.5) / W) * 360;
    colF[x] = Math.min(cols - 1, Math.max(0, (lon - GRID.lon0) / GRID.dLon));
  }
  // Horizontally resampled grid rows, cached: neighbouring output rows share them.
  const cache = new Map();
  const hrow = (r) => {
    r = Math.min(rows - 1, Math.max(0, r));
    let row = cache.get(r);
    if (row) return row;
    const vals = new Float32Array(W);
    const ok = new Uint8Array(W);
    const base = r * cols;
    for (let x = 0; x < W; x++) {
      const cf = colF[x];
      const c1 = Math.floor(cf);
      const t = cf - c1;
      const g = (c) => {
        const v = op[base + Math.min(cols - 1, Math.max(0, c))];
        return v < 0 ? 0 : v;
      };
      vals[x] = cubic(t, g(c1 - 1), g(c1), g(c1 + 1), g(c1 + 2));
      ok[x] = op[base + Math.min(cols - 1, Math.round(cf))] >= 0 ? 1 : 0;
    }
    row = { vals, ok };
    cache.set(r, row);
    if (cache.size > 8) cache.delete(cache.keys().next().value);
    return row;
  };
  const scale = 8192 / W; // grain matches the Python output at any size
  for (let y = 0; y < H; y++) {
    const lat = 90 - ((y + 0.5) / H) * 180;
    if (lat > GRID.latMax || lat < GRID.latMin) continue;
    const fade = smooth01((GRID.latMax - lat) / 6) * smooth01((lat - GRID.latMin) / 6);
    const rf = ((y0m - merc(lat)) / (y0m - y1m)) * (rows - 1);
    const r1 = Math.floor(rf);
    const t = rf - r1;
    const a = hrow(r1 - 1).vals;
    const b = hrow(r1);
    const c = hrow(r1 + 1).vals;
    const d = hrow(r1 + 2).vals;
    const near = t < 0.5 ? b.ok : hrow(r1 + 1).ok;
    const yy = y * scale;
    const o = y * W;
    for (let x = 0; x < W; x++) {
      if (!near[x]) continue;
      let v = clamp01(cubic(t, a[x], b.vals[x], c[x], d[x]));
      const xx = x * scale;
      const grain = Math.sin(yy * 0.37 + xx * 0.17) * Math.sin(yy * 0.11 - xx * 0.23);
      v = clamp01(v + grain * 0.035 * v * (1 - v));
      outOp[o + x] = v * fade;
      outMask[o + x] = fade;
    }
  }
  return { op: outOp, mask: outMask };
}

// -------------------------------------------------------- GOES sharpening
function goesOpacity(r, g, b, a) {
  if (a < 38) return -1;
  const R = r / 255, G = g / 255, B = b / 255;
  const mx = Math.max(R, G, B);
  const sat = mx - Math.min(R, G, B);
  let op = clamp01((sat - 0.08) / 0.34);
  if (R > G && R > B && sat > 0.12) op = Math.max(op, 0.9);
  if (sat < 0.06) op = clamp01(((R + G + B) / 3 - 0.72) / 0.23) * 0.35;
  return op;
}

function quantileMap(src, ref, sel) {
  // Values over the overlap, sampled to keep the sort cheap.
  const idx = [];
  for (let i = 0; i < sel.length; i++) if (sel[i]) idx.push(i);
  if (idx.length < 5000) return null;
  const step = Math.max(1, Math.floor(idx.length / 300000));
  const a = [];
  const b = [];
  for (let k = 0; k < idx.length; k += step) {
    a.push(src[idx[k]]);
    b.push(ref[idx[k]]);
  }
  a.sort((x, y) => x - y);
  b.sort((x, y) => x - y);
  const qa = [];
  const qb = [];
  for (let q = 0; q <= 40; q++) {
    const at = Math.round((q / 40) * (a.length - 1));
    qa.push(a[at] + q * 1e-6);
    qb.push(b[at]);
  }
  for (let q = 1; q <= 40; q++) if (qa[q] <= qa[q - 1]) qa[q] = qa[q - 1] + 1e-6;
  return (v) => {
    if (v <= qa[0]) return qb[0];
    if (v >= qa[40]) return qb[40];
    let lo = 0;
    let hi = 40;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (qa[mid] <= v) lo = mid;
      else hi = mid;
    }
    return qb[lo] + ((v - qa[lo]) / (qa[hi] - qa[lo])) * (qb[hi] - qb[lo]);
  };
}

async function loadPixels(url, w, h) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`${res.status}`);
  const blob = await res.blob();
  if (blob.size < 2000) throw new Error("empty image");
  const bmp = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close && bmp.close();
  return ctx.getImageData(0, 0, w, h).data;
}

async function sharpenWithGoes(out, W, H, when) {
  if (typeof OffscreenCanvas === "undefined") return [];
  const tw = Math.min(W, 4096);
  const th = tw / 2;
  const f = W / tw;
  // The mosaic at GOES resolution, to match levels against.
  const ref = new Float32Array(tw * th);
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      let s = 0;
      for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) s += out.op[(y * f + j) * W + x * f + i];
      ref[y * tw + x] = s / (f * f);
    }
  }
  const d = new Date(Math.floor(when / 600e3) * 600e3);
  const stamp = d.toISOString().slice(0, 19) + "Z";
  const accOp = new Float32Array(tw * th);
  const accW = new Float32Array(tw * th);
  const used = [];
  for (const sat of GOES) {
    let px;
    try {
      px = await loadPixels(
        `${GIBS}?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=${sat.ir}&FORMAT=image/png&TRANSPARENT=TRUE&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=${tw}&HEIGHT=${th}&TIME=${stamp}`,
        tw,
        th
      );
    } catch (err) {
      log(`${sat.name} sharpen skipped: ${err.message}`);
      continue;
    }
    const gop = new Float32Array(tw * th);
    const wt = new Float32Array(tw * th);
    const sel = new Uint8Array(tw * th);
    let valid = 0;
    const so = (sat.lon * Math.PI) / 180;
    for (let y = 0; y < th; y++) {
      const lat = ((90 - ((y + 0.5) / th) * 180) * Math.PI) / 180;
      const cl = Math.cos(lat);
      for (let x = 0; x < tw; x++) {
        const i = y * tw + x;
        const p = i * 4;
        const g = goesOpacity(px[p], px[p + 1], px[p + 2], px[p + 3]);
        if (g < 0) continue;
        valid++;
        const lon = ((-180 + ((x + 0.5) / tw) * 360) * Math.PI) / 180;
        // Day and night alike; fade well before the disk edge, where pixels smear.
        const w = smooth01((cl * Math.cos(lon - so) - 0.4) / 0.35) * 0.7;
        gop[i] = g;
        wt[i] = w;
        sel[i] = w > 0.35 ? 1 : 0;
      }
    }
    if (valid < tw * th * 0.05) {
      log(`${sat.name} sharpen skipped: no data at ${stamp}`);
      continue;
    }
    const map = quantileMap(gop, ref, sel);
    for (let i = 0; i < gop.length; i++) {
      const w = wt[i];
      if (w <= 0) continue;
      accOp[i] += (map ? map(gop[i]) : gop[i]) * w;
      accW[i] += w;
    }
    used.push(sat.name);
  }
  if (!used.length) return used;
  for (let y = 0; y < H; y++) {
    const sy = Math.min(th - 1.001, Math.max(0, (y + 0.5) / f - 0.5));
    const y0 = Math.floor(sy);
    const fy = sy - y0;
    for (let x = 0; x < W; x++) {
      const sx = Math.min(tw - 1.001, Math.max(0, (x + 0.5) / f - 0.5));
      const x0 = Math.floor(sx);
      const fx = sx - x0;
      const i00 = y0 * tw + x0;
      const bl = (arr) => (arr[i00] * (1 - fx) + arr[i00 + 1] * fx) * (1 - fy) + (arr[i00 + tw] * (1 - fx) + arr[i00 + tw + 1] * fx) * fy;
      const aw = bl(accW);
      if (aw <= 0) continue;
      const m = Math.min(1, aw);
      const g = clamp01(bl(accOp) / Math.max(aw, 1e-4));
      const o = y * W + x;
      out.op[o] = out.op[o] * (1 - m) + g * m;
      if (m > 0.15) out.mask[o] = 1;
    }
  }
  return used;
}

// ------------------------------------------------------------------ clouds
let lastClouds = null;

async function clouds({ width, sharpen, clear }) {
  const W = width >= 8192 ? 8192 : 4096;
  const H = W / 2;
  const key = await latestGmgsiKey();
  const tag = `${key}|${W}|${sharpen ? 1 : 0}`;
  if (lastClouds && lastClouds.tag === tag) return { unchanged: true, time: lastClouds.time };
  log(`GMGSI ${key}`);
  const frame = await readGmgsi(key);
  let ref = null;
  let method = "absolute";
  let save = null;
  try {
    const st = await updateClearSky(frame, key, clear === undefined ? undefined : clear || null);
    if (st.save && !st.stored) save = st.save;
    if (st.n >= MIN_FRAMES) {
      ref = st.ref;
      method = `clear-sky relative (${st.n} frames)`;
    }
  } catch (err) {
    log(`clear-sky reference skipped: ${err.message}`);
  }
  const gop = gridOpacity(frame, ref);
  frame.data = null;
  ref = null;
  const out = resample(gop, frame.rows, frame.cols, W, H);
  let used = [];
  if (sharpen) {
    try {
      used = await sharpenWithGoes(out, W, H, frame.time);
    } catch (err) {
      log(`GOES sharpen failed: ${err.message}`);
    }
  }
  // Rows south-first, as a texture with v = 0 at the south pole expects.
  const rgba = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const src = (H - 1 - y) * W;
    const dst = y * W * 4;
    for (let x = 0; x < W; x++) {
      const o = Math.round(out.op[src + x] * 255);
      const p = dst + x * 4;
      rgba[p] = o;
      rgba[p + 1] = Math.round(out.mask[src + x] * 255);
      rgba[p + 2] = o;
      rgba[p + 3] = 255;
    }
  }
  const time = new Date(frame.time).toISOString().slice(0, 19) + "Z";
  lastClouds = { tag, time };
  return { width: W, height: H, rgba, time, method, sharpened: used, key, clear: save };
}

// --------------------------------------------------------------- lightning
async function lightning() {
  const now = Date.now();
  const strikes = [];
  const sources = [];
  for (const { bucket, sat } of GLM) {
    try {
      let key = null;
      for (let lag = 1; lag <= 4 && !key; lag++) {
        const d = new Date(now - lag * 60e3);
        const start = Date.UTC(d.getUTCFullYear(), 0, 1);
        const doy = pad(Math.floor((d.getTime() - start) / 864e5) + 1, 3);
        const y = d.getUTCFullYear();
        const hh = pad(d.getUTCHours());
        const mm = pad(d.getUTCMinutes());
        const keys = await listKeys(bucket, `GLM-L2-LCFA/${y}/${doy}/${hh}/OR_GLM-L2-LCFA_${sat}_s${y}${doy}${hh}${mm}`, 8);
        if (keys.length) key = keys[keys.length - 1];
      }
      if (!key) continue;
      const file = new hdf5.File(await getBuffer(`${bucket}/${key}`), key);
      const lat = file.get("flash_lat").value;
      const lon = file.get("flash_lon").value;
      let t0;
      try {
        // Seconds since 2000-01-01 12:00 UTC.
        t0 = Date.UTC(2000, 0, 1, 12) + Number(file.get("product_time").value[0]) * 1e3;
      } catch (err) {
        t0 = NaN;
      }
      if (!isFinite(t0)) {
        const m = /_s(\d{4})(\d{3})(\d{2})(\d{2})(\d{2})/.exec(key);
        t0 = m ? Date.UTC(+m[1], 0, 1, +m[3], +m[4], +m[5]) + (+m[2] - 1) * 864e5 : now;
      }
      const when = new Date(t0).toISOString().slice(0, 19) + "Z";
      for (let i = 0; i < lat.length; i++) {
        let lo = lon[i];
        const la = lat[i];
        if (!isFinite(la) || !isFinite(lo)) continue;
        if (lo > 180) lo -= 360;
        strikes.push({ lat: Math.round(la * 1000) / 1000, lon: Math.round(lo * 1000) / 1000, time: when, energy: 1 });
      }
      sources.push(`NOAA ${sat} GLM L2 LCFA`);
    } catch (err) {
      log(`GLM ${sat} skipped: ${err.message}`);
    }
  }
  return { generated_at: new Date(now).toISOString().slice(0, 19) + "Z", sources, strikes: strikes.slice(0, 4000) };
}

// ------------------------------------------------------ GLM, file by file
// One satellite's GLM L2 LCFA files newer than `after` (a key), newest
// `first` files when there is no `after`. Each file is 20 s of flashes.
// Returns per-file flash arrays with absolute times, plus the bytes moved.
// jsfive returns no attributes for some of these variables (seen for
// flash_time_offset_of_first_event and flash_area, Dec 2026), so known values
// from the product definition stand in (checked with h5py on a G19 file).
function glmScaled(file, name, fallback) {
  const ds = file.get(name);
  const raw = ds.value;
  let at = ds.attrs || {};
  if (at.scale_factor === undefined && fallback) at = fallback;
  const one = (v) => (Array.isArray(v) || ArrayBuffer.isView(v) ? Number(v[0]) : Number(v));
  const scale = at.scale_factor !== undefined ? one(at.scale_factor) : 1;
  const offset = at.add_offset !== undefined ? one(at.add_offset) : 0;
  const unsigned = String(at._Unsigned || "").toLowerCase() === "true";
  const bits = ds.dtype && /2$/.test(String(ds.dtype)) ? 65536 : ds.dtype && /1$/.test(String(ds.dtype)) ? 256 : 65536;
  const out = new Float64Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    let v = Number(raw[i]);
    if (unsigned && v < 0) v += bits;
    out[i] = v * scale + offset;
  }
  return { v: out, units: String(at.units || "") };
}
function unitsEpoch(units) {
  // "seconds since 2026-12-19 10:00:00.000"
  const m = /since\s+(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(units);
  if (!m) return NaN;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) + parseFloat(m[6]) * 1e3;
}
function glmHourPrefix(ms) {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const doy = pad(Math.floor((ms - Date.UTC(y, 0, 1)) / 864e5) + 1, 3);
  return `GLM-L2-LCFA/${y}/${doy}/${pad(d.getUTCHours())}/`;
}
async function glmList(bucket, prefix, after) {
  let url = `${bucket}/?list-type=2&prefix=${encodeURIComponent(prefix)}`;
  if (after && after.startsWith(prefix)) url += `&start-after=${encodeURIComponent(after)}`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`listing ${res.status}`);
  const text = await res.text();
  return { keys: [...text.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1]), bytes: text.length };
}
async function glm({ sat, after, first = 3, max = 4 }) {
  const g = GLM.find((x) => x.sat === sat);
  if (!g) throw new Error(`no GLM ${sat}`);
  const now = Date.now();
  let bytes = 0;
  let keys = [];
  // This hour, and the previous one when the newest files may still be there.
  for (const ms of [now - 3600e3, now]) {
    const prefix = glmHourPrefix(ms);
    if (after && after > prefix + "\uffff") continue;
    const l = await glmList(g.bucket, prefix, after);
    bytes += l.bytes;
    keys.push(...l.keys);
  }
  keys = keys.filter((k) => /OR_GLM-L2-LCFA_/.test(k) && (!after || k > after)).sort();
  keys = after ? keys.slice(-max) : keys.slice(-first);
  const files = [];
  for (const key of keys) {
    try {
      const buf = await getBuffer(`${g.bucket}/${key}`);
      bytes += buf.byteLength;
      const file = new hdf5.File(buf, key);
      const lat = file.get("flash_lat").value;
      const lon = file.get("flash_lon").value;
      const tl = glmScaled(file, "flash_time_offset_of_last_event", { scale_factor: 0.00038147560553625226, add_offset: -5, _Unsigned: "true", units: "" });
      const tf = glmScaled(file, "flash_time_offset_of_first_event", file.get("flash_time_offset_of_last_event").attrs);
      let area = null;
      try {
        // m2, 152601.859375 per count; turned into km2 below.
        area = glmScaled(file, "flash_area", { scale_factor: 152601.859375, add_offset: 0, _Unsigned: "true", units: "m2" }).v;
      } catch (err) {}
      let t0 = unitsEpoch(tf.units);
      if (!isFinite(t0)) t0 = unitsEpoch(tl.units);
      if (!isFinite(t0)) t0 = keyTimeSec(key);
      const n = lat.length;
      const out = new Float64Array(n * 5); // lat, lon, first ms, last ms, area km2
      let k = 0;
      for (let i = 0; i < n; i++) {
        const la = Number(lat[i]);
        let lo = Number(lon[i]);
        if (!isFinite(la) || !isFinite(lo)) continue;
        if (lo > 180) lo -= 360;
        out[k++] = la;
        out[k++] = lo;
        out[k++] = t0 + tf.v[i] * 1e3;
        out[k++] = t0 + tl.v[i] * 1e3;
        out[k++] = area ? area[i] / 1e6 : 100;
      }
      files.push({ key, n: k / 5, flashes: out.slice(0, k), bytes: buf.byteLength });
    } catch (err) {
      log(`GLM ${sat} ${key.slice(-60)}: ${err.message}`);
    }
  }
  return { sat, files, bytes, last: keys.length ? keys[keys.length - 1] : after || null };
}
function keyTimeSec(key) {
  const m = /_s(\d{4})(\d{3})(\d{2})(\d{2})(\d{2})(\d)/.exec(key);
  return m ? Date.UTC(+m[1], 0, 1, +m[3], +m[4], +m[5]) + (+m[2] - 1) * 864e5 + +m[6] * 100 : Date.now();
}

// ----------------------------------------------------------------- dispatch
// Heavy jobs one at a time: an 8K cloud pass holds a few hundred MB while it
// runs. Lightning has its own queue so a cloud pass never holds it up.
const queues = { heavy: Promise.resolve(), light: Promise.resolve() };
self.onmessage = (ev) => {
  const { id, type, args } = ev.data || {};
  const q = type === "clouds" ? "heavy" : "light";
  queues[q] = queues[q].then(async () => {
    try {
      let result;
      if (type === "ping") result = { ok: true };
      else if (type === "clouds") result = await clouds(args || {});
      else if (type === "lightning") result = await lightning();
      else if (type === "glm") result = await glm(args || {});
      else throw new Error(`unknown job ${type}`);
      const transfer = result && result.rgba ? [result.rgba.buffer] : [];
      if (result && result.clear) transfer.push(result.clear.ref.buffer);
      if (result && result.files) for (const f of result.files) transfer.push(f.flashes.buffer);
      postMessage({ id, result }, transfer);
    } catch (err) {
      postMessage({ id, error: String((err && err.message) || err) });
    }
  });
};
