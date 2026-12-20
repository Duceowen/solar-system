"""Caches JPL data for the small bodies: dwarf planets and big asteroids,
interstellar visitors, comets passing through, near-Earth flybys, the belts
and the meteor showers' parent orbits.

Called from fetch_saturn.py's main() (one scheduled task, hourly). Each cache
keeps its own freshness rule, so most runs do nothing:

  data/smallbody-lists.json   daily (< 20 h old is left alone)
      comets: SBDB Query, comets with q < 3 AU and perihelion within a year of
      now; the 25 brightest by predicted total magnitude
      m = M1 + 5 log10(delta) + K1 log10(r) (two-body r and delta, for the
      ranking only). flybys: CNEOS close approaches within 10 lunar distances,
      3 days ago .. 60 days ahead, plus Apophis's 2029 approach.
  data/smallbody-ephem.json   daily (< 20 h old)
      live positions, moon-cache format (makeMoonEphem): every body, visitor
      and listed comet round the Sun (dwarf-planet moons round their system
      barycentre), 30 h ago .. 48 h ahead, 1 h steps; flybys within 3 days of
      now: Earth-centred, 10 min steps, closest approach +/- 3 days.
  data/smallbody-paths.json   per record: comets weekly (+/- 1 year, 1 d),
      visitors monthly (perihelion +/- 20 years, 10 d, halved until Horizons
      covers it), flybys daily (the live 10 min rows). spacecraft-paths format.
  data/smallbody-orbits.json  SBDB osculating elements (heliocentric ecliptic
      J2000): bodies and visitors monthly; meteor-shower parents once.
  data/belts.json + belts.bin monthly (30 d): SBDB Query elements for the
      main belt (numbered, H < 14), Jupiter Trojans (same filter) and the
      trans-Neptunian objects, mean anomaly carried to one common epoch;
      float32 [a, e, i, node, peri, M, H] per object.

Horizons: one request at a time (fetch_saturn.horizons_vectors: JSON "error"
field checked, 503 backed off). --force refetches everything;
--force=sblists,sblive,sbpaths,sborbits,belts refetch only those.
"""
import datetime as dt
import json
import math
import os
import re
import struct
import time
import urllib.error
import urllib.parse
import urllib.request

PROJECT = os.environ.get("RTE_PROJECT", r"C:\Program Files (x86)\Steam\steamapps\common\wallpaper_engine\projects\myprojects\realtime-earth")
DATA = os.path.join(PROJECT, "data")
CONFIG = os.path.join(DATA, "dwarf_planets.json")
SHOWERS = os.path.join(DATA, "meteor_showers.json")
LISTS_FILE = os.path.join(DATA, "smallbody-lists.json")
LIVE_FILE = os.path.join(DATA, "smallbody-ephem.json")
PATHS_FILE = os.path.join(DATA, "smallbody-paths.json")
ORBITS_FILE = os.path.join(DATA, "smallbody-orbits.json")
BELTS_META = os.path.join(DATA, "belts.json")
BELTS_BIN = os.path.join(DATA, "belts.bin")
SBDB = "https://ssd-api.jpl.nasa.gov/sbdb.api"
SBDB_Q = "https://ssd-api.jpl.nasa.gov/sbdb_query.api"
CAD = "https://ssd-api.jpl.nasa.gov/cad.api"
UA = {"User-Agent": "EarthWallpaper-smallbody-fetcher/1.0"}
AU_KM = 149597870.7
LD_KM = 384400.0
GAUSS_DEG = 0.9856076686   # deg/day for a = 1 AU
DAILY_H = 20
MAX_COMETS = 25
FLYBY_LD = 10
FLYBY_DAYS_AHEAD = 60
FLYBY_PATH_DAYS = 3
# Apophis's 2029 close approach (CNEOS): always listed, with a countdown.
APOPHIS = {"des": "99942", "name": "99942 Apophis", "cd_tdb": "2029-04-13 21:46", "dist_au": 0.000254, "diameter_km": 0.34}

