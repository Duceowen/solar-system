"""Earth data the wallpaper cannot fetch itself (no CORS on these servers).

Called from fetch_saturn.py (the hourly EarthWallpaperSaturnEphem task). Does
nothing while Wallpaper Engine is not running. Writes into the wallpaper's
data/earth/ folder:

  snowice.png      4096 x 2048 equirectangular (column 0 = 180 W, row 0 = 90 N)
                   R: snow on land (IMS value 4), soft edges
                   G: sea / lake ice: IMS value 3 in the north, Sea Ice Index
                      concentration in the south (0..100 % -> 0..255)
                   B: 255 where a map has data (IMS inside its grid, SII ocean)
  earth-live.json  dates and sources of the above, plus this week's volcanoes
                   (see volcano_part) and their FIRMS hot spots.

Sources
  IMS Daily Northern Hemisphere Snow and Ice Analysis, 4 km (NSIDC G02156):
    https://noaadata.apps.nsidc.org/NOAA/G02156/  checked every 6 h.
  Sea Ice Index v4, south daily concentration GeoTIFF (NSIDC G02135): daily.

python fetch_earthdata.py [--force] [--force=ims,seaice,volcano]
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
import urllib.request

PROJECT = os.environ.get("RTE_PROJECT", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "docs"))
OUT = os.path.join(PROJECT, "data", "earth")
META = os.path.join(OUT, "earth-live.json")
# Kept with the data, so the website job's cache carries it between runs.
STATE = os.path.join(OUT, "fetch-state.json")
UA = {"User-Agent": "realtime-earth-wallpaper/1.0 (educational)"}
IMS_DIR = "https://noaadata.apps.nsidc.org/NOAA/G02156/"
SII_DIR = "https://noaadata.apps.nsidc.org/NOAA/G02135/south/daily/geotiff/"
W, H = 4096, 2048
SS = 2  # supersampling per axis, for soft edges

log = logging.getLogger("saturn")


def get(url, timeout=120):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def listing(url):
    html = get(url, 60).decode("latin1")
    return re.findall(r'href="([^"?/][^"]*)"', html)


def read_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write_json(path, doc):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, separators=(",", ":"), ensure_ascii=False)
    os.replace(tmp, path)


def we_running():
    try:
        out = subprocess.run(["tasklist", "/FO", "CSV", "/NH"], capture_output=True, text=True, timeout=20,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout.lower()
    except Exception:
        return True
    return "wallpaper32.exe" in out or "wallpaper64.exe" in out


def now_utc():
    return dt.datetime.now(dt.timezone.utc)


def iso(t):
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


# ------------------------------------------------------------ projections
def polar_stereo(lat, lon, a, b, lat_ts, lon0, south):
    """Snyder's ellipsoidal polar stereographic (variant B). Degrees in, metres out."""
    import numpy as np
    e = math.sqrt(1 - (b * b) / (a * a))
    if south:
        lat, lon, lat_ts, lon0 = -lat, -lon, -lat_ts, -lon0
    phi = np.radians(lat)
    lam = np.radians(lon - lon0)
    pc = math.radians(lat_ts)

    def tfun(p):
        s = np.sin(p)
        return np.tan(np.pi / 4 - p / 2) / ((1 - e * s) / (1 + e * s)) ** (e / 2)

    tc = float(tfun(np.array(pc)))
    mc = math.cos(pc) / math.sqrt(1 - e * e * math.sin(pc) ** 2)
    rho = a * mc * tfun(phi) / tc
    x = rho * np.sin(lam)
    y = -rho * np.cos(lam)
    if south:
        x, y = -x, -y
    return x, y


def grid_latlon(row0, row1):
    """Supersampled pixel-centre lat/lon for output rows row0..row1."""
    import numpy as np
    ys = (np.arange(row0 * SS, row1 * SS) + 0.5) / (H * SS)
    xs = (np.arange(W * SS) + 0.5) / (W * SS)
    lat = 90 - ys * 180
    lon = -180 + xs * 360
    return np.meshgrid(lat, lon, indexing="ij")


