"""Caches JPL Horizons vectors for the moons of Saturn, Uranus and Neptune.

Horizons sends no CORS header, so the wallpaper cannot ask it directly. This
script (run by the "EarthWallpaperSaturnEphem" scheduled task at logon and
every hour; it also runs fetch_spacecraft.py for the spacecraft) asks Horizons, for each system, for each moon in its moon file
("moons"): planet-centred, ICRF, km and km/s, hourly from 2 h ago to 48 h
ahead, and writes the system's cache file:

  saturn   @699  data/saturn_moons.json   -> data/saturn-ephem.json
  uranus   @799  data/uranus_moons.json   -> data/uranus-ephem.json
  neptune  @899  data/neptune_moons.json  -> data/neptune-ephem.json

  {"generated": ISO-8601 UTC, "source": "...", "stepMs": 3600000,
   "moons": {"606": {"t0": UTC epoch ms of row 0, "rows": [[x,y,z,vx,vy,vz], ...]}}}

Times are requested in UT (TIME_TYPE='UT'), so row k is at t0 + k*stepMs UTC.
Each system has its own freshness check: a cache file younger than 20 hours is
left alone. --force refetches every system; --force=uranus,neptune refetches
only the systems named (the others still follow the 20 h rule).
Standard library only.
"""
import datetime as dt
import json
import logging
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.environ.get("RTE_PROJECT", r"C:\Program Files (x86)\Steam\steamapps\common\wallpaper_engine\projects\myprojects\realtime-earth")
MOONS_FILE = os.path.join(PROJECT, "data", "saturn_moons.json")
OUT_FILE = os.path.join(PROJECT, "data", "saturn-ephem.json")
# name: (Horizons centre, moon list, cache file, planet name for the source line)
SYSTEMS = {
    "saturn": ("@699", MOONS_FILE, OUT_FILE, "Saturn"),
    "uranus": ("@799", os.path.join(PROJECT, "data", "uranus_moons.json"),
               os.path.join(PROJECT, "data", "uranus-ephem.json"), "Uranus"),
    "neptune": ("@899", os.path.join(PROJECT, "data", "neptune_moons.json"),
                os.path.join(PROJECT, "data", "neptune-ephem.json"), "Neptune"),
}
LOG_FILE = os.path.join(HERE, "logs", "saturn.log")
API = "https://ssd.jpl.nasa.gov/api/horizons.api"
STEP_MS = 3600 * 1000
MAX_AGE_H = 20
RETRIES = 5

log = logging.getLogger("saturn")


def setup_log():
    os.makedirs(os.path.dirname(LOG_FILE), exist_ok=True)
    h = logging.FileHandler(LOG_FILE, encoding="utf-8")
    h.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    log.addHandler(h)
    log.setLevel(logging.INFO)
    if sys.stderr is not None and sys.executable.lower().endswith("python.exe"):
        log.addHandler(logging.StreamHandler(sys.stderr))


def horizons_vectors(mid, start, stop, center="@699", step="1 h", step_ms=STEP_MS, table="2", ncols=6):
    """Evenly spaced Horizons vector rows (UT). table "1": x,y,z; "2": x,y,z,vx,vy,vz;
    "3": table 2 plus LT, RG, RR. step is a Horizons step ("1 h", "10 m", "1 d") and
    step_ms the same in ms. Returns (t0 ms UTC, rows of ncols floats)."""
    q = {
        "format": "json", "COMMAND": f"'{mid}'", "OBJ_DATA": "'NO'", "MAKE_EPHEM": "'YES'",
        "EPHEM_TYPE": "'VECTORS'", "CENTER": f"'{center}'", "REF_PLANE": "'FRAME'",
        "REF_SYSTEM": "'ICRF'", "OUT_UNITS": "'KM-S'", "VEC_TABLE": f"'{table}'",
        "VEC_CORR": "'NONE'", "TIME_TYPE": "'UT'", "CSV_FORMAT": "'YES'",
        "START_TIME": f"'{start}'", "STOP_TIME": f"'{stop}'", "STEP_SIZE": f"'{step}'",
    }
    url = API + "?" + urllib.parse.urlencode(q, quote_via=urllib.parse.quote)
    req = urllib.request.Request(url, headers={"User-Agent": "EarthWallpaper-saturn-fetcher/1.0"})
    delay = 2.0
    for attempt in range(RETRIES + 1):
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                j = json.load(r)
            break
        except urllib.error.HTTPError as e:
            if e.code == 503 and attempt < RETRIES:
                log.warning("Horizons 503 for %s, retrying in %.0f s", mid, delay)
                time.sleep(delay)
                delay *= 2
                continue
            raise
        except (urllib.error.URLError, TimeoutError) as e:
            if attempt < 2:
                log.warning("network error for %s (%s), retrying", mid, e)
                time.sleep(delay)
                delay *= 2
                continue
            raise
    if j.get("error"):
        raise RuntimeError("Horizons error: " + str(j["error"]).strip()[:300])
    res = j.get("result", "")
    if "$$SOE" not in res or "$$EOE" not in res:
        raise RuntimeError("no ephemeris rows: " + res.strip()[-300:])
    if "JDUT" not in res.split("$$SOE")[0]:
        raise RuntimeError("table is not in UT")
    rows, t0 = [], None
    for line in res.split("$$SOE")[1].split("$$EOE")[0].strip().splitlines():
        f = [s.strip() for s in line.split(",")]
        jd = float(f[0])
        ms = round((jd - 2440587.5) * 86400000.0)
        if t0 is None:
            t0 = ms
        if abs(ms - (t0 + len(rows) * step_ms)) > 1000:
            raise RuntimeError("rows are not evenly spaced")
        rows.append([float(v) for v in f[2:2 + ncols]])
    if len(rows) < 2:
        raise RuntimeError("fewer than two rows")
    return t0, rows