hv = None    # fetch_saturn.horizons_vectors, set by run()
log = None


# ---- small helpers ------------------------------------------------------------
def utc_now():
    return dt.datetime.now(dt.timezone.utc)


def iso(t):
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def fmt(t):
    return t.strftime("%Y-%m-%d %H:%M")


def jd_of(t):
    return (t - dt.datetime(2000, 1, 1, 12, tzinfo=dt.timezone.utc)).total_seconds() / 86400 + 2451545.0


def dt_of_jd(jd):
    return dt.datetime(2000, 1, 1, 12, tzinfo=dt.timezone.utc) + dt.timedelta(days=jd - 2451545.0)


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


def age_days(stamp):
    try:
        return (utc_now() - dt.datetime.fromisoformat(stamp.replace("Z", "+00:00"))).total_seconds() / 86400
    except Exception:
        return float("inf")


def get_json(url, what):
    """GET with retries on 503 and network errors; JSON errors raise."""
    delay = 2.0
    for attempt in range(6):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
                j = json.load(r)
            break
        except urllib.error.HTTPError as e:
            if e.code == 503 and attempt < 5:
                log.warning("%s: 503, retrying in %.0f s", what, delay)
                time.sleep(delay)
                delay *= 2
                continue
            raise
        except (urllib.error.URLError, TimeoutError) as e:
            if attempt < 2:
                log.warning("%s: network error (%s), retrying", what, e)
                time.sleep(delay)
                delay *= 2
                continue
            raise
    if isinstance(j, dict) and j.get("error"):
        raise RuntimeError(f"{what}: {str(j['error'])[:300]}")
    return j


def key_of(des):
    return re.sub(r"[^a-z0-9]", "", des.lower())


def horizons_cmd(des):
    """Small-body designation -> Horizons COMMAND."""
    d = des.strip()
    if re.fullmatch(r"\d+", d):
        return d + ";"                         # numbered asteroid: '99942;'
    if re.fullmatch(r"\d+[PD]", d) or re.match(r"[PD]/", d):
        return f"DES={d};CAP;NOFRAG;"          # periodic comet: closest apparition
    if re.match(r"[CX]/", d):
        return f"DES={d};NOFRAG;"              # C/2026 X2 has a fragment X2-B: the main body
    return f"DES={d};"                         # 3I, 2026 YN


def comet_des(full_name):
    """'C/2026 A2 (Bok)' -> 'C/2026 A2'; '161P/Hartley-IRAS' -> '161P'."""
    s = full_name.strip()
    m = re.match(r"(\d+[PDI])(/|$)", s)
    if m:
        return m.group(1)
    return s.split("(")[0].strip()


def asteroid_des(des):
    return des.strip()


# ---- two-body positions (for ranking comets and checks only) -----------------
def kepler_pos(q, e, i, om, w, tp, jd):
    """Heliocentric ecliptic J2000 position (AU) from perihelion elements."""
    D = math.pi / 180
    dtd = jd - tp
    k = 0.01720209895
    if e < 0.999:
        a = q / (1 - e)
        n = k / a ** 1.5
        M = n * dtd
        M = math.fmod(M, 2 * math.pi)
        E = M if e < 0.8 else math.pi
        for _ in range(60):
            dE = (E - e * math.sin(E) - M) / (1 - e * math.cos(E))
            E -= dE
            if abs(dE) < 1e-13:
                break
        x, y = a * (math.cos(E) - e), a * math.sqrt(1 - e * e) * math.sin(E)
    elif e > 1.001:
        a = q / (e - 1)
        n = k / a ** 1.5
        M = n * dtd
        H = math.asinh(M / e) if abs(M) > 1 else M
        for _ in range(100):
            dH = (e * math.sinh(H) - H - M) / (e * math.cosh(H) - 1)
            H -= dH
            if abs(dH) < 1e-13:
                break
        x, y = a * (e - math.cosh(H)), a * math.sqrt(e * e - 1) * math.sinh(H)
    else:
        W = 3 * k * dtd / math.sqrt(2 * q ** 3)
        # Barker: s^3 + 3s = W, s = tan(nu/2) (Cardano).
        Y = (W / 2 + math.sqrt(W * W / 4 + 1)) ** (1 / 3)
        s = Y - 1 / Y
        x, y = q * (1 - s * s), 2 * q * s
    cw, sw, cn, sn, ci, si = math.cos(w * D), math.sin(w * D), math.cos(om * D), math.sin(om * D), math.cos(i * D), math.sin(i * D)
    P = (cw * cn - sw * sn * ci, cw * sn + sw * cn * ci, sw * si)
    Q = (-sw * cn - cw * sn * ci, -sw * sn + cw * cn * ci, cw * si)
    return [x * P[c] + y * Q[c] for c in range(3)]