def box_down(a):
    import numpy as np
    h, w = a.shape
    return a.reshape(h // SS, SS, w // SS, SS).mean(axis=(1, 3))


# --------------------------------------------------------------------- IMS
def newest_ims():
    """(date, url, kind) of the newest 4 km day: GeoTIFF if that day has one."""
    year = now_utc().year
    best = None
    for y in (year, year - 1):
        try:
            gis = [n for n in listing(f"{IMS_DIR}GIS/4km/{y}/") if n.endswith("_4km_GIS_v1.3.tif.gz")]
        except Exception:
            gis = []
        try:
            asc = [n for n in listing(f"{IMS_DIR}4km/{y}/") if n.endswith("_4km_v1.3.asc.gz")]
        except Exception:
            asc = []
        for n in gis:
            d = int(n[3:10])
            # The GeoTIFF of day D is the same analysis as the ASCII file of day D+1 (00 UTC).
            cand = (d, f"{IMS_DIR}GIS/4km/{y}/{n}", "tif")
            if best is None or cand[0] > best[0] or (cand[0] == best[0] and best[2] != "tif"):
                best = cand
        for n in asc:
            d = int(n[3:10])
            day = dt.datetime.strptime(str(d), "%Y%j") - dt.timedelta(days=1)
            dd = int(day.strftime("%Y%j"))
            cand = (dd, f"{IMS_DIR}4km/{y}/{n}", "asc")
            if best is None or cand[0] > best[0]:
                best = cand
        if best:
            break
    if not best:
        raise RuntimeError("no IMS 4 km files listed")
    day = dt.datetime.strptime(str(best[0]), "%Y%j").date()
    return day, best[1], best[2]


def read_ims(url, kind):
    """6144 x 6144 uint8, row 0 = top (y = +12288 km)."""
    import numpy as np
    raw = gzip.decompress(get(url, 300))
    if kind == "tif":
        from PIL import Image
        Image.MAX_IMAGE_PIXELS = None
        im = Image.open(io.BytesIO(raw))
        a = np.array(im, dtype=np.uint8)
        tie = im.tag_v2.get(33922)
        scale = im.tag_v2.get(33550)
        if tuple(tie)[3:5] != (-12288000.0, 12288000.0) or tuple(scale)[:2] != (4000.0, 4000.0):
            raise RuntimeError(f"unexpected IMS grid {tie} {scale}")
    else:
        text = raw.decode("latin1").splitlines()
        rows = [l.strip() for l in text if len(l.strip()) == 6144 and set(l.strip()) <= set("01234")]
        if len(rows) != 6144:
            raise RuntimeError(f"IMS ASCII: {len(rows)} data rows")
        # "(1,1) starts at lower left corner": the first row is the bottom.
        a = np.array([np.frombuffer(r.encode(), dtype=np.uint8) - 48 for r in rows[::-1]], dtype=np.uint8)
    if a.shape != (6144, 6144):
        raise RuntimeError(f"IMS shape {a.shape}")
    return a


def ims_layers(a):
    """Snow, ice and coverage at the output grid, north of 10 S."""
    import numpy as np
    snow = np.zeros((H, W), np.float32)
    ice = np.zeros((H, W), np.float32)
    cov = np.zeros((H, W), np.float32)
    row1 = int((90 + 10) / 180 * H)
    step = 128
    for r0 in range(0, row1, step):
        r1 = min(row1, r0 + step)
        lat, lon = grid_latlon(r0, r1)
        x, y = polar_stereo(lat, lon, 6378137.0, 6356257.0, 60.0, -80.0, False)
        col = np.floor((x + 12288000.0) / 4000.0).astype(np.int64)
        row = np.floor((12288000.0 - y) / 4000.0).astype(np.int64)
        ok = (col >= 0) & (col < 6144) & (row >= 0) & (row < 6144)
        v = np.zeros(lat.shape, np.uint8)
        v[ok] = a[row[ok], col[ok]]
        snow[r0:r1] = box_down((v == 4).astype(np.float32))
        ice[r0:r1] = box_down((v == 3).astype(np.float32))
        cov[r0:r1] = box_down((v != 0).astype(np.float32))
    return snow, ice, cov


# ----------------------------------------------------------- Sea Ice Index
def newest_seaice():
    now = now_utc()
    for back in range(0, 3):
        m = (now.month - 1 - back) % 12 + 1
        y = now.year + ((now.month - 1 - back) // 12)
        folder = f"{SII_DIR}{y}/{m:02d}_{dt.date(y, m, 1).strftime('%b')}/"
        try:
            names = sorted(n for n in listing(folder) if re.match(r"S_\d{8}_concentration_v4\.0\.tif$", n))
        except Exception:
            names = []
        if names:
            n = names[-1]
            return dt.datetime.strptime(n[2:10], "%Y%m%d").date(), folder + n
    raise RuntimeError("no Sea Ice Index south concentration files listed")


def seaice_layer(url):
    import numpy as np
    from PIL import Image
    im = Image.open(io.BytesIO(get(url, 120)))
    c = np.array(im, dtype=np.float32)
    tie = tuple(im.tag_v2.get(33922))
    sc = tuple(im.tag_v2.get(33550))
    if tie[3:5] != (-3950000.0, 4350000.0) or sc[:2] != (25000.0, 25000.0) or c.shape != (332, 316):
        raise RuntimeError(f"unexpected Sea Ice Index grid {tie} {sc} {c.shape}")
    valid = c <= 1000  # 2510 pole hole, 2530 coast, 2540 land, 2550 missing
    conc = np.where(valid, c / 1000.0, 0.0)
    ice = np.zeros((H, W), np.float32)
    cov = np.zeros((H, W), np.float32)
    row0 = int((90 + 39) / 180 * H)
    step = 128
    ny, nx = conc.shape
    for r0 in range(row0, H, step):
        r1 = min(H, r0 + step)
        lat, lon = grid_latlon(r0, r1)
        # EPSG:3412: Hughes 1980 ellipsoid, true scale at 70 S, lon0 0.
        x, y = polar_stereo(lat, lon, 6378273.0, 6356889.449, -70.0, 0.0, True)
        fx = (x + 3950000.0) / 25000.0 - 0.5
        fy = (4350000.0 - y) / 25000.0 - 0.5
        x0 = np.floor(fx).astype(np.int64)
        y0 = np.floor(fy).astype(np.int64)
        tx = fx - x0
        ty = fy - y0
        ok = (x0 >= 0) & (x0 < nx - 1) & (y0 >= 0) & (y0 < ny - 1)
        v = np.zeros(lat.shape, np.float32)
        m = np.zeros(lat.shape, np.float32)
        xa, ya, txa, tya = x0[ok], y0[ok], tx[ok], ty[ok]
        # Bilinear: soft edges at 25 km.
        v[ok] = (conc[ya, xa] * (1 - txa) * (1 - tya) + conc[ya, xa + 1] * txa * (1 - tya)
                 + conc[ya + 1, xa] * (1 - txa) * tya + conc[ya + 1, xa + 1] * txa * tya)
        m[ok] = valid[ya, xa]
        ice[r0:r1] = box_down(v)
        cov[r0:r1] = box_down(m)
    return ice, cov


# ------------------------------------------------------------------ parts
def due(state, part, hours, forced):
    if part in forced:
        return True
    last = state.get(part, {}).get("checked")
    if not last:
        return True
    t = dt.datetime.strptime(last, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
    return (now_utc() - t).total_seconds() > hours * 3600 - 300


def snowice_part(state, meta, forced):
    import numpy as np
    from PIL import Image
    want_ims = due(state, "ims", 6, forced)
    want_sii = due(state, "seaice", 24, forced)
    if not (want_ims or want_sii):
        return False
    changed = False
    ims_day = sii_day = None
    if want_ims:
        ims_day, ims_url, kind = newest_ims()
        state["ims"] = dict(state.get("ims", {}), checked=iso(now_utc()))
        if state["ims"].get("url") != ims_url or "ims" in forced or not os.path.exists(os.path.join(OUT, "snowice.png")):
            state["ims"].update(url=ims_url, date=ims_day.isoformat(), kind=kind)
            changed = True
    if want_sii:
        sii_day, sii_url = newest_seaice()
        state["seaice"] = dict(state.get("seaice", {}), checked=iso(now_utc()))
        if state["seaice"].get("url") != sii_url or "seaice" in forced:
            state["seaice"].update(url=sii_url, date=sii_day.isoformat())
            changed = True
    if not changed:
        return False
    # Rebuild from both newest files (each is small).
    a = read_ims(state["ims"]["url"], state["ims"]["kind"])
    snow, ice_n, cov_n = ims_layers(a)
    ice_s, cov_s = seaice_layer(state["seaice"]["url"])
    ice = np.maximum(ice_n, ice_s)
    cov = np.maximum(cov_n, cov_s)
    rgb = np.stack([snow, ice, cov], axis=2)
    img = np.clip(rgb * 255 + 0.5, 0, 255).astype(np.uint8)
    os.makedirs(OUT, exist_ok=True)
    tmp = os.path.join(OUT, "snowice.tmp.png")
    Image.fromarray(img).save(tmp, optimize=True)
    os.replace(tmp, os.path.join(OUT, "snowice.png"))
    meta["snowice"] = {
        "file": "snowice.png",
        "generated_at": iso(now_utc()),
        "ims_date": state["ims"]["date"],
        "ims_file": state["ims"]["url"].rsplit("/", 1)[-1],
        "seaice_date": state["seaice"]["date"],
        "seaice_file": state["seaice"]["url"].rsplit("/", 1)[-1],
    }
    log.info("snow/ice map: IMS %s, Sea Ice Index %s", state["ims"]["date"], state["seaice"]["date"])
    return True


def run(argv=(), log_=None):
    global log
    if log_ is not None:
        log = log_
    forced = set()
    for a in argv:
        if a == "--force":
            forced = {"ims", "seaice", "volcano"}
        elif a.startswith("--force="):
            forced |= {s.strip().lower() for s in a.split("=", 1)[1].split(",") if s.strip()}
    if not forced and not we_running():
        return 0
    state = read_json(STATE, {})
    meta = read_json(META, {})
    rc = 0
    dirty = False
    for name, fn in (("snow/ice", snowice_part), ("volcano", volcano_part)):
        try:
            dirty |= bool(fn(state, meta, forced))
        except Exception:
            log.exception("earth %s failed", name)
            rc = 1
    write_json(STATE, state)
    if dirty:
        meta["generated_at"] = iso(now_utc())
        write_json(META, meta)
    return rc


CAP_URL = "https://volcano.si.edu/news/WeeklyVolcanoCAP.xml"
FIRMS = [
    # VIIRS first (MODIS Terra was set to stop observing on 2026-12-01).
    ("VIIRS NOAA-20", "https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-20-viirs-c2/csv/J1_VIIRS_C2_Global_24h.csv"),
    ("VIIRS NOAA-21", "https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-21-viirs-c2/csv/J2_VIIRS_C2_Global_24h.csv"),
]
FIRMS_MODIS = ("MODIS", "https://firms.modaps.eosdis.nasa.gov/data/active_fire/modis-c6.1/csv/MODIS_C6_1_Global_24h.csv")
HOT_KM = 5.0


def parse_cap(xml_bytes):
    import xml.etree.ElementTree as ET
    ns = {"c": "urn:oasis:names:tc:emergency:cap:1.1"}
    root = ET.fromstring(xml_bytes)
    sent = (root.findtext("c:sent", "", ns) or "").strip()
    out = []
    period = ""
    for info in root.findall("c:info", ns):
        codes = {e.findtext("c:valueName", "", ns): e.findtext("c:value", "", ns) for e in info.findall("c:eventCode", ns)}
        name = codes.get("Volcano Name", "").strip()
        circle = info.findtext("c:area/c:circle", "", ns).strip()
        m = re.match(r"\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)", circle)
        if not name or not m:
            continue
        head = info.findtext("c:headline", "", ns).strip()
        hm = re.match(r"Volcanic activity report for (.+?) \((.+?)\), (.+)$", head)
        if hm:
            period = hm.group(3)
        desc = re.sub(r"\s+", " ", info.findtext("c:description", "", ns)).strip()
        # The feed is ISO-8859-1 and carries "?" where an apostrophe was.
        desc = re.sub(r"(\w)\?(s|t|ll|re)\b", r"\1'\2", desc)
        # A short excerpt for the panel: the first two sentences.
        parts = re.split(r"(?<=[.!])\s+(?=[A-Z])", desc)
        short = " ".join(parts[:2])
        if len(short) > 420:
            short = short[:417].rsplit(" ", 1)[0] + "..."
        out.append({
            "name": name,
            "country": hm.group(2) if hm else info.findtext("c:area/c:areaDesc", "", ns).strip(),
            "lat": float(m.group(1)), "lon": float(m.group(2)),
            "new": codes.get("New Activity", "").lower() == "yes",
            "text": short,
            "source": info.findtext("c:contact", "", ns).replace("Source:", "").strip(),
        })
    return sent, period, out


def read_firms(url):
    import csv
    text = get(url, 180).decode("utf-8", "replace")
    rows = list(csv.DictReader(io.StringIO(text)))
    pts = []
    for r in rows:
        try:
            t = dt.datetime.strptime(r["acq_date"] + r["acq_time"].zfill(4), "%Y-%m-%d%H%M").replace(tzinfo=dt.timezone.utc)
            pts.append((float(r["latitude"]), float(r["longitude"]), float(r.get("frp") or 0), t))
        except (KeyError, ValueError):
            continue
    return pts, len(text)


def km_between(la1, lo1, la2, lo2):
    p1, p2 = math.radians(la1), math.radians(la2)
    dp, dl = p2 - p1, math.radians(lo2 - lo1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371.0 * math.asin(min(1.0, math.sqrt(a)))


def volcano_part(state, meta, forced):
    if not due(state, "volcano", 24, forced):
        return False
    state["volcano"] = dict(state.get("volcano", {}), checked=iso(now_utc()))
    sent, period, vols = parse_cap(get(CAP_URL, 90))
    if not vols:
        raise RuntimeError("CAP feed had no volcanoes")
    # FIRMS hot spots of the last 24 h, VIIRS if it answers, else MODIS.
    used, pts, nbytes = [], [], 0
    for name, url in FIRMS:
        try:
            p, n = read_firms(url)
            pts += p
            nbytes += n
            used.append(name)
        except Exception as e:
            log.warning("FIRMS %s: %s", name, e)
    if not used:
        p, n = read_firms(FIRMS_MODIS[1])
        pts, nbytes, used = p, n, [FIRMS_MODIS[0]]
    cut = now_utc() - dt.timedelta(hours=24)
    for v in vols:
        hits = [q for q in pts if q[3] >= cut and abs(q[0] - v["lat"]) < 0.1 and km_between(v["lat"], v["lon"], q[0], q[1]) <= HOT_KM]
        if hits:
            v["hot"] = {
                "count": len(hits),
                "frp_mw": round(sum(q[2] for q in hits), 1),
                "last": iso(max(q[3] for q in hits)),
                "points": [[round(q[0], 4), round(q[1], 4), q[2], iso(q[3])] for q in hits[:20]],
            }
    meta["volcanoes"] = {
        "generated_at": iso(now_utc()),
        "report_sent": sent,
        "period": period,
        "source": "Smithsonian GVP / USGS Weekly Volcanic Activity Report (CAP)",
        "firms": {"sources": used, "points": len(pts), "bytes": nbytes, "radius_km": HOT_KM},
        "list": vols,
    }
    hot = [v["name"] for v in vols if v.get("hot")]
    log.info("volcanoes: %d in the report of %s; hot in FIRMS (%s): %s", len(vols), period, "+".join(used), ", ".join(hot) or "none")
    return True


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    sys.exit(run(sys.argv[1:]))
