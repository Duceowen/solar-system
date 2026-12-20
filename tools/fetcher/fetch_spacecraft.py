"""Caches JPL Horizons data for the spacecraft in data/spacecraft.json.

Called from fetch_saturn.py's main() (one scheduled task, hourly). Each cache
keeps its own freshness rule, so most runs do nothing:

  data/spacecraft-ephem.json  daily (file < 20 h old is left alone)
      live positions: each craft round its liveCenter, 2 h ago (32 h for craft
      round the Sun, for the light-time) .. 48 h ahead,
      1 h steps (Parker at 10 min while it is within 0.25 AU of the Sun), plus
      the Earth-centred range for the light delay (Horizons table 3, RG).
  data/hubble-ephem.json      hourly (< 50 min old is left alone)
      Hubble (-48), Earth-centred, 1 min steps, 10 min ago .. 3 h ahead.
  data/spacecraft-paths.json  per craft: weekly (path.refreshDays, default 7)
      travel paths (positions only, delta-encoded integers in path.unit km),
      split into requests under 90,000 lines; flyby dots (closest approach to
      each body in "flybys", refined at 10 min steps) and crossing dots.

Live and Hubble files use the moon-cache format read by makeMoonEphem():
  {"generated", "source", "stepMs", "records": {"-31": {"t0", "stepMs", "rows":
   [[x,y,z,vx,vy,vz]...], "center", "fetched", "rg": {"t0", "stepMs", "km": [...]}}}}
If one craft fails, its last cached record is kept (with its own "fetched"
date, which the wallpaper shows as "position from <date>").
--force refetches everything; --force=spacecraft, --force=paths, --force=hubble
refetch only that cache.
"""
import datetime as dt
import json
import math
import os
import re
import time

PROJECT = os.environ.get("RTE_PROJECT", r"C:\Program Files (x86)\Steam\steamapps\common\wallpaper_engine\projects\myprojects\realtime-earth")
DATA = os.path.join(PROJECT, "data")
CONFIG = os.path.join(DATA, "spacecraft.json")
LIVE_FILE = os.path.join(DATA, "spacecraft-ephem.json")
HUBBLE_FILE = os.path.join(DATA, "hubble-ephem.json")
PATHS_FILE = os.path.join(DATA, "spacecraft-paths.json")
LIVE_MAX_AGE_H = 20
HUBBLE_MAX_AGE_H = 50 / 60
MAX_LINES = 85000
AU_KM = 149597870.7
BODY_NAMES = {"199": "Mercury", "299": "Venus", "399": "Earth", "499": "Mars", "599": "Jupiter",
              "699": "Saturn", "799": "Uranus", "899": "Neptune", "999": "Pluto"}
# Closer than this (km) at a local minimum of the distance counts as a flyby.
# (Gravity-assist flybys of the inner planets pass within ~20,000 km; Parker's
# 1.5 million km pass of Venus in Feb 2026 was not one.)
FLYBY_KM = {"199": 5e5, "299": 5e5, "399": 5e5, "499": 5e5, "599": 3e7,
            "699": 3e7, "799": 1.5e7, "899": 1.5e7, "999": 1e7}
STEP_UNITS = {"m": 60e3, "h": 3600e3, "d": 86400e3}

hv = None   # fetch_saturn.horizons_vectors, set by run()
log = None


def step_ms(step):
    n, u = step.split()
    return int(float(n) * STEP_UNITS[u])


def utc_now():
    return dt.datetime.now(dt.timezone.utc)


def fmt(t):
    return t.strftime("%Y-%m-%d %H:%M")


def iso(t):
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def ms_to_dt(ms):
    return dt.datetime.fromtimestamp(ms / 1000, dt.timezone.utc)


def when(spec, now):
    """'2030-04-12', '+30d', '-2d' -> aware datetime."""
    m = re.fullmatch(r"([+-]\d+(?:\.\d+)?)d", spec)
    if m:
        return now + dt.timedelta(days=float(m.group(1)))
    t = dt.datetime.fromisoformat(spec)
    return t.replace(tzinfo=dt.timezone.utc) if t.tzinfo is None else t