def earth_pos(jd):
    """Earth (EMB) heliocentric ecliptic J2000, AU, from mean elements (Standish)."""
    T = (jd - 2451545.0) / 36525
    a, e = 1.00000261 + 0.00000562 * T, 0.01671123 - 0.00004392 * T
    L = 100.46457166 + 35999.37244981 * T
    varpi = 102.93768193 + 0.32327364 * T
    M = math.radians((L - varpi) % 360)
    E = M
    for _ in range(20):
        E -= (E - e * math.sin(E) - M) / (1 - e * math.cos(E))
    x, y = a * (math.cos(E) - e), a * math.sqrt(1 - e * e) * math.sin(E)
    v = math.radians(varpi)
    return [x * math.cos(v) - y * math.sin(v), x * math.sin(v) + y * math.cos(v), 0.0]


# ---- SBDB ---------------------------------------------------------------------
def sbdb_orbit(sstr):
    j = get_json(SBDB + "?" + urllib.parse.urlencode({"sstr": sstr, "full-prec": "1", "phys-par": "1"}), "SBDB " + sstr)
    if "orbit" not in j:
        raise RuntimeError(f"SBDB {sstr}: no orbit ({str(j)[:200]})")
    o = j["orbit"]
    el = {e["name"]: e["value"] for e in o["elements"]}
    num = lambda k: float(el[k]) if el.get(k) not in (None, "") else None
    rec = {"name": j["object"]["fullname"], "epoch": float(o["epoch"]), "e": num("e"), "a": num("a"), "q": num("q"),
           "i": num("i"), "om": num("om"), "w": num("w"), "ma": num("ma"), "tp": num("tp"), "n": num("n"),
           "per": num("per"), "orbit_id": o.get("orbit_id"), "frame": "ecliptic J2000 (heliocentric)",
           "fetched": iso(utc_now())}
    return rec


def sbdb_query(params, what):
    rows, fields, start = [], None, 0
    while True:
        p = dict(params, limit=5000, **({"limit-from": start} if start else {}))
        j = get_json(SBDB_Q + "?" + urllib.parse.urlencode(p, safe="|,"), what)
        fields = j["fields"]
        data = j.get("data") or []
        rows += data
        total = int(j.get("count", len(rows)))
        start += len(data)
        if not data or start >= total:
            break
        time.sleep(1.0)
    return fields, rows


