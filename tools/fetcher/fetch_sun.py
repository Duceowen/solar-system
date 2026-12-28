"""Caches the Sun's live imagery for the wallpaper (data/sun/).

Helioviewer.org, the HEK flare list (via Helioviewer) and NSO GONG send no
CORS header, so the wallpaper cannot ask them directly; like the Horizons
caches, this script fetches them and writes files the wallpaper reads. Run by
the per-user task "EarthWallpaperSun" every 5 minutes (install-sun-task.ps1);
each part keeps its own schedule in data/sun/fetch-state.json, so most runs
do one cheap check and exit. Nothing is fetched while Wallpaper Engine is not
running (unless --force).

  frames   every 15 min: for each filter, the last 6 hours of SDO frames from
           Helioviewer takeScreenshot (1024 px, 2.9 arcsec/px, centred on the
           Sun), one per 12 minutes, as JPG (quality 85). On first use newest
           first, so the newest shows at once; later only new frames, oldest
           dropped. A frame whose image id equals its neighbour's is skipped.
           -> data/sun/frames/<sourceId>/<yyyymmddThhmmss>.jpg + frames.json
           When Helioviewer fails or is more than 3 hours behind, the same
           loop from NASA's own SDO image archive (sdo_frames), reframed and
           toned to match; if that fails too, the SDO "latest" still.
  hek      flare locations (SSW Latest Events, Flare Detective). The events
           call is a snapshot of what is active at startTime, so it is asked
           at each GOES flare's peak (C1 and up, last 24 h) until HEK places
           it: every 5 min while the flare is on (or ended < 60 min ago), else
           every 30 min; plus "now" every 30 min. -> data/sun/hek.json (8 days)
  gong     hourly: the newest NSO GONG zero-point-corrected hourly synoptic
           magnetogram (mrzqs), unzipped. -> data/sun/gong.fits + gong.json
  crln     with each frames run: Helioviewer getJP2Header CRLN_OBS of the
           newest AIA 171 image (for checking the wallpaper's own Carrington
           longitude). -> in frames.json

Errors back off per part (5 min doubling to 2 h). One request at a time.
Flags: --force (ignore schedules and the Wallpaper Engine check),
--only=frames,hek,gong; --hek-at=ISO (also merge the HEK window ending then,
for replaying an old flare). Standard library + Pillow.
"""
import datetime as dt
import gzip
import io
import json
import logging
import math
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
# RTE_PROJECT: the website's data run (site repo tools/fetcher/run_web.py)
# points this at its docs/ folder; unset, it is the wallpaper.
WEB = bool(os.environ.get("RTE_PROJECT"))
PROJECT = os.environ.get("RTE_PROJECT") or r"C:\Program Files (x86)\Steam\steamapps\common\wallpaper_engine\projects\myprojects\realtime-earth"
OUT = os.path.join(PROJECT, "data", "sun")
FRAMES_DIR = os.path.join(OUT, "frames")
STATE_FILE = os.path.join(OUT, "fetch-state.json")
LOG_FILE = os.path.join(HERE, "logs", "sun.log")
HV = "https://api.helioviewer.org/v2/"
UA = {"User-Agent": "EarthWallpaper-sun-fetcher/1.0"}
# Helioviewer source ids, and the SDO quick-look product for the fallback.
FILTERS = {9: "0131", 10: "0171", 13: "0304", 18: "HMIIC", 19: "HMIB"}
SCALE = 2.9          # arcsec per pixel
SIZE = 1024
RSUN_1AU = 959.63    # Helioviewer scales every image to the Sun's size from 1 AU
STEP_MIN = 12
HV_LATE_H = 3        # Helioviewer further behind than this: SDO's own archive (2 h is usual for HMI)
SPAN_H = 6
FRAMES_EVERY = 15 * 60
HEK_FAST, HEK_SLOW = 5 * 60, 30 * 60
GONG_EVERY = 3600
SWPC_LATEST = "https://services.swpc.noaa.gov/json/goes/primary/xray-flares-latest.json"

log = logging.getLogger("sun")