def fetch_system(name, force):
    """Refreshes one system's cache. Returns 0 (done or still fresh) or 1 (no data)."""
    center, moons_file, out_file, planet = SYSTEMS[name]
    if not force and os.path.exists(out_file):
        age_h = (time.time() - os.path.getmtime(out_file)) / 3600
        if age_h < MAX_AGE_H:
            log.info("%s: cache is %.1f h old, nothing to do", name, age_h)
            return 0
    if not os.path.exists(moons_file):
        log.info("%s: no moon list (%s), skipped", name, moons_file)
        return 0
    with open(moons_file, encoding="utf-8") as f:
        moons = json.load(f)["moons"]
    now = dt.datetime.now(dt.timezone.utc).replace(minute=0, second=0, microsecond=0)
    start = (now - dt.timedelta(hours=2)).strftime("%Y-%m-%d %H:%M")
    stop = (now + dt.timedelta(hours=48)).strftime("%Y-%m-%d %H:%M")
    log.info("%s: fetching %d moons, %s .. %s UT", name, len(moons), start, stop)
    out, missing = {}, []
    for k, m in enumerate(moons):
        if k:
            time.sleep(1.0)
        mid = str(m["id"])
        try:
            t0, rows = horizons_vectors(mid, start, stop, center)
            out[mid] = {"t0": t0, "rows": [[round(v, 3) for v in r[:3]] + [round(v, 7) for v in r[3:]] for r in rows]}
        except Exception as e:  # skip this moon; the wallpaper falls back to mean elements
            missing.append(m["name"])
            log.error("%s (%s): %s", m["name"], mid, e)
    if not out:
        log.error("%s: no data for any moon; keeping the old file", name)
        return 1
    doc = {"generated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "source": f"JPL Horizons API, {planet}-centred ({center}) ICRF geometric vectors, km and km/s, UT",
           "stepMs": STEP_MS, "moons": out}
    tmp = out_file + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, separators=(",", ":"))
    os.replace(tmp, out_file)
    log.info("wrote %s: %d moons%s", out_file, len(out), (", missing: " + ", ".join(missing)) if missing else "")
    return 0


def main():
    setup_log()
    forced = set()
    for a in sys.argv[1:]:
        if a == "--force":
            forced = set(SYSTEMS)
        elif a.startswith("--force="):
            forced |= {s.strip().lower() for s in a.split("=", 1)[1].split(",") if s.strip()}
    # spacecraft, paths, hubble: fetch_spacecraft.py's own caches.
    unknown = forced - set(SYSTEMS) - {"spacecraft", "paths", "hubble", "sblists", "sblive", "sbpaths", "sborbits", "belts", "ims", "seaice", "volcano"}
    if unknown:
        log.error("unknown system(s): %s", ", ".join(sorted(unknown)))
        return 2
    rc = 0
    for name in SYSTEMS:
        try:
            rc |= fetch_system(name, name in forced)
        except Exception:  # one system failing must not stop the others
            log.exception("%s failed", name)
            rc = 1
    # Spacecraft (data/spacecraft.json): live positions, Hubble, travel paths.
    # Each cache keeps its own freshness rule (see fetch_spacecraft.py).
    try:
        import fetch_spacecraft
        rc |= fetch_spacecraft.run(horizons_vectors, log, sys.argv[1:])
    except Exception:
        log.exception("spacecraft failed")
        rc = 1
    # Small bodies (data/dwarf_planets.json, meteor_showers.json): dwarf planets,
    # visitors, comets, flybys, belts (see fetch_smallbodies.py for each cache's rule).
    try:
        import fetch_smallbodies
        rc |= fetch_smallbodies.run(horizons_vectors, log, sys.argv[1:])
    except Exception:
        log.exception("small bodies failed")
        rc = 1
    # Earth: today's snow and sea ice (IMS every 6 h, Sea Ice Index daily), this
    # week's volcanoes and FIRMS hot spots (daily). Skipped while Wallpaper
    # Engine is not running. See fetch_earthdata.py.
    try:
        import fetch_earthdata
        rc |= fetch_earthdata.run(sys.argv[1:], log)
    except Exception:
        log.exception("earth data failed")
        rc = 1
    # Webb's 5 newest photos for its info panel (at most daily; see webb_gallery.py).
    try:
        import webb_gallery
        rc |= webb_gallery.run("--force" in sys.argv[1:])
    except Exception:
        log.exception("webb gallery failed")
        rc = 1
    return rc


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception:
        log.exception("fetch_saturn failed")
        sys.exit(1)