# ---- lists: comets and flybys ---------------------------------------------------
def fetch_lists(force):
    if not force and file_age_h(LISTS_FILE) < DAILY_H:
        log.info("small bodies lists: %.1f h old, nothing to do", file_age_h(LISTS_FILE))
        return 0
    old = load(LISTS_FILE) or {}
    now = utc_now()
    jd = jd_of(now)
    doc = {"generated": iso(now), "source": "NASA/JPL SBDB Query API (comets); NASA/JPL CNEOS Close Approach Data API (flybys)"}
    rc = 0
    # Comets near perihelion.
    try:
        cd = json.dumps({"AND": ["q|LT|3", f"tp|RG|{jd - 365:.1f}|{jd + 365:.1f}"]}, separators=(",", ":"))
        fields, rows = sbdb_query({"fields": "full_name,q,e,i,om,w,tp,M1,K1", "sb-kind": "c", "sb-xfrag": "1", "sb-cdata": cd}, "SBDB comets")
        E = earth_pos(jd)
        cand = []
        for r in rows:
            d = dict(zip(fields, r))
            try:
                q, e, i, om, w, tp = (float(d[k]) for k in ("q", "e", "i", "om", "w", "tp"))
            except (TypeError, ValueError):
                continue
            p = kepler_pos(q, e, i, om, w, tp, jd)
            rh = math.sqrt(sum(v * v for v in p))
            de = math.sqrt(sum((p[c] - E[c]) ** 2 for c in range(3)))
            m1, k1 = d.get("M1"), d.get("K1")
            mag = float(m1) + 5 * math.log10(de) + float(k1) * math.log10(rh) if m1 not in (None, "") and k1 not in (None, "") else None
            name = d["full_name"].strip()
            des = comet_des(name)
            cand.append({"key": "comet-" + key_of(des), "des": des, "name": name, "cmd": horizons_cmd(des), "q": q, "e": e, "i": i,
                         "tp": tp, "M1": float(m1) if mag is not None else None, "K1": float(k1) if mag is not None else None,
                         "r_au": round(rh, 3), "delta_au": round(de, 3), "mag": round(mag, 1) if mag is not None else None})
        withm = sorted([c for c in cand if c["mag"] is not None], key=lambda c: c["mag"])
        keep = withm[:MAX_COMETS] if withm else cand[:MAX_COMETS]
        doc["comets"] = {"query_count": len(rows), "kept": keep}
        log.info("comets: %d near perihelion, kept %d: %s", len(rows), len(keep), ", ".join(f"{c['des']} m{c['mag']}" for c in keep))
    except Exception as e:
        log.error("comet list: %s", e)
        doc["comets"] = old.get("comets", {"query_count": 0, "kept": []})
        doc["comets"]["stale"] = True
        rc = 1
    # Close approaches.
    try:
        today = now.date()
        url = CAD + "?" + urllib.parse.urlencode({"date-min": str(today - dt.timedelta(days=FLYBY_PATH_DAYS)), "date-max": f"+{FLYBY_DAYS_AHEAD}",
                                                  "dist-max": f"{FLYBY_LD}LD", "diameter": "true", "fullname": "true"})
        j = get_json(url, "CAD")
        ver = (j.get("signature") or {}).get("version")
        if ver != "1.5":
            log.warning("CAD signature version is %s (expected 1.5)", ver)
        fields = j.get("fields") or []
        out = []
        for r in j.get("data") or []:
            d = dict(zip(fields, r))
            out.append({"des": d["des"], "name": (d.get("fullname") or d["des"]).strip(), "jd_tdb": float(d["jd"]), "cd_tdb": d["cd"],
                        "dist_au": float(d["dist"]), "v_rel": float(d["v_rel"]), "h": float(d["h"]) if d.get("h") else None,
                        "diameter_km": float(d["diameter"]) if d.get("diameter") else None,
                        "diameter_sigma": float(d["diameter_sigma"]) if d.get("diameter_sigma") else None,
                        "key": "apophis" if d["des"] == APOPHIS["des"] else "neo-" + key_of(d["des"]), "cmd": horizons_cmd(d["des"])})
        doc["flybys"] = {"signature": ver, "count": len(out), "list": out}
        log.info("flybys: %d within %d LD: %s", len(out), FLYBY_LD, ", ".join(f"{f['des']} {f['cd_tdb']}" for f in out))
    except Exception as e:
        log.error("flyby list: %s", e)
        doc["flybys"] = old.get("flybys", {"count": 0, "list": []})
        doc["flybys"]["stale"] = True
        rc = 1
    doc["apophis"] = APOPHIS
    save(LISTS_FILE, doc)
    return rc


