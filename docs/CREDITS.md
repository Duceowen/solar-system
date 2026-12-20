# Credits

The project code is MIT licensed. See `LICENSE`. Data files and imagery keep their own terms, listed here. Nothing in the default wallpaper is under a non-commercial or share-alike license except the star-catalog file, which stays under CC BY-SA 4.0 and is separate from the code.

## Code libraries

- [three.js](https://github.com/mrdoob/three.js) — MIT. Bundled into `wallpaper/js/app.js`.
- [astronomy-engine](https://github.com/cosinekitty/astronomy) by Don Cross — MIT. Bundled into `wallpaper/js/app.js`. Used for the Sun, Moon, planets, sidereal time, eclipses, seasons, and the tidal geometry.
- [jsfive](https://github.com/usnistgov/jsfive) (NIST) — public domain, based on [pyfive](https://github.com/jjhelmus/pyfive) by Jonathan J. Helmus (BSD). `js/vendor/hdf5.js`, notice in `js/vendor/jsfive-LICENSE.txt`. Reads the NOAA cloud and lightning files inside the wallpaper.

## Imagery bundled in the wallpaper

- `textures/earth-day.jpg` — NASA Blue Marble shaded relief with bathymetry, via NASA GIBS `BlueMarble_ShadedRelief_Bathymetry`, public domain. 4096×2048.
- `textures/earth-night.jpg` — NASA Black Marble (VIIRS), via NASA GIBS `VIIRS_Black_Marble`, public domain. 4096×2048.
- `textures/earth-normal.jpg` — surface normals from NOAA ETOPO1 ice-surface elevation (public domain), 4096×2048.
- `textures/earth-specular.jpg` — ocean mask derived from the Blue Marble image above, public domain.
- `textures/moon-color.jpg` — NASA Scientific Visualization Studio [CGI Moon Kit](https://svs.gsfc.nasa.gov/4720) (Ernie Wright), LRO LROC color mosaic, public domain. Resized to 4096×2048.
- `textures/moon-normal.jpg` — derived from the same kit's LRO LOLA elevation map (`ldem_4`), public domain. A 1440×720 relief normal map with slopes exaggerated 3×.
- The Moon's orientation follows the IAU WGCCRE 2009 rotation model for the Moon.
- Optional `earth-day-8k.jpg`, `earth-night-8k.jpg`, and `earth-*-16k.jpg` in the same folder are used automatically on High and Ultra when you add them. They are not in the default package.
- `textures/earth-day.jpg` is the offline fallback. Online, the day side uses the cloud-free NASA Blue Marble Next Generation, downloaded once a month and kept in the wallpaper's local storage.

## Star catalog

- `wallpaper/data/stars.json` — positions, magnitudes, and B−V colors are Hipparcos values as compiled in the HYG database by David Nash, **CC BY-SA 4.0**. This file remains under CC BY-SA 4.0. Share it with that license and with attribution.
- Proper names in that file are from the [IAU Catalog of Star Names](https://www.iau.org/public/themes/naming_stars/), Creative Commons Attribution (IAU).
- Constellation lines are the traditional stick figures, with endpoints matched to those stars.

## Runtime data, not bundled

All of these are fetched by the wallpaper itself; nothing is hosted for it and no separate program is needed. None require an API key. Confirmed from this environment on 14 December 2026 unless noted.

| Source | What it is | Terms | Used by |
| --- | --- | --- | --- |
| NASA GIBS WMS `BlueMarble_NextGeneration` | Cloud-free day surface, 8192×4096, fetched monthly | Public domain. CORS `*` | Day side |
| NASA GIBS WMS `VIIRS_Black_Marble` | Night lights detail when zoomed in | Public domain. CORS `*` | Zoom detail |
| NASA GIBS WMS `GOES-East_ABI_Band13_Clean_Infrared` and `GOES-West_ABI_Band13_Clean_Infrared` | Longwave infrared, equirectangular, transparent outside the disk | Public domain. CORS `*` | Sharpens the cloud layer over the Americas |
| NASA Moon Trek WMTS `LRO_WAC_Mosaic_Global_303ppd_v02` (trek.nasa.gov) | LRO Wide Angle Camera global mosaic, about 100 m per pixel | Public domain (NASA/GSFC/ASU). CORS `*` | Moon close-ups, only when zoomed in on the Moon |
| NASA Mercury Trek WMTS `Mercury_MESSENGER_MDIS_Basemap_BDR_Mosaic_Global_166m` and `..._EnhancedColor_Mosaic_Global_665m` (trek.nasa.gov) | MESSENGER MDIS global mosaics: monochrome at 166 m per pixel, and enhanced colour | Public domain (NASA/JHU APL/Carnegie Institution of Washington). CORS `*` | Mercury focus only |
| NASA Venus Trek WMTS `Venus_Magellan_LeftLook_mosaic_global_75m` (trek.nasa.gov) | Magellan synthetic-aperture radar global mosaic, 75 m per pixel | Public domain (NASA/JPL). CORS `*` | Venus focus, "Radar surface" view only |
| NASA Mars Trek WMTS `Mars_Viking_MDIM21_ClrMosaic_global_232m` (trek.nasa.gov) | Viking MDIM 2.1 colour mosaic: the Mars globe (built from level-3 tiles, 4096 x 2048) and the "Viking colour" close-ups | Public domain (NASA/JPL/USGS). CORS `*` | Mars focus |
| NASA Mars Trek WMTS `Mars_MGS_MOLA_ClrShade_merge_global_463m` (trek.nasa.gov) | MGS MOLA colour-shaded elevation, 463 m per pixel | Public domain (NASA/JPL/GSFC). CORS `*` | Mars focus, "Topography" view only |
| NASA PIA07782 (`assets.science.nasa.gov`), Cassini global map of Jupiter, 3601 x 1801 | Jupiter's globe, turned so the Great Red Spot sits at its current System II longitude | Public domain (NASA/JPL/Space Science Institute). CORS `*` | Jupiter focus |
| NASA Trek WMTS for Io (`Io_GalileoSSI_Voyager_Global_Mosaic_ClrMerge_1km`), Europa (`20150218_europa_global_map_20000x10000`, `Europa_Voyager_GalileoSSI_global_mosaic_500m`), Ganymede (`Ganymede_Voyager_GalileoSSI_Global_ClrMosaic_1435m`, `Ganymede_global_equi_000_359m_Juno`), Callisto (`Callisto_Voyager_GalileoSSI_global_mosaic_1km`) | Galileo, Voyager and Juno global mosaics of the Galilean moons (USGS Astrogeology) | Public domain (NASA/JPL/USGS; Juno: NASA/JPL-Caltech/SwRI/MSSS). CORS `*` | Jupiter-system focus |
| Great Red Spot longitude: Sky & Telescope / JUPOS drift (91° System II on 2026-06-01, 1.75°/month); Galilean moon positions: IAU WGCCRE 2015 rotation, Meeus *Astronomical Algorithms* ch. 43–44 terms, offsets fitted to JPL Horizons | Facts and published formulas, no data copied | — | Jupiter system |
| MRO CTX global mosaic, Esri `astro.arcgis.com/arcgis/rest/services/OnMars/CTX/MapServer` (listed by Mars Trek as `CTX_beta01_uncontrolled_5m_Caltech`) | Context Camera global mosaic, 5 m per pixel, shown in grey tinted with the Viking colour | NASA/JPL/MSSS data (public domain); mosaic by the Caltech Bruce Murray Laboratory (Dickson et al. 2023), served by Esri. Credit "NASA/JPL/MSSS/Caltech Murray Lab/Esri". CORS `*` | Mars focus, "Colour + CTX 5 m" view |
| Planet maps `textures/planet-*.jpg`, `planet-saturn-ring.png` | Solar System Scope textures (solarsystemscope.com), based on NASA mission data; resized to 1024 px | CC BY 4.0, credit "Solar System Scope" | Planet globes. Rotation from the IAU WGCCRE 2015 models |
| Saturn maps `textures/saturn/saturn-2k.jpg`, `saturn-8k.jpg` (the "8k" download is 4096 x 2048) | Solar System Scope Saturn texture, colours tuned to Cassini photos | CC BY 4.0, credit "Solar System Scope" | Saturn focus |
| Saturn ring strips `textures/saturn/ring-2k.png`, `ring-8k.png` (rows averaged to 4 px high) | Solar System Scope ring texture with alpha; placed so the Cassini Division falls at 118,018–120,446 km (PDS Rings Node radii) | CC BY 4.0, credit "Solar System Scope" | Saturn's rings and their shadow on the planet |
| Mimas `textures/saturn/mimas-*.jpg` | Cassini 2017 global map (PIA17214) | NASA/JPL-Caltech/Space Science Institute | Mimas focus |
| Enceladus, Tethys, Dione, Iapetus `textures/saturn/*-*.jpg` | Cassini (Dione and Iapetus with Voyager) global mosaics, USGS Astrogeology (planetarymaps.usgs.gov) | Public domain (NASA/JPL/USGS) | Saturn-moon focus |
| Rhea `textures/saturn/rhea-*.jpg` | Cassini 2012 global map (PIA14928) | NASA/JPL-Caltech/Space Science Institute | Rhea focus |
| Titan `textures/saturn/titan-ir-*.jpg` | Cassini ISS global mosaic (near-infrared), USGS Astrogeology | Public domain (NASA/JPL/USGS) | Titan, "Infrared surface" view only (the default look is the haze) |
| Phoebe `textures/saturn/phoebe-*.jpg` | Cassini 2005 global map (PIA07775) | NASA/JPL/Space Science Institute | Phoebe focus |
| Uranus and Neptune `textures/uranus/uranus-*.jpg`, `textures/neptune/neptune-*.jpg` | Hubble OPAL global maps, 2026 (Uranus cycle 34, Neptune cycle 33), reprojected; unseen latitudes filled with the nearest seen band's average; clouds moved by measured zonal winds | "NASA/ESA HST, OPAL program (PI: A. Simon), doi 10.17909/T9G593", CC BY 4.0 | Uranus and Neptune focus, "Hubble colour" view |
| Webb views `textures/uranus/webb-2k.jpg`, `textures/neptune/webb-2k.jpg` | JWST NIRCam images weic2332a (Uranus) and weic2214a (Neptune, 2022-07-12): brightness by latitude wrapped round the globe, one-off features only where Webb looked | "NASA, ESA, CSA, STScI", CC BY 4.0; reprojected and wrapped onto a globe | "Webb infrared" view |
| Triton `textures/neptune/triton-*.jpg` | Voyager 2 global colour mosaic (USGS Astrogeology); unphotographed parts a plain average colour | NASA/JPL, Paul Schenk (LPI), USGS Astrogeology; public domain | Triton focus |
| Miranda, Ariel, Umbriel, Titania, Oberon `textures/uranus/*-*.jpg` | Voyager 2 mosaics (southern hemispheres only), via NASA 3D Resources (Ariel from the zip on its page); unmapped parts a plain grey | USGS/Tammy Becker & JPL/Caltech | Uranian moon focus |
| Spacecraft models `models/voyager.scm`, `parker.scm`, `webb.scm`, `hubble.scm` | NASA 3D Resources (github.com/nasa/NASA-3D-Resources, "3D Models": Voyager Probe (A), Parker Solar Probe, James Webb Space Telescope (B), Hubble Space Telescope (A)); converted to a compact format, Webb lightly simplified, real size in metres | Free to use, without copyright; credit NASA (NASA media guidelines; no endorsement implied, no NASA logo used) | Spacecraft close-ups |
| Spacecraft model `models/juno.scm` | Juno.glb (assets.science.nasa.gov) | NASA Visualization Technology Applications and Development (VTAD); converted, textures reduced | Juno close-up |
| Webb's latest photos `data/webb-gallery/*.jpg`, `data/webb-gallery.json` (daily, by the local fetcher, from the ESA/Webb images feed) | The 5 newest Webb observations (no spectra, charts, diagrams or artwork), "screen" size | Each image's own credit line from its esawebb.org page, shown next to it; ESA/Webb, CC BY 4.0 (esawebb.org/copyright) | Webb info panel |
| Neptune dark-spot reference | Voyager 2 photos PIA01492, PIA01142 (look of dark spots and companion clouds; not used as textures) | NASA/JPL, public domain | — |
| Uranus and Neptune rings | PDS Rings Node ring tables (pds-rings.seti.org); Adams ring arcs: Souami et al. 2022 (arXiv 2110.12669) | Public data | Narrow rings drawn from radius and width |
| Uranus and Neptune moon positions `data/uranus-ephem.json`, `data/neptune-ephem.json`, `data/uranus_moons.json`, `data/neptune_moons.json` | JPL Horizons state vectors; JPL mean elements (ssd.jpl.nasa.gov/sats/elem/sep.html) with offsets fitted to Horizons; Triton's spin from NAIF pck00011; sizes from NASA NSSDC | Public facts and data (NASA/JPL, NASA NSSDC) | Uranus's and Neptune's moons and the "Outer moons" setting |
| Saturn moon positions `data/saturn-ephem.json` (daily, by the local fetcher) and `data/saturn_moons.json` | JPL Horizons state vectors (ssd.jpl.nasa.gov/api/horizons.api); JPL mean elements and Laplace planes (ssd.jpl.nasa.gov/sats/elem/sep.html), with offsets fitted to Horizons for 2026-12 to 2028-12; sizes from NASA NSSDC | Public facts and data (NASA/JPL, NASA NSSDC) | Saturn's moons and the "Outer moons" setting |
| NOAA SWPC Sun imagery (`products/animations/suvi-primary-304/171/131`, `sdo-hmii`) | GOES-19 SUVI ultraviolet composites; SDO HMI visible-light intensitygram (NASA) | Public domain (NOAA / NASA). CORS `*` | Sun focus: the live disc, prominences and flares |
| 360° Sun map (`duceowen.github.io/sun-map`), built daily from NASA SDO browse images (AIA 304/171/131 Å, HMI intensitygram) | Far side of the Sun from the last 27 days of SDO images, turned forward with differential rotation | Courtesy of NASA/SDO and the AIA and HMI science teams; free to use with credit. CORS `*` (GitHub Pages) | Sun focus: the side no spacecraft sees now |
| NOAA SWPC `solar_regions.json`, GOES `xrays-6-hour.json`, `xray-flares-7-day.json` | Numbered active regions; live X-ray flux and flares | Public domain (NOAA). CORS `*` | Sun focus labels |
| SDO images of the Sun `data/sun/frames/*` (every 15 min, by the local fetcher `fetch_sun.py`, from the Helioviewer.org API: getClosestImage, takeScreenshot, getJP2Header) | AIA 304/171/131 Å and HMI visible-light / magnetogram, last 6 hours at 12-minute steps, 1024 px at 2.9″/px; fallback: SDO quick-look `latest_1024_*.jpg` | Courtesy of NASA/SDO and the AIA, EVE, and HMI science teams (SDO data rules: not copyrighted, education use encouraged), via Helioviewer.org. No CORS header, so fetched by the local fetcher | Sun focus: filter views as a disc "as seen from Earth" |
| GONG synoptic magnetogram `data/sun/gong.fits` (hourly, by the local fetcher, newest `mrzqs` from gong2.nso.edu) | 360×180 Carrington map of the radial field, sine-latitude grid | Magnetic field maps: NSO/GONG, NSO Integrated Synoptic Program (NSF). Field lines are a PFSS model computed by this wallpaper. No CORS header, so fetched by the local fetcher | Sun focus: "Magnetic field" view and its field lines |
| Flare locations `data/sun/hek.json` (by the local fetcher, from the Helioviewer events API) | Heliophysics Events Knowledgebase flare reports (SSW Latest Events, Flare Detective) | Flare locations: Heliophysics Events Knowledgebase (SSW Latest Events / Flare Detective), via Helioviewer.org; flare times and classes: NOAA GOES | Sun focus: flare glow and flare boxes |
| NASA CCMC DONKI `kauai.ccmc.gsfc.nasa.gov/DONKI/WS/get/CME`, `IPS?location=Earth`, `FLR` (every 3 hours, from the wallpaper) | CMEs with their most accurate analysis and newest ENLIL run, shocks at Earth, flare locations | Solar storms and flare reports: NASA Community Coordinated Modeling Center, DONKI (experimental research information; NOAA SWPC issues official forecasts). CORS `*` | CME clouds, storm notes on the Earth, Mars and spacecraft panels |
| DSN Now `eyes.nasa.gov/dsn/data/dsn.xml` (every minute) and `config.xml` (daily), from the wallpaper | Which dishes are in contact with which spacecraft, data rates, up/down | Deep Space Network: NASA/JPL, DSN Now. CORS `*` | Beams from the Earth to spacecraft, the Moon and Mars |
| NOAA SWPC `ovation_aurora_latest.json` | 1° aurora grid | Public domain. CORS `*` | Aurora |
| NOAA SWPC `planetary_k_index_1m.json` and `noaa-planetary-k-index-forecast.json` | Kp and the 3-day forecast | Public domain. CORS `*` | Kp readout and storm events |
| NOAA GMGSI longwave infrared on `s3://noaa-gmgsi-pds` (`GMGSI_LW/.../GLOBCOMPLIR_*.nc`) | Hourly global cloud mosaic from GOES-East, GOES-West, Himawari-9, and Meteosat-9/10. NetCDF, about 8 km, ±73° latitude | Public domain (NOAA/NESDIS). Bucket CORS allows GET. Decoded in a Web Worker with jsfive | Cloud layer |
| NOAA GOES-19 and GOES-18 GLM L2 LCFA on `noaa-goes19` / `noaa-goes18` (AWS) | Lightning flash latitudes and longitudes | Public domain. Bucket CORS allows GET. Files are HDF5, decoded with jsfive | Lightning |
| Open-Meteo geocoding and forecast (`cloud_cover`, 500 hPa wind) | Place search and coarse cloud / wind fill | [CC BY 4.0](https://open-meteo.com/en/license) | Wallpaper |
| geojs.io and ipwho.is | IP geolocation | Their public endpoints, no key | Wallpaper |
| Zippopotam.us | Postal codes | Public endpoint, no key | Wallpaper |
| NOAA CO-OPS datagetter and station list | US tide predictions | Public domain | Wallpaper, when zoomed near a US coast |
| RainViewer public radar tiles | Optional precipitation tint, off by default | Their public API, attribution required. CORS `*` | Wallpaper, only if the property is on |

## Not used

- EOX Sentinel-2 cloudless is CC BY-NC-SA. It is not in this project.
- TPXO and FES tide grids need registration and are not redistributed. The ocean overlay is the equilibrium tide computed from the Moon and the Sun, not a hydrodynamic model.
- Blitzortung.org is not included. Their data policy does not clearly allow redistribution in a public app.
- EUMETSAT and the Himawari download site are not fetched directly. Both are already inside the NOAA GMGSI mosaic.
- CIRA/RAMMB SLIDER GeoColor is left out. Its tiles are separate full-disk satellite views, not a global latitude/longitude mosaic, and the site does not grant a license to redistribute the imagery in a public app.
- Daily polar-orbit true color (VIIRS, MODIS) and GOES GeoColor are no longer used for the day side. Their swaths are taken hours apart and carry their own clouds, which showed as seams and doubled clouds under the live cloud layer.
- The annotated JPEGs on `cdn.star.nesdis.noaa.gov` (GeoColor, band 13, GLM FED) include country borders and captions, so they are not used as globe textures. GIBS serves the same satellites without those drawings. GOES-16 on that CDN was a byte-for-byte copy of GOES-19.

| Solar weather panel (GOES X-ray flux and flares, solar wind, alerts) | NOAA Space Weather Prediction Center, services.swpc.noaa.gov | U.S. Government work, public domain |

| Jupiter's smaller moons (Metis, Adrastea, Amalthea, Thebe, Himalia, Elara, Pasiphae, Carme, Ananke, Sinope) | Orbits fitted to NASA/JPL Horizons ephemerides (JUP347 and later), Oct 2026 - Jun 2027 |

| Phobos and Deimos shapes `textures/marsmoons/*.bin` | Ernst, Daly, Gaskell et al. 2023, Earth Planets Space 75:103, doi 10.1186/s40623-023-01814-7, via JHU APL SBMT (sbmt.jhuapl.edu/shared-files: Phobos v004 49,152 and 196,608 plates; Deimos v002 49,152 and 196,608 plates); converted to a compact binary format |
| Phobos map `textures/marsmoons/phobos-1k.jpg`, `phobos-8k.jpg` | Phobos Viking global mosaic, 5 m/px (DLR control): P. Stooke, USGS Astrogeology / NASA PDS, Viking, public domain; resized, a few no-data pixels filled from their neighbours; orbit fitted to JPL Horizons |
| Deimos map `textures/marsmoons/deimos-1k.jpg`, `deimos-full.jpg` | Viking, processed at USGS (NASA 3D Resources), credit NASA/JPL/USGS; longitude turned 2.5° so Voltaire and Swift sit at their IAU places; parts never photographed filled with Deimos's average grey; orbit fitted to JPL Horizons |
| Pluto | NASA/JHUAPL/SwRI New Horizons, PIA19956 enhanced-colour map; IAU rotation |
| Charon | NASA/JHUAPL/SwRI New Horizons, PIA19866 global map; orbit fitted to JPL Horizons |

| Roadster trajectory | NASA/JPL Horizons, target -143205 (solution s11): live cache (data/spacecraft-ephem.json), with the built-in table of heliocentric vectors every 8 days, 2026-2031, as fallback |
| Spacecraft positions and travel paths (Voyager 1 and 2, New Horizons, Parker Solar Probe, Europa Clipper, Juice, BepiColombo MPO, Juno, Webb, Euclid, SOHO, Hubble, Roadster) | Spacecraft positions: NASA/JPL Horizons (ssd.jpl.nasa.gov/api/horizons.api), cached by fetcher/fetch_spacecraft.py; flyby dates from closest approach in the same data |

| Roadster cockpit image (`img/roadster-cockpit.webp`) | AI-generated with a Google image tool, supplied by the author; black of space cut out at run time | Generated image; check Google's terms for the tool used |

| Roadster 3D model | Made for this project, no third-party assets (built in code: saturn-src/61-roadster-model.js) |
| Heliosphere bubble | Heliopause at about 120 AU on the nose side from the Voyager crossings (Voyager 1 Aug 2012 at ~122 AU, Voyager 2 Nov 2018 at ~119 AU): [arXiv 1912.02476](https://arxiv.org/abs/1912.02476). Nose direction (interstellar wind from ecliptic lon 255.7, lat 5.1): IBEX, [arXiv 1704.06316](https://arxiv.org/abs/1704.06316). Tail shape is illustrative (its true shape is debated) |

## Small bodies (Dec 2026)

| What | Source | Licence / terms | Used for |
|---|---|---|---|
| Orbits, positions, close approaches | NASA JPL Solar System Dynamics: Small-Body Database (ssd-api.jpl.nasa.gov/sbdb.api, sbdb_query.api), Horizons (ssd.jpl.nasa.gov/api/horizons.api), CNEOS close approach data (ssd-api.jpl.nasa.gov/cad.api); cached by fetcher/fetch_smallbodies.py into `data/smallbody-*.json`, `data/belts.json`, `data/belts.bin` | Public data (NASA/JPL) | Dwarf planets, belts, comets, interstellar visitors, flybys, Apophis, meteor-shower parents |
| Ceres and Vesta maps `textures/smallbodies/ceres-*.jpg`, `vesta-*.jpg` | Dawn FC mosaics: NASA/JPL-Caltech/UCLA/MPS/DLR/IDA, via USGS Astrogeology; resized | Public data (NASA) | Ceres, Vesta |
| Ceres and Vesta shapes `textures/smallbodies/ceres-*.bin`, `vesta-*.bin` | Dawn DTMs via USGS Astrogeology (NASA/JPL-Caltech/UCLA/MPS/DLR/IDA); Ceres shape: DLR, Preusker et al. 2016; resampled to 256x128 and 1024x512 meshes | Public data (NASA) | Ceres, Vesta |
| Haumea's shape and ring | Ortiz et al. 2017, Nature 550, 219, doi 10.1038/nature24051 (1161 x 852 x 513 km semi-axes; ring radius ~2287 km, ~70 km wide) | Published facts | Haumea |
| Eris's size | Sicardy et al. 2011, Nature 478, 493, doi 10.1038/nature10550 | Published facts | Eris |
| Other dwarf-planet sizes and albedos | Wikipedia, "List of dwarf planets" (as of Dec 2026); Pallas and Vesta from JPL SBDB | Facts | Panels, brightness |
| Quaoar's ring (mentioned, not drawn) | Morgado et al. 2023, Nature 614, 239, doi 10.1038/s41586-022-05629-6 | Published facts | Quaoar's panel |
| Meteor showers `data/meteor_showers.json` | International Meteor Organization, 2027 Meteor Shower Calendar, doi 10.13140/RG.2.2.16856.46082 (active dates, peak solar longitude, radiant, speed, ZHR); parents from JPL's meteor streams list, https://ssd.jpl.nasa.gov/sb/meteor_streams.html | Published facts | Radiants, peaks (worked out from the solar longitude each year), streaks, parent orbits |
| Comet tails | Directions worked out from the Sun's direction and the comet's motion; lengths drawn to show the tails, not measured | — | Comets within 4 AU of the Sun |

## Earth and planets (Dec 2026)

| What | Source | Licence / terms | Used for |
|---|---|---|---|
| Earth monthly maps `textures/bmng/world-snowfree.2004MM.jpg` | Blue Marble Next Generation, NASA Earth Observatory (Reto Stöckli, NASA Goddard), the 12 monthly 2004 maps at 5400×2700; the seasonal snow taken out (tools/build_bmng_snowfree.py), the removed snow kept as `snow2004.MM.png` for offline use | Public domain (NASA) | Earth's ground, blended by day of year |
| Today's snow and sea ice `data/earth/snowice.png` | U.S. National Ice Center, IMS Daily Northern Hemisphere Snow and Ice Analysis at 4 km (G02156), NSIDC, doi 10.7265/N52R3PMC. Sea ice: Fetterer et al., Sea Ice Index, version 4 (G02135), NSIDC, doi 10.7265/a98x-0f50. Reprojected by fetcher/fetch_earthdata.py | Public data (NOAA/NSIDC); cite as given | Snow and sea ice on the Earth |
| Lightning | NOAA GOES-R Geostationary Lightning Mapper (GOES-19 and GOES-18, GLM L2 LCFA), via NOAA Open Data Dissemination on AWS (noaa-goes19, noaa-goes18), read in the wallpaper with jsfive | Public data (NOAA) | Lightning flashes, about a minute behind real time |
| Volcano reports | Global Volcanism Program, Smithsonian Institution (https://volcano.si.edu/), Weekly Volcanic Activity Report with USGS (CAP feed), cached by fetcher/fetch_earthdata.py | Smithsonian terms; credit as given | Earth volcano markers and panels |
| Hot spots | NASA FIRMS (VIIRS NOAA-20 and NOAA-21, MODIS as fallback). "This data set was provided by LANCE FIRMS operated by NASA ESDIS with funding provided by NASA Headquarters." | Public data (NASA) | The glow on volcanoes seen hot in the last day |
| Io volcanoes `data/io_volcanoes.json` | Names and locations: USGS Gazetteer of Planetary Nomenclature (IAU WGPSN), IO_nomenclature_center_pts. Io hot spots (the count of 242): Zambon et al. 2023, GRL, doi 10.1029/2022GL100597 (its table S1 could not be downloaded, so those hot spots are not drawn) | Public data (USGS/IAU); published facts | Io markers and panels |
| Venus ultraviolet `textures/venus-uv.jpg`, `data/venus_uv.json` | ISAS/JAXA, Akatsuki UVI Level 3 map data v1.1 (Murakami et al., DARTS), CC BY 4.0, doi 10.17597/isas.darts/vco-00016. 12 maps at 365 nm from 2017-02-10 to 2017-02-14 (vcouvi_7008, orbit r0040), shifted to one time at the clouds' 4-day rotation and blended (tools/build_venus_uv.py) | CC BY 4.0 | Venus's "Ultraviolet (Akatsuki)" filter |
| Io changes map `textures/juno/io-juno-changes.jpg` | PIA26486 (JunoCam passes 55, 57, 58, 60). Image data: NASA/JPL-Caltech/SwRI/MSSS, Image processing by Jason Perry; laid over the USGS Galileo/Voyager map (tools/build_juno_assets.py) | NASA image use policy; credit as given | Io's "Show what Juno saw change" toggle |
| Juno photos `data/juno/*.jpg` | JunoCam: NASA/JPL-Caltech/SwRI/MSSS; image processing as listed per photo: PIA26484 (Gerald Eichstädt), PIA26486 (Jason Perry), PIA25695 (Kevin M. Gill, CC BY 3.0), PIA26331 (Björn Jónsson, CC BY 3.0), PIA24681 (NASA/JPL-Caltech/SwRI/MSSS); downsized to 2048 px | Credit as given; CC BY 3.0 where stated | Io, Europa and Ganymede panels |
| Eclipse shadows | Worked out in the shaders from the real Sun and Moon positions (Sun radius 696,000 km, Moon 1737.4 km, Earth 6378.1 km, Earth's shadow enlarged 2% for its air) | — | The Moon's shadow on the Earth, the Earth's shadow on the Moon |