MONTHS = {m: i + 1 for i, m in enumerate("JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split())}


def coverage_limit(err):
    """Horizons' 'No ephemeris ... prior to/after A.D. 2030-APR-11 12:00' -> (kind, datetime)."""
    m = re.search(r"(prior to|after) A\.D\. (\d{4})-([A-Z]{3})-(\d{2}) (\d{2}):(\d{2})", str(err))
    if not m:
        return None
    t = dt.datetime(int(m.group(2)), MONTHS[m.group(3)], int(m.group(4)), int(m.group(5)), int(m.group(6)),
                    tzinfo=dt.timezone.utc)
    return m.group(1), t


def vectors(hid, start, stop, center, step, table="2", ncols=6):
    """horizons_vectors with the span clipped to the craft's coverage, split
    into requests under MAX_LINES rows. Returns (t0, rows)."""
    sms = step_ms(step)
    for _ in range(3):
        try:
            n = int((stop - start).total_seconds() * 1000 // sms) + 1
            if n <= MAX_LINES:
                return hv(hid, fmt(start), fmt(stop), center, step, sms, table, ncols)
            t0, rows = None, []
            a = start
            while a <= stop:
                b = min(stop, a + dt.timedelta(milliseconds=sms * (MAX_LINES - 1)))
                tt, rr = hv(hid, fmt(a), fmt(b), center, step, sms, table, ncols)
                if t0 is None:
                    t0 = tt
                elif rows and abs(tt - (t0 + len(rows) * sms)) > 1000:
                    raise RuntimeError("split request rows do not join up")
                rows += rr
                a = ms_to_dt(t0 + len(rows) * sms)
                time.sleep(1.0)
            return t0, rows
        except RuntimeError as e:
            lim = coverage_limit(e)
            if not lim:
                raise
            kind, t = lim
            if kind == "prior to":
                start = t + dt.timedelta(minutes=10)
                start = start.replace(second=0, microsecond=0)
            else:
                stop = t - dt.timedelta(minutes=10)
            log.info("%s: Horizons coverage %s %s, span now %s .. %s", hid, kind, fmt(t), fmt(start), fmt(stop))
            if stop <= start:
                raise
    raise RuntimeError("could not fit the span to the coverage")


def file_age_h(path):
    return (time.time() - os.path.getmtime(path)) / 3600 if os.path.exists(path) else float("inf")


def load(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return None


def save(path, doc):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, separators=(",", ":"))
    os.replace(tmp, path)


def round_rows(rows):
    return [[round(v, 3) for v in r[:3]] + [round(v, 7) for v in r[3:6]] for r in rows]


# ---- live positions ---------------------------------------------------------
def live_record(c, start, stop, step):
    hid, center = c["horizons"], c["liveCenter"]
    t0, rows = vectors(hid, start, stop, center, step)
    sms = step_ms(step)
    fine = c.get("fineStep")
    if fine and c.get("fineBelowAU") and center == "@10":
        rmin = min(math.sqrt(r[0] ** 2 + r[1] ** 2 + r[2] ** 2) for r in rows) / AU_KM
        if rmin < c["fineBelowAU"]:
            log.info("%s: %.3f AU from the Sun, %s steps", c["name"], rmin, fine)
            time.sleep(1.0)
            t0, rows = vectors(hid, start, stop, center, fine)
            sms = step_ms(fine)
    rec = {"t0": t0, "stepMs": sms, "rows": round_rows(rows), "center": center, "fetched": iso(utc_now())}
    if center != "@399":
        # One-way light time needs the range from Earth: table 3's RG column.
        time.sleep(1.0)
        g0, grows = vectors(hid, start, stop, "500@399", "1 h", table="3", ncols=8)
        rec["rg"] = {"t0": g0, "stepMs": 3600000, "km": [round(r[7], 1) for r in grows]}
    return rec


def fetch_live(craft, force):
    if not force and file_age_h(LIVE_FILE) < LIVE_MAX_AGE_H:
        log.info("spacecraft live: cache is %.1f h old, nothing to do", file_age_h(LIVE_FILE))
        return 0
    old = (load(LIVE_FILE) or {}).get("records", {})
    now = utc_now().replace(minute=0, second=0, microsecond=0)
    start, stop = now - dt.timedelta(hours=2), now + dt.timedelta(hours=48)
    out, failed = {}, []
    for c in craft:
        if c.get("liveFile"):
            continue
        hid = c["horizons"]
        try:
            # Far craft are seen as they were one light-time ago (Voyager 1: a day),
            # so their rows start that much earlier (30 h covers it into the 2030s).
            back = dt.timedelta(hours=30) if c["liveCenter"] == "@10" else dt.timedelta(0)
            out[hid] = live_record(c, start - back, stop, c.get("liveStep", "1 h"))
        except Exception as e:
            failed.append(c["name"])
            log.error("%s (%s) live: %s", c["name"], hid, e)
            if hid in old:
                out[hid] = old[hid]   # keep the last data; it carries its own date
        time.sleep(1.0)
    if not out:
        log.error("spacecraft live: no data; keeping the old file")
        return 1
    save(LIVE_FILE, {"generated": iso(utc_now()), "source": "JPL Horizons API, ICRF geometric vectors (km, km/s, UT) round each craft's liveCenter; rg = Earth-centred range (km)",
                     "stepMs": 3600000, "records": out})
    log.info("wrote %s: %d craft%s", LIVE_FILE, len(out), (", failed: " + ", ".join(failed)) if failed else "")
    return 1 if failed else 0


def fetch_hubble(craft, force):
    cs = [c for c in craft if c.get("liveFile") == "hubble"]
    if not cs:
        return 0
    if not force and file_age_h(HUBBLE_FILE) < HUBBLE_MAX_AGE_H:
        return 0
    c = cs[0]
    now = utc_now().replace(second=0, microsecond=0)
    a, b = c.get("liveSpanMin", [-10, 180])
    try:
        t0, rows = vectors(c["horizons"], now + dt.timedelta(minutes=a), now + dt.timedelta(minutes=b), "500@399", c.get("liveStep", "1 m"))
    except Exception as e:
        log.error("Hubble: %s; keeping the old file", e)
        return 1
    rec = {"t0": t0, "stepMs": step_ms(c.get("liveStep", "1 m")), "rows": round_rows(rows), "center": "@399", "fetched": iso(utc_now())}
    save(HUBBLE_FILE, {"generated": iso(utc_now()), "source": "JPL Horizons API, Earth-centred ICRF geometric vectors (km, km/s, UT)",
                       "stepMs": rec["stepMs"], "records": {c["horizons"]: rec}})
    log.info("wrote %s: %d rows", HUBBLE_FILE, len(rows))
    return 0


# ---- travel paths -----------------------------------------------------------
def encode(rows, unit):
    """Rows of km -> flat list of integer deltas in `unit` km."""
    out, prev = [], [0, 0, 0]
    for r in rows:
        q = [int(round(r[k] / unit)) for k in range(3)]
        out += [q[0] - prev[0], q[1] - prev[1], q[2] - prev[2]]
        prev = q
    return out


def norm(v):
    return math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2)


def flybys(c, t0, sms, n, center):
    """Closest approaches to each body in c['flybys'] over the path span."""
    out = []
    end = ms_to_dt(t0 + (n - 1) * sms)
    start = ms_to_dt(t0)
    coarse = "1 d" if sms <= 86400000 else c["path"]["step"]
    for bid in c.get("flybys", []):
        time.sleep(1.0)
        try:
            b0, rel = vectors(c["horizons"], start, end, "500@" + bid, coarse, table="1", ncols=3)
        except Exception as e:
            log.error("%s flyby %s: %s", c["name"], bid, e)
            continue
        d = [norm(r) for r in rel]
        cs = step_ms(coarse)
        lim = FLYBY_KM.get(bid, 1e7)
        # Daily samples can miss a fast flyby by millions of km: pick candidates
        # loosely, then keep those whose refined closest approach is under lim.
        loose = max(lim, 6e6)
        cands = [i for i in range(1, len(d) - 1) if d[i] <= d[i - 1] and d[i] <= d[i + 1] and d[i] < loose]
        if len(d) > 1 and d[-1] < d[-2] and d[-1] < loose:
            cands.append(len(d) - 1)   # still closing in at the end: arrival
        for i in cands:
            tc = ms_to_dt(b0 + i * cs)
            a, b = tc - dt.timedelta(days=1.5), min(end, tc + dt.timedelta(days=1.5))
            time.sleep(1.0)
            try:
                f0, fr = vectors(c["horizons"], a, b, "500@" + bid, "10 m", table="1", ncols=3)
                fd = [norm(r) for r in fr]
                k = min(range(len(fd)), key=lambda j: fd[j])
                if fd[k] >= lim:
                    continue
                tbest = f0 + k * 600000
                time.sleep(1.0)
                h0, hr = vectors(c["horizons"], ms_to_dt(tbest), ms_to_dt(tbest + 60000), center, "1 m", table="1", ncols=3)
            except Exception as e:
                log.error("%s flyby %s refine: %s", c["name"], bid, e)
                continue
            ev = {"kind": "flyby", "body": BODY_NAMES.get(bid, bid), "id": bid, "t": tbest,
                  "date": ms_to_dt(tbest).strftime("%Y-%m-%d"), "distKm": round(fd[k]),
                  "p": [round(v, 1) for v in hr[0]], "arrival": i == len(d) - 1}
            out.append(ev)
            log.info("%s: %s %s at %s, %.0f km", c["name"], "arrives at" if ev["arrival"] else "flyby", ev["body"], ev["date"], fd[k])
    return out


def path_record(c, now):
    P = c["path"]
    start, stop = when(P["start"], now), when(P["stop"], now)
    stop = min(stop, dt.datetime(2099, 1, 1, tzinfo=dt.timezone.utc))
    center = c["pathCenter"]
    if center == "@10":
        center = "500@10"
    t0, rows = vectors(c["horizons"], start, stop, center, P["step"], table="1", ncols=3)
    sms = step_ms(P["step"])
    events = flybys(c, t0, sms, len(rows), center) if c.get("flybys") else []
    # A path that ends on arriving somewhere: cut at that closest approach.
    if P.get("endAt"):
        arr = [e for e in events if e["id"] == P["endAt"]]
        if arr:
            e = arr[-1]
            k = int((e["t"] - t0) // sms) + 1
            rows = rows[:max(2, min(len(rows), k))]
            e["arrival"] = True
            events = [x for x in events if x["t"] <= e["t"]]
    for cr in c.get("crossings", []):
        t = when(cr["date"] + "T12:00", now)
        k = round((t.timestamp() * 1000 - t0) / sms)
        if 0 <= k < len(rows):
            p = rows[k]
            events.append({"kind": "crossing", "name": cr["name"], "t": t0 + k * sms, "date": cr["date"],
                           "au": round(norm(p) / AU_KM, 1), "p": [round(v, 1) for v in p]})
            log.info("%s: %s %s at %.1f AU", c["name"], cr["name"], cr["date"], norm(p) / AU_KM)
    events.sort(key=lambda e: e["t"])
    unit = P.get("unit", 1)
    return {"id": c["horizons"], "center": center, "t0": t0, "stepMs": sms, "n": len(rows), "unit": unit,
            "d": encode(rows, unit), "events": events, "frame": P.get("frame", "icrf"), "fetched": iso(utc_now())}


def fetch_paths(craft, force):
    doc = load(PATHS_FILE) or {}
    old = doc.get("craft", {})
    out, failed, changed = {}, [], False
    now = utc_now().replace(minute=0, second=0, microsecond=0)
    for c in craft:
        if not c.get("path"):
            continue
        key = c["key"]
        rec = old.get(key)
        age_d = float("inf")
        if rec and rec.get("fetched"):
            age_d = (utc_now() - dt.datetime.fromisoformat(rec["fetched"].replace("Z", "+00:00"))).total_seconds() / 86400
        if not force and age_d < c["path"].get("refreshDays", 7) - 0.05:
            out[key] = rec
            continue
        try:
            out[key] = path_record(c, now)
            changed = True
            log.info("%s path: %d points", c["name"], out[key]["n"])
        except Exception as e:
            failed.append(c["name"])
            log.error("%s (%s) path: %s", c["name"], c["horizons"], e)
            if rec:
                out[key] = rec
        time.sleep(1.0)
    if changed:
        save(PATHS_FILE, {"generated": iso(utc_now()), "source": "JPL Horizons API, ICRF geometric positions round each craft's pathCenter; d = delta-encoded integers in unit km",
                          "craft": out})
        log.info("wrote %s", PATHS_FILE)
    return 1 if failed else 0


def run(horizons_vectors, logger, argv=()):
    global hv, log
    hv, log = horizons_vectors, logger
    forced = set()
    for a in argv:
        if a == "--force":
            forced |= {"spacecraft", "paths", "hubble"}
        elif a.startswith("--force="):
            forced |= {s.strip().lower() for s in a.split("=", 1)[1].split(",")}
    try:
        with open(CONFIG, encoding="utf-8") as f:
            craft = json.load(f)["craft"]
    except Exception as e:
        log.error("spacecraft: cannot read %s: %s", CONFIG, e)
        return 1
    rc = 0
    for name, fn in (("hubble", fetch_hubble), ("spacecraft", fetch_live), ("paths", fetch_paths)):
        try:
            rc |= fn(craft, name in forced)
        except Exception:
            log.exception("spacecraft %s failed", name)
            rc = 1
    return rc