# ---- orbits (SBDB elements) ---------------------------------------------------
def fetch_orbits(cfg, showers, force):
    doc = load(ORBITS_FILE) or {}
    orbits = doc.get("orbits", {})
    want = []   # (key, sstr, max age days)
    for b in cfg.get("bodies", []):
        if b.get("sbdb"):
            want.append((b["key"], b["sbdb"], 30))
    for v in cfg.get("visitors", []):
        want.append((v["key"], v["sbdb"], 30))
    for s in showers:
        if s.get("parent"):
            want.append(("parent-" + key_of(s["parent"]), s["parent"], float("inf")))
    changed, rc = False, 0
    for key, sstr, max_d in want:
        rec = orbits.get(key)
        if rec and not force and age_days(rec.get("fetched", "")) < max_d:
            continue
        try:
            orbits[key] = sbdb_orbit(sstr)
            orbits[key]["sstr"] = sstr
            changed = True
            log.info("orbit %s (%s): e %.4f q %.3f", key, orbits[key]["name"], orbits[key]["e"], orbits[key]["q"])
        except Exception as e:
            log.error("orbit %s: %s", key, e)
            rc = 1
        time.sleep(0.5)
    if changed:
        save(ORBITS_FILE, {"generated": iso(utc_now()), "source": "NASA/JPL Small-Body Database (SBDB) API, osculating elements, heliocentric ecliptic J2000 (a, q AU; angles deg; epoch, tp JD TDB)",
                           "orbits": orbits})
    return rc, orbits


# ---- live positions ---------------------------------------------------------
def round_rows(rows):
    return [[round(v, 1) for v in r[:3]] + [round(v, 6) for v in r[3:6]] for r in rows]


def live_targets(cfg, lists):
    """(key, Horizons command, centre) for every object with a live position."""
    out = []
    for b in cfg.get("bodies", []):
        out.append((b["key"], b["horizons"], b.get("center", "@10")))
    for v in cfg.get("visitors", []):
        out.append((v["key"], v["horizons"], "@10"))
    a = cfg.get("apophis")
    if a:
        out.append((a["key"], a["horizons"], "@10"))
    for c in (lists.get("comets") or {}).get("kept", []):
        out.append((c["key"], c["cmd"], "@10"))
    return out


def horizons_try(cmd, start, stop, center, step, sms):
    """Comets: if 'DES=x;CAP;NOFRAG;' is refused, try the plain designation."""
    try:
        return hv(cmd, fmt(start), fmt(stop), center, step, sms)
    except RuntimeError as e:
        if "CAP" in cmd or "NOFRAG" in cmd:
            alt = cmd.split(";")[0] + ";"
            log.info("%s refused (%s); trying %s", cmd, str(e)[:120], alt)
            time.sleep(1.0)
            return hv(alt, fmt(start), fmt(stop), center, step, sms)
        raise


def flybys_near(lists, now):
    """Close approaches within FLYBY_PATH_DAYS of now (and Apophis then)."""
    out = []
    for f in (lists.get("flybys") or {}).get("list", []):
        t = dt_of_jd(f["jd_tdb"]) - dt.timedelta(seconds=69.184)
        if abs((t - now).total_seconds()) <= FLYBY_PATH_DAYS * 86400:
            out.append((f, t))
    return out


