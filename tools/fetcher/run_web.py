"""The website's data run (GitHub Actions, about every 30 minutes).

JPL Horizons and the JPL small-body APIs send no CORS header, so a web page
cannot ask them itself. This runs the wallpaper's own fetchers against the
site's docs/ folder (RTE_PROJECT), so docs/data/ gets the same files the
wallpaper's local fetcher makes. Each cache keeps its own freshness rule
(most daily; Hubble under an hour), so most runs change little or nothing.
Standard library only. Exit code 1 if any part failed (the rest still run).
"""
import logging
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
os.environ.setdefault("RTE_PROJECT", os.path.join(HERE, "..", "..", "docs"))

import fetch_saturn as fs  # noqa: E402

fs.setup_log()
fs.log.addHandler(logging.StreamHandler(sys.stdout))
rc = 0
for name in fs.SYSTEMS:
    try:
        rc |= fs.fetch_system(name, False) or 0
    except Exception:
        fs.log.exception("%s failed", name)
        rc = 1
try:
    import fetch_spacecraft
    rc |= fetch_spacecraft.run(fs.horizons_vectors, fs.log, []) or 0
except Exception:
    fs.log.exception("spacecraft failed")
    rc = 1
try:
    import fetch_smallbodies
    rc |= fetch_smallbodies.run(fs.horizons_vectors, fs.log, []) or 0
except Exception:
    fs.log.exception("small bodies failed")
    rc = 1
# The Sun: Helioviewer frames (last 6 h), HEK flare locations and the NSO
# GONG magnetogram, as the wallpaper's own sun task makes them. Without this
# docs/data/sun/ only ever held the copy made at build time.
try:
    import fetch_sun
    fetch_sun.log.addHandler(logging.StreamHandler(sys.stdout))
    rc |= fetch_sun.main() or 0
except Exception:
    fs.log.exception("sun failed")
    rc = 1
# Snow and sea ice, the week's volcanoes, and Webb's newest photos.
try:
    import fetch_earthdata
    rc |= fetch_earthdata.run([], fs.log) or 0
except Exception:
    fs.log.exception("earth data failed")
    rc = 1
try:
    import webb_gallery
    rc |= webb_gallery.run() or 0
except Exception:
    fs.log.exception("webb gallery failed")
    rc = 1
sys.exit(1 if rc else 0)
