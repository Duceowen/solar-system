"""Sets each data file's modified time to when its data was made.

The fetchers decide what is stale by file age. A fresh git checkout gives
every file the checkout's time, which would make week-old data look new, so
before a run each JSON file gets the time in its own "generated" field (the
binary belts.bin follows belts.json). Files without one are left alone.
"""
import datetime as dt
import json
import os
import sys

folder = sys.argv[1] if len(sys.argv) > 1 else "docs/data"
times = {}
for name in sorted(os.listdir(folder)):
    if not name.endswith(".json"):
        continue
    path = os.path.join(folder, name)
    try:
        with open(path, encoding="utf-8") as f:
            g = json.load(f).get("generated")
        t = dt.datetime.fromisoformat(str(g).replace("Z", "+00:00")).timestamp()
    except Exception:
        continue
    os.utime(path, (t, t))
    times[name] = t
    print(f"{name}: {g}")
if "belts.json" in times and os.path.exists(os.path.join(folder, "belts.bin")):
    t = times["belts.json"]
    os.utime(os.path.join(folder, "belts.bin"), (t, t))
