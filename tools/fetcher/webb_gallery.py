"""Webb's latest photos for the wallpaper's Webb info panel.

Reads the ESA/Webb images feed (RSS, newest first), keeps real photos only and
caches the newest 5 with their own credit lines:

  data/webb-gallery.json  {"generated": ISO UTC, "source": ..., "license": ...,
                           "items": [{"title", "date", "credit", "link", "file"}]}
  data/webb-gallery/<id>.jpg   the feed's "screen" size image (about 1280 px)

Kept: items whose page says "Type: Observation", that are not in the Graphics,
Illustrations, Artwork or Charts categories, and whose title and image
description name no spectrum, chart, diagram, graphic, infographic, artist's
impression, illustration and the like. One image per release (the newest), so
three crops of the same picture don't fill the gallery. An item whose page has
no credit line is skipped. The credit is copied as written on the page.

Runs at most once a day (the cache is left alone while it is younger than
20 h; --force refetches). Called from fetch_saturn.py's main(); can also be run
on its own. Standard library only.
"""
import datetime as dt
import email.utils
import html
import json
import logging
import os
import re
import sys
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET

PROJECT = os.environ.get("RTE_PROJECT", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "docs"))
OUT_JSON = os.path.join(PROJECT, "data", "webb-gallery.json")
OUT_DIR = os.path.join(PROJECT, "data", "webb-gallery")
FEED = "https://feeds.feedburner.com/esawebb/images/"
WANT = 5
MAX_AGE_H = 20
UA = "Mozilla/5.0 (compatible; realtime-earth-wallpaper/1.0)"
LICENSE = "ESA/Webb, CC BY 4.0 (https://esawebb.org/copyright/)"

log = logging.getLogger("saturn")

# Not photos: words in a title or image description that mark a graph,
# a drawing or a page layout.
BAD_WORDS = re.compile(
    r"spectr(um|a|al\b|oscop)|\bchart|diagram|graphic|infographic|\bgraph\b|\bgraphs\b|\bplot\b|light curve|"
    r"artist|impression|illustrat|\bconcept\b|animation|render|calendar|cover page|poster|compass|"
    r"annotated|\blogo\b|timeline|infograph|comparison|\bscale\b|model of|simulation|transmission",
    re.I)
BAD_CATEGORIES = re.compile(r"/category/(graphics|illustrations|artwork|charts|announcements)/", re.I)


def get(url, timeout=60, limit=8 << 20):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    last = None
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                ctype = r.headers.get("Content-Type", "")
                data = r.read(limit + 1)
                if len(data) > limit:
                    raise ValueError("response too large: " + url)
                return data, ctype
        except urllib.error.HTTPError as e:
            last = e
            if e.code not in (429, 500, 502, 503, 504):
                raise
        except (urllib.error.URLError, TimeoutError) as e:
            last = e
        time.sleep(5 * (attempt + 1))
    raise last


def text_of(fragment):
    """HTML fragment -> plain text, tags removed, entities decoded, spaces tidied."""
    s = re.sub(r"(?i)<br\s*/?>|</p>\s*<p[^>]*>", " ", fragment)
    s = re.sub(r"<[^>]+>", "", s)
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def image_description(desc_html):
    m = re.search(r"\[\s*(?:<[^>]+>\s*)*Image\s+description(.*?)\]", desc_html, re.I | re.S)
    return text_of(m.group(1)) if m else ""


def page_info(link):
    page, _ = get(link, limit=4 << 20)
    page = page.decode("utf-8", "replace")
    rows = {}
    for m in re.finditer(r'(?s)<th scope="row">\s*([^<]+?)\s*:?\s*</th>\s*<td[^>]*>(.*?)</td>', page):
        rows[m.group(1).strip().rstrip(":").lower()] = m.group(2)
    cm = re.search(r'(?s)<div class="credit">(.*?)</div>', page)
    credit = text_of(cm.group(1)) if cm else ""
    return {
        "type": text_of(rows.get("type", "")),
        "category": rows.get("category", ""),
        "credit": credit,
    }