def fetch_live(cfg, lists, force):
    if not force and file_age_h(LIVE_FILE) < DAILY_H:
        log.info("small bodies live: %.1f h old, nothing to do", file_age_h(LIVE_FILE))
        return 0
    old = (load(LIVE_FILE) or {}).get("records", {})
    now = utc_now().replace(minute=0, second=0, microsecond=0)
    start, stop = now - dt.timedelta(hours=30), now + dt.timedelta(hours=48)
    out, failed = {}, []
    for key, cmd, center in live_targets(cfg, lists):
        try:
            t0, rows = horizons_try(cmd, start, stop, center, "1 h", 3600000)
            out[key] = {"t0": t0, "stepMs": 3600000, "rows": round_rows(rows), "center": center, "cmd": cmd, "fetched": iso(utc_now())}
        except Exception as e:
            failed.append(key)
            log.error("%s (%s) live: %s", key, cmd, e)
            if key in old:
                out[key] = old[key]
        time.sleep(1.0)
    # Flybys within 3 days: Earth-centred at 10 min steps round closest approach.
    for f, t in flybys_near(lists, utc_now()):
        key = f["key"]
        a = (t - dt.timedelta(days=FLYBY_PATH_DAYS)).replace(second=0, microsecond=0)
        a = a.replace(minute=a.minute - a.minute % 10)
        b = a + dt.timedelta(days=2 * FLYBY_PATH_DAYS)
        try:
            t0, rows = hv(f["cmd"], fmt(a), fmt(b), "500@399", "10 m", 600000)
            out[key] = {"t0": t0, "stepMs": 600000, "rows": round_rows(rows), "center": "@399", "cmd": f["cmd"], "fetched": iso(utc_now())}
            dmin = min(math.sqrt(r[0] ** 2 + r[1] ** 2 + r[2] ** 2) for r in rows)
            log.info("flyby %s: %d rows, closest %.0f km (CAD %.0f km)", f["des"], len(rows), dmin, f["dist_au"] * AU_KM)
        except Exception as e:
            failed.append(key)
            log.error("flyby %s (%s): %s", f["des"], f["cmd"], e)
        time.sleep(1.0)
    if not out:
        log.error("small bodies live: no data; keeping the old file")
        return 1
    save(LIVE_FILE, {"generated": iso(utc_now()), "source": "JPL Horizons API, ICRF geometric vectors (km, km/s, UT) round each record's centre (@10 Sun, @399 Earth, @2xxxxxxxx a dwarf planet's system barycentre)",
                     "stepMs": 3600000, "records": out})
    log.info("wrote %s: %d records%s", LIVE_FILE, len(out), (", failed: " + ", ".join(failed)) if failed else "")
    return 1 if failed else 0


# ---- paths ------------------------------------------------------------------
def encode(rows, unit):
    out, prev = [], [0, 0, 0]
    for r in rows:
        q = [int(round(r[k] / unit)) for k in range(3)]
        out += [q[0] - prev[0], q[1] - prev[1], q[2] - prev[2]]
        prev = q
    return out


def path_rec(key, cmd, t0, sms, rows, center, unit, extra=None):
    rec = {"id": key, "cmd": cmd, "center": center, "t0": t0, "stepMs": sms, "n": len(rows), "unit": unit,
           "d": encode(rows, unit), "events": [], "frame": "icrf", "fetched": iso(utc_now())}
    if extra:
        rec.update(extra)
    return rec


def visitor_path(v, orbit):
    """Perihelion +/- 20 years at 10 d steps; the span halved until Horizons covers it."""
    tp = dt_of_jd(orbit["tp"])
    span = 20 * 365.25
    while span >= 30:
        a = (tp - dt.timedelta(days=span)).replace(hour=0, minute=0, second=0, microsecond=0)
        b = (tp + dt.timedelta(days=span)).replace(hour=0, minute=0, second=0, microsecond=0)
        try:
            t0, rows = hv(v["horizons"], fmt(a), fmt(b), "500@10", "10 d", 864000000, "1", 3)
            log.info("%s path: %s .. %s (%d points)", v["key"], a.date(), b.date(), len(rows))
            return t0, rows, span
        except RuntimeError as e:
            log.info("%s path +/- %.0f d refused (%s); halving", v["key"], span, str(e)[:160])
            span /= 2
            time.sleep(1.0)
    raise RuntimeError("no span Horizons would cover")