def setup_log():
    os.makedirs(os.path.dirname(LOG_FILE), exist_ok=True)
    h = logging.FileHandler(LOG_FILE, encoding="utf-8")
    h.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    log.addHandler(h)
    log.setLevel(logging.INFO)
    if sys.stderr is not None and sys.executable.lower().endswith("python.exe"):
        log.addHandler(logging.StreamHandler(sys.stderr))


def utcnow():
    return dt.datetime.now(dt.timezone.utc)


def iso(t):
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_t(s):
    s = s.strip().replace(" ", "T").rstrip("Z")
    for f in ("%Y-%m-%dT%H:%M:%S.%f", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M"):
        try:
            return dt.datetime.strptime(s, f).replace(tzinfo=dt.timezone.utc)
        except ValueError:
            pass
    raise ValueError("bad time " + s)


def get(url, timeout=90):
    """One GET; returns (bytes, content-type). Raises on HTTP errors."""
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(), r.headers.get("Content-Type", "")


def get_json(url, timeout=90):
    b, _ = get(url, timeout)
    return json.loads(b.decode("utf-8"))


def write_json(path, doc):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, separators=(",", ":"))
    os.replace(tmp, path)


def read_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def we_running():
    try:
        out = subprocess.run(["tasklist", "/FO", "CSV", "/NH"], capture_output=True, text=True, timeout=20,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout.lower()
    except Exception:
        return True
    return "wallpaper32.exe" in out or "wallpaper64.exe" in out


# ---------------------------------------------------------------- frames
def grid_times(now):
    step = STEP_MIN * 60
    t = int(now.timestamp()) // step * step
    n = SPAN_H * 60 // STEP_MIN
    return [dt.datetime.fromtimestamp(t - k * step, dt.timezone.utc) for k in range(n)]


def closest(source, t):
    j = get_json(f"{HV}getClosestImage/?date={iso(t)}&sourceId={source}")
    if "id" not in j:
        raise RuntimeError(f"getClosestImage {source} {iso(t)}: {str(j)[:120]}")
    return str(j["id"]), parse_t(j["date"]), float(j.get("dsun") or 0)


def screenshot(source, t):
    q = (f"{HV}takeScreenshot/?date={iso(t)}&imageScale={SCALE}&layers=[{source},1,100]"
         f"&x0=0&y0=0&width={SIZE}&height={SIZE}&display=true&watermark=false")
    b, ctype = get(q, timeout=120)
    if "image" not in ctype:
        raise RuntimeError(f"takeScreenshot {source}: {b[:120]!r}")
    return b


def to_jpg(png_bytes, path):
    from PIL import Image
    im = Image.open(io.BytesIO(png_bytes)).convert("RGB")
    tmp = path + ".tmp"
    im.save(tmp, "JPEG", quality=85, optimize=True)
    os.replace(tmp, path)


# NASA's SDO image archive (sdo.gsfc.nasa.gov, one 1024 px JPG every 10 to 15
# min): product, arcsec per pixel, and the tone curve per channel that turns
# its colours into Helioviewer's (fitted on frames of the same minutes,
# 2026-12-25; mean error on frames left out: 2 to 7 of 255).
SDO = "https://sdo.gsfc.nasa.gov/assets/img/browse/"
KNOTS = [0, 8, 16, 32, 48, 64, 96, 128, 160, 192, 224, 255]
_VIS = [0, 107, 114, 129, 144, 160, 190, 218, 218, 218, 218, 218]
_MAG = [0, 9, 19, 42, 70, 95, 117, 128, 139, 160, 199, 255]
SDO_LIKE_HV = {
    9: ("0131", 2.4005, [[0, 2, 9, 31, 46, 60, 88, 88, 88, 88, 88, 88], [0, 9, 19, 34, 48, 63, 95, 128, 159, 191, 221, 221], [0, 10, 18, 34, 48, 63, 95, 128, 159, 190, 221, 221]]),
    10: ("0171", 2.4005, [[0, 0, 0, 4, 13, 24, 48, 75, 105, 138, 174, 232], [0, 0, 1, 8, 19, 32, 59, 91, 125, 164, 203, 203], [0, 3, 9, 9, 9, 14, 30, 55, 74, 74, 74, 74]]),
    13: ("0304", 2.4005, [[0, 4, 5, 9, 12, 20, 53, 92, 139, 183, 234, 255], [0, 3, 11, 31, 55, 81, 128, 184, 184, 184, 184, 184], [0, 3, 13, 36, 36, 36, 36, 36, 36, 36, 36, 36]]),
    18: ("HMII", 2.0170, [_VIS] * 3),
    19: ("HMIB", 2.0170, [_MAG] * 3),
}
_sdo_days = {}


def sdo_list(day):
    """The archive's file names for one UTC day (fetched once per run)."""
    k = day.strftime("%Y/%m/%d/")
    if k not in _sdo_days:
        try:
            page = get(SDO + k)[0].decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
            page = ""  # just after midnight: no folder yet
        _sdo_days[k] = re.findall(r'href="(\d{8}_\d{6}_1024_\w+\.jpg)"', page)
    return _sdo_days[k]


def sun_dist_au(t):
    g = math.radians(357.529 + 0.98560028 * (t.timestamp() / 86400 - 10957.5))
    return 1.00014 - 0.01671 * math.cos(g) - 0.00014 * math.cos(2 * g)


def sdo_to_hv(jpg, src, t, path):
    """One archive picture, framed, toned and saved like a Helioviewer frame."""
    import numpy as np
    from PIL import Image
    _, pp, curves = SDO_LIKE_HV[src]
    im = Image.open(io.BytesIO(jpg)).convert("RGB")
    a = np.asarray(im, dtype=np.float32).copy()
    if pp > 2.2:
        # AIA: the date burned in at the bottom left, faded out.
        y, x = np.mgrid[0:a.shape[0], 0:a.shape[1]]
        k = np.clip((y - 964) / 20, 0, 1) * np.clip((620 - x) / 40, 0, 1)
        a *= (1 - k)[..., None]
    im = Image.fromarray(a.astype(np.uint8))
    # The Sun's size in the picture follows its distance; in the frames it is
    # always its size from 1 AU.
    w = int(round(im.width * pp / SCALE * sun_dist_au(t)))
    im = im.resize((w, w), Image.LANCZOS)
    c = Image.new("RGB", (SIZE, SIZE))
    c.paste(im, ((SIZE - w) // 2, (SIZE - w) // 2))
    a = np.asarray(c, dtype=np.float32)
    out = np.dstack([np.interp(a[..., i], KNOTS, curves[i]) for i in range(3)])
    y, x = np.mgrid[0:SIZE, 0:SIZE]
    r = np.hypot(x - SIZE / 2 + 0.5, y - SIZE / 2 + 0.5) / (RSUN_1AU / SCALE)
    if src == 19:
        # The magnetogram's outermost pixels are blended with the black sky.
        k = np.clip((r - 0.985) / 0.005, 0, 1)[..., None]
        out = out * (1 - k) + 128 * k
    lim = 1.235 if pp > 2.2 else 1.002
    out *= np.clip((lim - r) / (0.03 if pp > 2.2 else 0.004) + 0.5, 0, 1)[..., None]
    buf = Image.fromarray(np.clip(out + 0.5, 0, 255).astype(np.uint8))
    tmp = path + ".tmp"
    buf.save(tmp, "JPEG", quality=85, optimize=True)
    os.replace(tmp, path)


def sdo_frames(src, F, grid, index):
    """Fills the 6-hour loop from the SDO archive; returns how many were added."""
    prod = SDO_LIKE_HV[src][0]
    names = []
    for day in sorted({g.date() for g in grid}):
        names += [n for n in sdo_list(day) if n.endswith(f"_1024_{prod}.jpg")]
    pics = [(dt.datetime.strptime(n[:15], "%Y%m%d_%H%M%S").replace(tzinfo=dt.timezone.utc), n) for n in names]
    if not pics or grid[0] - max(pics)[0] > dt.timedelta(hours=HV_LATE_H):
        raise RuntimeError(f"SDO archive has no recent {prod}")
    key, n = str(src), 0
    held = {f["id"] for f in F["frames"]}
    for g in grid:
        t, name = min(pics, key=lambda p: abs((p[0] - g).total_seconds()))
        near = any(abs((parse_t(f["t"]) - t).total_seconds()) < STEP_MIN * 30 for f in F["frames"])
        if "sdo:" + name in held or near or abs((t - g).total_seconds()) > STEP_MIN * 60:
            continue
        out = t.strftime("%Y%m%dT%H%M%S") + ".jpg"
        sdo_to_hv(get(SDO + t.strftime("%Y/%m/%d/") + name)[0], src, t, os.path.join(FRAMES_DIR, key, out))
        F["frames"].append({"t": iso(t), "file": f"data/sun/frames/{key}/{out}", "id": "sdo:" + name})
        F["frames"].sort(key=lambda f: f["t"])
        held.add("sdo:" + name)
        n += 1
        index["generated"] = iso(utcnow())
        write_json(os.path.join(OUT, "frames.json"), index)
        time.sleep(0.3)
    return n


def frames_part(index, sources, now):
    """Brings each filter's 6-hour loop up to date. Writes frames.json after each frame."""
    path = os.path.join(OUT, "frames.json")
    filters = index.setdefault("filters", {})
    grid = grid_times(now)
    oldest = grid[-1] - dt.timedelta(minutes=STEP_MIN / 2)
    failed = []
    for src in sources:
        key = str(src)
        F = filters.setdefault(key, {"frames": []})
        d = os.path.join(FRAMES_DIR, key)
        os.makedirs(d, exist_ok=True)
        have = {f["id"] for f in F["frames"]}
        newest_t = max((parse_t(f["t"]) for f in F["frames"]), default=None)
        ok = 0
        try:
            # Helioviewer behind or not answering: the loop from SDO itself.
            try:
                late = grid[0] - closest(src, grid[0])[1] > dt.timedelta(hours=HV_LATE_H)
            except Exception as e:
                log.warning("frames %s: Helioviewer: %s", key, e)
                late = True
            if late:
                ok = sdo_frames(src, F, grid, index)
                if ok:
                    log.info("frames %s: Helioviewer is behind, SDO archive used", key)
            # Newest first; once inside what is held, stop (only new frames).
            for g in [] if late else grid:
                if newest_t and g <= newest_t + dt.timedelta(minutes=STEP_MIN / 2) and len(F["frames"]) >= 2:
                    # Backfill only if the loop is short of its 6 hours.
                    oldest_held = min(parse_t(f["t"]) for f in F["frames"])
                    if g >= oldest_held - dt.timedelta(minutes=STEP_MIN / 2):
                        continue
                iid, it, dsun = closest(src, g)
                if iid in have or abs((it - g).total_seconds()) > STEP_MIN * 60:
                    continue  # same image as a neighbour, or none near this slot
                name = it.strftime("%Y%m%dT%H%M%S") + ".jpg"
                to_jpg(screenshot(src, it), os.path.join(d, name))
                F["frames"].append({"t": iso(it), "file": f"data/sun/frames/{key}/{name}", "id": iid})
                F["frames"].sort(key=lambda f: f["t"])
                have.add(iid)
                if dsun:
                    index["dsun"] = dsun
                ok += 1
                index["generated"] = iso(utcnow())
                write_json(path, index)
                time.sleep(0.5)
            F.pop("fallback", None)
        except Exception as e:
            log.warning("frames %s: %s", key, e)
            failed.append(src)
        # Drop frames older than 6 hours (and their files).
        keep = []
        for f in F["frames"]:
            if parse_t(f["t"]) < oldest:
                try:
                    os.remove(os.path.join(PROJECT, f["file"].replace("/", os.sep)))
                except OSError:
                    pass
            else:
                keep.append(f)
        F["frames"] = keep
        if ok:
            log.info("frames %s: +%d, %d held", key, ok, len(keep))
    # Fallback stills for filters with nothing at all.
    for src in failed:
        F = filters[str(src)]
        if F["frames"]:
            continue
        try:
            fallback_still(src, F)
        except Exception as e:
            log.warning("fallback %s: %s", src, e)
    index["generated"] = iso(utcnow())
    write_json(path, index)
    return not failed


def fallback_still(src, F):
    """SDO quick-look still (text burned in: used only when Helioviewer fails)."""
    from PIL import Image
    prod = FILTERS[src]
    b, ctype = get(f"https://sdo.gsfc.nasa.gov/assets/img/latest/latest_1024_{prod}.jpg")
    im = Image.open(io.BytesIO(b)).convert("RGB")
    # Full-disc AIA/HMI quick-looks: the disc is centred; its radius is measured
    # from the brightness profile along the middle row (25 % of the max).
    import numpy as np
    a = np.asarray(im.convert("L"), dtype=float)
    row = a[a.shape[0] // 2]
    th = row.max() * 0.25
    idx = np.nonzero(row > th)[0]
    r = (idx[-1] - idx[0]) / 2 if len(idx) else a.shape[1] * 0.4
    # Crop to 1.55 solar radii round the centre and scale to 1024, so the disc
    # radius matches the Helioviewer frames (959.63"/2.9 px).
    want = RSUN_1AU / SCALE
    half = int(round(r * SIZE / 2 / want))
    cx = cy = a.shape[0] // 2
    im = im.crop((cx - half, cy - half, cx + half, cy + half)).resize((SIZE, SIZE), Image.LANCZOS)
    d = os.path.join(FRAMES_DIR, str(src))
    os.makedirs(d, exist_ok=True)
    name = "sdo-latest.jpg"
    im.save(os.path.join(d, name), "JPEG", quality=85)
    F["fallback"] = {"file": f"data/sun/frames/{src}/{name}", "t": iso(utcnow()), "source": f"SDO latest_1024_{prod}.jpg"}
    log.info("fallback %s: SDO still, disc r=%.1f px", src, r)


def crln_part(index):
    F = [f for f in index.get("filters", {}).get("10", {}).get("frames") or [] if not f["id"].startswith("sdo:")]
    if not F:
        return
    newest = F[-1]
    if index.get("crln", {}).get("id") == newest["id"]:
        return
    b, _ = get(f"{HV}getJP2Header/?id={newest['id']}")
    x = b.decode("utf-8", "replace")
    m = re.search(r"<CRLN_OBS>\s*([-\d.eE+]+)", x)
    t = re.search(r"<DATE-OBS>\s*([^<]+)", x)
    if m:
        index["crln"] = {"id": newest["id"], "t": t.group(1).strip() if t else newest["t"], "value": float(m.group(1))}
        write_json(os.path.join(OUT, "frames.json"), index)


# ---------------------------------------------------------------- HEK
def goes_state():
    """(flare under way or ended < 60 min ago, its begin time) from SWPC."""
    try:
        latest = get_json(SWPC_LATEST, 30)
    except Exception:
        return False, None
    cur = latest[-1] if latest else None
    if not cur or not cur.get("begin_time"):
        return False, None
    begin = parse_t(cur["begin_time"])
    end = cur.get("end_time")
    on = not end or (utcnow() - parse_t(end)).total_seconds() < 3600
    return on, begin


def hek_window(t):
    """The Helioviewer events call returns the ~12 hours ending at startTime."""
    j = get_json(f"{HV}events/?startTime={iso(t)}&sources=HEK&format=flat", 120)
    out = []
    for e in j if isinstance(j, list) else []:
        s = e.get("source") or {}
        if e.get("concept") != "Flare":
            continue
        frm = s.get("frm_name")
        if frm not in ("SSW Latest Events", "Flare Detective - Trigger Module"):
            continue  # SWPC entries carry no location (0, 0)
        x, y = s.get("hgs_x"), s.get("hgs_y")
        if x is None or y is None:
            continue
        out.append({"frm": frm, "x": float(x), "y": float(y), "cls": s.get("fl_goescls") or "",
                    "start": s.get("event_starttime"), "peak": s.get("event_peaktime") or "",
                    "end": s.get("event_endtime") or ""})
    return out


def goes_flares():
    """GOES flares of the last 24 h (>= C1), from SWPC's 7-day list plus the latest one."""
    out = []
    for url in (SWPC_LATEST, "https://services.swpc.noaa.gov/json/goes/primary/xray-flares-7-day.json"):
        try:
            for f in get_json(url, 60):
                if f.get("begin_time"):
                    out.append(f)
        except Exception as e:
            log.warning("goes list: %s", e)
    cut = utcnow() - dt.timedelta(hours=24)
    seen, keep = set(), []
    for f in out:
        b = parse_t(f["begin_time"])
        cls = (f.get("max_class") or f.get("current_class") or f.get("begin_class") or "")
        if b < cut or b in seen or not cls or cls[0] not in "CMX":
            continue
        seen.add(b)
        keep.append(f)
    return keep


def hek_part(state, extra_at=None):
    """The events call is a snapshot (events active at startTime), so ask at
    each GOES flare's peak (or now, while it is rising) until HEK places it."""
    path = os.path.join(OUT, "hek.json")
    doc = read_json(path, {"flares": []})
    q = state.setdefault("hek_q", {})
    now = utcnow()
    times = {iso(now.replace(second=0, microsecond=0))}
    for f in goes_flares():
        b = parse_t(f["begin_time"])
        key = iso(b)
        if any(abs((parse_t(h["start"]) - b).total_seconds()) < 15 * 60 or
               (h.get("peak") and f.get("max_time") and abs((parse_t(h["peak"]) - parse_t(f["max_time"])).total_seconds()) < 600)
               for h in doc["flares"] if h.get("start")):
            q.pop(key, None)
            continue
        end = parse_t(f["end_time"]) if f.get("end_time") else None
        fast = end is None or (now - end).total_seconds() < 3600
        s = q.setdefault(key, {"n": 0, "next": 0})
        if (now - b).total_seconds() > 86400 or time.time() < s["next"]:
            continue
        times.add(iso(parse_t(f["max_time"])) if f.get("max_time") and end else iso(now.replace(second=0, microsecond=0)))
        s["n"] += 1
        s["next"] = time.time() + (HEK_FAST if fast else HEK_SLOW) - 30
    for k in [k for k in q if (now - parse_t(k)).total_seconds() > 86400]:
        q.pop(k)
    if extra_at:
        times.add(iso(parse_t(extra_at)))
    got = []
    for t in sorted(times):
        got += hek_window(parse_t(t))
        time.sleep(0.5)
    old = {(f["frm"], f["start"]): f for f in doc["flares"]}
    for f in got:
        old[(f["frm"], f["start"])] = f
    cut = utcnow() - dt.timedelta(days=8)
    flares = [f for f in old.values() if f["start"] and parse_t(f["start"]) >= cut]
    flares.sort(key=lambda f: f["start"])
    write_json(path, {"generated": iso(utcnow()), "source": "HEK via Helioviewer.org", "flares": flares})
    log.info("hek: %d flares held (%d in this window)", len(flares), len(got))
    return flares


# ---------------------------------------------------------------- GONG
def gong_part():
    meta_path = os.path.join(OUT, "gong.json")
    meta = read_json(meta_path, {})
    now = utcnow()
    newest = None
    for back in (0, 1):
        day = now - dt.timedelta(days=back)
        folder = f"https://gong2.nso.edu/oQR/zqs/{day:%Y%m}/mrzqs{day:%y%m%d}/"
        try:
            html, _ = get(folder, 60)
        except urllib.error.HTTPError:
            continue
        names = sorted(set(re.findall(r'href="(mrzqs\d{6}t\d{4}c\d+_\d+\.fits\.gz)"', html.decode("latin-1"))))
        if names:
            newest = folder + names[-1]
            break
    if not newest:
        raise RuntimeError("gong: no hourly map listed today or yesterday")
    if meta.get("url") == newest:
        return
    gz, _ = get(newest, 120)
    raw = gzip.decompress(gz)
    tmp = os.path.join(OUT, "gong.fits.tmp")
    with open(tmp, "wb") as f:
        f.write(raw)
    os.replace(tmp, os.path.join(OUT, "gong.fits"))
    m = re.search(r"mrzqs(\d{6})t(\d{4})c(\d+)_(\d+)", newest)
    t = dt.datetime.strptime(m.group(1) + m.group(2), "%y%m%d%H%M").replace(tzinfo=dt.timezone.utc)
    write_json(meta_path, {"url": newest, "time": iso(t), "rotation": int(m.group(3)), "generated": iso(now),
                           "file": "data/sun/gong.fits"})
    log.info("gong: %s", newest.rsplit("/", 1)[1])


# ---------------------------------------------------------------- main
def due(state, part, every, force):
    s = state.setdefault(part, {})
    return force or time.time() >= s.get("next", 0)


def done(state, part, every, ok):
    s = state.setdefault(part, {})
    if ok:
        s["fails"] = 0
        s["next"] = time.time() + every
    else:
        s["fails"] = s.get("fails", 0) + 1
        s["next"] = time.time() + min(7200, 300 * 2 ** (s["fails"] - 1))
    s["last"] = iso(utcnow())


def main():
    setup_log()
    args = sys.argv[1:]
    force = "--force" in args
    only = None
    hek_at = None
    for a in args:
        if a.startswith("--only="):
            only = {x.strip() for x in a.split("=", 1)[1].split(",") if x.strip()}
        if a.startswith("--hek-at="):
            hek_at = a.split("=", 1)[1]
    if not force and not WEB and not we_running():
        return 0
    os.makedirs(FRAMES_DIR, exist_ok=True)
    state = read_json(STATE_FILE, {})
    cfg = read_json(os.path.join(HERE, "config.json"), {})
    sources = [int(s) for s in cfg.get("sun_filters", list(FILTERS))]
    want = lambda p: only is None or p in only
    rc = 0
    # Frames (and the CRLN_OBS check of the newest AIA 171 frame).
    if want("frames") and due(state, "frames", FRAMES_EVERY, force):
        index = read_json(os.path.join(OUT, "frames.json"), {})
        index.update({"scale": SCALE, "size": SIZE, "rArcsec": RSUN_1AU, "stepMin": STEP_MIN, "spanH": SPAN_H})
        try:
            ok = frames_part(index, sources, utcnow())
            try:
                crln_part(index)
            except Exception as e:
                log.warning("crln: %s", e)
        except Exception:
            log.exception("frames failed")
            ok = False
        done(state, "frames", FRAMES_EVERY, ok)
        rc |= 0 if ok else 1
        write_json(STATE_FILE, state)
    # HEK flare locations: fast while a GOES flare has no location yet.
    if want("hek"):
        on, begin = goes_state()
        located = False
        if on and begin:
            for f in read_json(os.path.join(OUT, "hek.json"), {"flares": []})["flares"]:
                if f["start"] and abs((parse_t(f["start"]) - begin).total_seconds()) < 15 * 60:
                    located = True
        every = HEK_FAST if on and not located else HEK_SLOW
        s = state.setdefault("hek", {})
        if on and not located and s.get("next", 0) > time.time() + HEK_FAST:
            s["next"] = 0  # a flare just began: check now
        if due(state, "hek", every, force or hek_at):
            try:
                hek_part(state, hek_at)
                done(state, "hek", every, True)
            except Exception as e:
                log.warning("hek: %s", e)
                done(state, "hek", every, False)
                rc |= 1
            write_json(STATE_FILE, state)
    if want("gong") and due(state, "gong", GONG_EVERY, force):
        try:
            gong_part()
            done(state, "gong", GONG_EVERY, True)
        except Exception as e:
            log.warning("gong: %s", e)
            done(state, "gong", GONG_EVERY, False)
            rc |= 1
        write_json(STATE_FILE, state)
    return rc


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception:
        log.exception("fetch_sun failed")
        sys.exit(1)