def fresh():
    try:
        with open(OUT_JSON, encoding="utf-8") as f:
            doc = json.load(f)
        g = dt.datetime.fromisoformat(doc["generated"].replace("Z", "+00:00"))
        age = (dt.datetime.now(dt.timezone.utc) - g).total_seconds() / 3600
        files_ok = all(os.path.isfile(os.path.join(PROJECT, "data", it["file"])) for it in doc.get("items", []))
        return age < MAX_AGE_H and files_ok and len(doc.get("items", [])) >= WANT
    except Exception:
        return False


def run(force=False):
    if not force and fresh():
        log.info("webb gallery: fresh, skipped")
        return 0
    raw, _ = get(FEED, limit=4 << 20)
    root = ET.fromstring(raw)
    items = root.findall("./channel/item")
    kept, seen_release = [], set()
    for it in items:  # the feed is newest first
        if len(kept) >= WANT:
            break
        title = (it.findtext("title") or "").strip()
        link = (it.findtext("link") or "").strip()
        desc = it.findtext("description") or ""
        enc = it.find("enclosure")
        url = enc.get("url") if enc is not None else ""
        m = re.match(r"https://esawebb\.org/images/([A-Za-z0-9-]+)/?$", link)
        if not m or not url.startswith("https://cdn.esawebb.org/archives/images/screen/"):
            log.info("webb gallery: skip (unexpected link) %r", title)
            continue
        iid = m.group(1)
        release = re.sub(r"[a-z]$", "", iid) if re.search(r"\d[a-z]$", iid) else iid
        if release in seen_release:
            log.info("webb gallery: skip (same release as a newer image) %s", iid)
            continue
        if BAD_WORDS.search(title) or BAD_WORDS.search(image_description(desc)):
            log.info("webb gallery: skip (not a photo, by its words) %s %r", iid, title)
            continue
        try:
            info = page_info(link)
        except Exception as e:
            log.warning("webb gallery: page %s failed: %s", link, e)
            continue
        if info["type"].lower() != "observation" or BAD_CATEGORIES.search(info["category"]):
            log.info("webb gallery: skip (type %r) %s %r", info["type"], iid, title)
            continue
        if not info["credit"]:
            log.info("webb gallery: skip (no credit line) %s", iid)
            continue
        if BAD_WORDS.search(info["credit"].split(":")[0]) and ":" in info["credit"]:
            # "Illustration: ..." style credits mark a drawing.
            log.info("webb gallery: skip (credit names an illustration) %s", iid)
            continue
        try:
            pub = email.utils.parsedate_to_datetime(it.findtext("pubDate") or "")
            date = pub.astimezone(dt.timezone.utc).date().isoformat()
        except Exception:
            date = ""
        kept.append({"id": iid, "release": release, "title": title, "date": date,
                     "credit": info["credit"], "link": link, "url": url})
        seen_release.add(release)
    if not kept:
        log.warning("webb gallery: nothing usable in the feed; cache left as it was")
        return 1
    os.makedirs(OUT_DIR, exist_ok=True)
    out = []
    for k in kept:
        name = k["id"] + ".jpg"
        path = os.path.join(OUT_DIR, name)
        if not os.path.isfile(path):
            data, ctype = get(k["url"], limit=6 << 20)
            if not data.startswith(b"\xff\xd8") or "image" not in ctype:
                log.warning("webb gallery: %s is not a JPEG (%s); skipped", k["url"], ctype)
                continue
            with open(path + ".tmp", "wb") as f:
                f.write(data)
            os.replace(path + ".tmp", path)
        out.append({"title": k["title"], "date": k["date"], "credit": k["credit"],
                    "link": k["link"], "file": "webb-gallery/" + name})
    doc = {
        "generated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": FEED,
        "license": LICENSE,
        "items": out,
    }
    tmp = OUT_JSON + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    os.replace(tmp, OUT_JSON)
    # Old images go once the new list is safely written.
    keep = {os.path.basename(o["file"]) for o in out}
    for fn in os.listdir(OUT_DIR):
        if fn not in keep:
            try:
                os.remove(os.path.join(OUT_DIR, fn))
            except OSError:
                pass
    log.info("webb gallery: wrote %d items: %s", len(out), ", ".join(o["file"] for o in out))
    return 0 if len(out) >= WANT else 1


if __name__ == "__main__":
    log.addHandler(logging.StreamHandler(sys.stderr))
    log.setLevel(logging.INFO)
    sys.exit(run("--force" in sys.argv[1:]))