def fetch_paths(cfg, lists, orbits, force):
    doc = load(PATHS_FILE) or {}
    old = doc.get("craft", {})
    out, failed, changed = {}, [], False
    now = utc_now().replace(minute=0, second=0, microsecond=0)
    # Visitors: monthly.
    for v in cfg.get("visitors", []):
        rec = old.get(v["key"])
        if rec and not force and age_days(rec.get("fetched", "")) < 30:
            out[v["key"]] = rec
            continue
        o = orbits.get(v["key"])
        if not o or o.get("tp") is None:
            failed.append(v["key"])
            log.error("%s path: no SBDB perihelion time yet", v["key"])
            continue
        try:
            t0, rows, span = visitor_path(v, o)
            out[v["key"]] = path_rec(v["key"], v["horizons"], t0, 864000000, rows, "500@10", 1000, {"tp": o["tp"], "spanDays": span})
            changed = True
        except Exception as e:
            failed.append(v["key"])
            log.error("%s path: %s", v["key"], e)
            if rec:
                out[v["key"]] = rec
        time.sleep(1.0)
    # Comets: weekly, +/- 1 year at 1 d.
    for c in (lists.get("comets") or {}).get("kept", []):
        rec = old.get(c["key"])
        if rec and not force and age_days(rec.get("fetched", "")) < 7:
            out[c["key"]] = rec
            continue
        a, b = now.replace(hour=0) - dt.timedelta(days=365), now.replace(hour=0) + dt.timedelta(days=365)
        try:
            t0, rows = horizons_try(c["cmd"], a, b, "500@10", "1 d", 86400000)
            out[c["key"]] = path_rec(c["key"], c["cmd"], t0, 86400000, [r[:3] for r in rows], "500@10", 100)
            changed = True
        except Exception as e:
            failed.append(c["key"])
            log.error("%s path: %s", c["key"], e)
            if rec:
                out[c["key"]] = rec
        time.sleep(1.0)
    # Flybys within 3 days: from the live 10 min rows (same request).
    live = (load(LIVE_FILE) or {}).get("records", {})
    for f, t in flybys_near(lists, utc_now()):
        r = live.get(f["key"])
        if r and r.get("center") == "@399":
            rows = r["rows"]
            k = min(range(len(rows)), key=lambda j: rows[j][0] ** 2 + rows[j][1] ** 2 + rows[j][2] ** 2)
            p = rows[k]
            ev = {"kind": "closest", "name": "closest approach", "t": r["t0"] + k * r["stepMs"],
                  "date": dt.datetime.fromtimestamp((r["t0"] + k * r["stepMs"]) / 1000, dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
                  "distKm": round(math.sqrt(p[0] ** 2 + p[1] ** 2 + p[2] ** 2)), "p": [round(v, 1) for v in p[:3]]}
            out[f["key"]] = path_rec(f["key"], r["cmd"], r["t0"], r["stepMs"], rows, "500@399", 1, {"events": [ev]})
            changed = True
    if changed or set(out) != set(old):
        save(PATHS_FILE, {"generated": iso(utc_now()), "source": "JPL Horizons API, ICRF geometric positions round each path's centre; d = delta-encoded integers in unit km",
                          "craft": out})
        log.info("wrote %s: %d paths", PATHS_FILE, len(out))
    return 1 if failed else 0


# ---- belts ------------------------------------------------------------------
BELT_GROUPS = [
    ("mba", "Main belt", {"sb-class": "MBA", "sb-ns": "n", "sb-cdata": json.dumps({"AND": ["H|LT|14"]}, separators=(",", ":"))}),
    ("tjn", "Jupiter Trojans", {"sb-class": "TJN", "sb-ns": "n", "sb-cdata": json.dumps({"AND": ["H|LT|14"]}, separators=(",", ":"))}),
    ("tno", "Kuiper belt and beyond", {"sb-class": "TNO"}),
]


def fetch_belts(force):
    if not force and os.path.exists(BELTS_BIN) and file_age_h(BELTS_META) < 30 * 24:
        log.info("belts: %.1f days old, nothing to do", file_age_h(BELTS_META) / 24)
        return 0
    now = utc_now()
    jd0 = math.floor(jd_of(now) - 0.5) + 0.5   # 0h TDB-ish of today: the common epoch
    groups, blob, kirk = [], bytearray(), None
    for key, name, params in BELT_GROUPS:
        fields, rows = sbdb_query(dict(params, fields="full_name,a,e,i,om,w,ma,epoch,H"), "belt " + key)
        F = {f: k for k, f in enumerate(fields)}
        n_ok = 0
        part = bytearray()
        avals = []
        for r in rows:
            try:
                a, e = float(r[F["a"]]), float(r[F["e"]])
                i, om, w, ma, ep = (float(r[F[k]]) for k in ("i", "om", "w", "ma", "epoch"))
            except (TypeError, ValueError):
                continue
            if not (a > 0) or e >= 1:
                continue
            H = float(r[F["H"]]) if r[F["H"]] not in (None, "") else 99.0
            M = (ma + GAUSS_DEG / a ** 1.5 * (jd0 - ep)) % 360
            part += struct.pack("<7f", a, e, i, om, w, M, H)
            avals.append(a)
            n_ok += 1
        groups.append({"key": key, "name": name, "count": n_ok, "query_count": len(rows), "offset": len(blob) // 28})
        blob += part
        log.info("belt %s: %d rows, %d kept", key, len(rows), n_ok)
        print(f"belt {key} ({name}): {len(rows)} from SBDB, {n_ok} drawn")
        if key == "mba":
            kirk = avals
        time.sleep(1.0)
    if kirk:
        # Kirkwood gaps: a histogram of the main belt's semi-major axes.
        lo, hi, w = 2.0, 3.5, 0.025
        bins = [0] * int(round((hi - lo) / w))
        for a in kirk:
            k = int((a - lo) / w)
            if 0 <= k < len(bins):
                bins[k] += 1
        top = max(bins)
        print("main-belt semi-major axes (AU), 0.025 AU bins:")
        for k, n in enumerate(bins):
            a = lo + k * w
            mark = "  <- Kirkwood gap" if any(abs(a + w / 2 - g) < 0.03 for g in (2.50, 2.82, 2.95)) else ""
            print(f"  {a:5.3f} {n:5d} {'#' * int(60 * n / top)}{mark}")
    with open(BELTS_BIN + ".tmp", "wb") as f:
        f.write(blob)
    os.replace(BELTS_BIN + ".tmp", BELTS_BIN)
    save(BELTS_META, {"generated": iso(now), "source": "NASA/JPL SBDB Query API: osculating elements (heliocentric ecliptic J2000), mean anomaly carried to epochJD by n = 0.9856076686 / a^1.5 deg/day",
                      "epochJD": jd0, "record": ["a_au", "e", "i_deg", "node_deg", "peri_deg", "M_deg", "H"], "bytesPerRecord": 28,
                      "groups": groups})
    log.info("wrote %s: %d objects", BELTS_BIN, len(blob) // 28)
    return 0


def run(horizons_vectors, logger, argv=()):
    global hv, log
    hv, log = horizons_vectors, logger
    forced = set()
    for a in argv:
        if a == "--force":
            forced |= {"sblists", "sblive", "sbpaths", "sborbits", "belts"}
        elif a.startswith("--force="):
            forced |= {s.strip().lower() for s in a.split("=", 1)[1].split(",")}
    try:
        with open(CONFIG, encoding="utf-8") as f:
            cfg = json.load(f)
    except Exception as e:
        log.error("small bodies: cannot read %s: %s", CONFIG, e)
        return 1
    showers = (load(SHOWERS) or {}).get("showers", [])
    rc = 0
    for name, fn in (("sblists", lambda f: fetch_lists(f)), ("belts", lambda f: fetch_belts(f))):
        try:
            rc |= fn(name in forced)
        except Exception:
            log.exception("small bodies %s failed", name)
            rc = 1
    lists = load(LISTS_FILE) or {}
    orbits = {}
    try:
        r, orbits = fetch_orbits(cfg, showers, "sborbits" in forced)
        rc |= r
    except Exception:
        log.exception("small bodies orbits failed")
        rc = 1
    for name, fn in (("sblive", lambda f: fetch_live(cfg, lists, f)), ("sbpaths", lambda f: fetch_paths(cfg, lists, orbits, f))):
        try:
            rc |= fn(name in forced)
        except Exception:
            log.exception("small bodies %s failed", name)
            rc = 1
    return rc
