# Real-Time Solar System

A live 3D model of the Sun, planets, moons, spacecraft, comets and the Earth's
weather, placed where they really are right now, from public NASA, NOAA, USGS
and JPL data. Free for classrooms.

- **Website:** https://duceowen.github.io/solar-system/
- **Workshop Page* https://steamcommunity.com/sharedfiles/filedetails/?id=3856432234
- **Windows app (for classrooms, works offline):** see
  [Releases](https://github.com/Duceowen/solar-system/releases). Unsigned:
  Windows may say "Windows protected your PC"; click More info, then Run anyway.
- **Wallpaper Engine:** the same model as an animated desktop wallpaper on the
  Steam Workshop.

## What's here

- `docs/`: the website (plain HTML and JavaScript; no build step).
- `docs/data/`: data a browser can't fetch itself (JPL Horizons and the JPL
  small-body APIs send no CORS header). The **Update website data** workflow
  refreshes it about every 30 minutes and publishes the site. The data is kept
  in the Actions cache, not committed, so this repository stays small; the copy
  in the repository is only the starting point.
- `tools/fetcher/`: the fetchers that workflow runs (Python, standard library
  only).

The 360-degree map of the Sun comes from
[sun-map](https://github.com/Duceowen/sun-map), which has its own daily job.

## Credits

Every picture and data source is listed in `docs/CREDITS.md` and in the app's
Credits panel.
