  // src/scene/planets.js
  // Mercury and Venus as places to visit, like the Moon: true size, at their
  // real place in space, turned by the IAU rotation model and lit by the Sun.
  // Close-up imagery from NASA Solar System Treks (public domain, CORS *):
  // MESSENGER MDIS global mosaics for Mercury, Magellan radar for Venus.
  // Far off, the small sky globe stands in; the 3D body takes over at the
  // distance where the two are the same size, so the switch cannot be seen.
  let TREK = "https://trek.nasa.gov/tiles";
  // Jupiter's four big moons. Each keeps one face to Jupiter, so the IAU
  // rotation model (pole and prime meridian, WGCCRE 2015) also says where
  // it is on its orbit: opposite its own Jupiter-facing meridian. On top of
  // that, the main periodic terms from Meeus (Astronomical Algorithms ch.
  // 44: the Io-Europa-Ganymede resonance and the orbits' eccentricity), and
  // a constant offset per moon fitted to JPL Horizons (Oct 2026 - Jun 2027):
  // within 0.2 degrees of Horizons (a few thousand km at worst) over that
  // span. Radii in Jupiter radii (71,492 km), from Meeus.
  let RJ_KM = 71492;
  let GALILEANS = [
    { key: "io", name: "Io", R: 1821.6, off: -0.39 },
    { key: "europa", name: "Europa", R: 1560.8, off: -1.496 },
    { key: "ganymede", name: "Ganymede", R: 2634.1, off: -2.437 },
    { key: "callisto", name: "Callisto", R: 2410.3, off: 0.85 }
  ];
  let galileanState = function galileanState(date) {
    const D2 = Math.PI / 180;
    const s = (x) => Math.sin(x * D2);
    const c = (x) => Math.cos(x * D2);
    const d = (date.getTime() - Date.UTC(2e3, 0, 1, 12)) / 864e5;
    const T = d / 36525;
    const J3 = 283.9 + 4850.7 * T, J4 = 355.8 + 1191.3 * T, J5 = 119.9 + 262.1 * T;
    const J6 = 229.8 + 64.3 * T, J7 = 352.25 + 2382.6 * T, J8 = 113.35 + 6070 * T;
    const W = [
      200.39 + 203.4889538 * d - 0.085 * s(J3) - 0.022 * s(J4),
      36.022 + 101.3747235 * d - 0.98 * s(J4) - 0.054 * s(J5) - 0.014 * s(J6) - 8e-3 * s(J7),
      44.064 + 50.3176081 * d + 0.033 * s(J4) - 0.389 * s(J5) - 0.082 * s(J6),
      259.51 + 21.5710715 * d + 0.061 * s(J5) - 0.533 * s(J6) - 9e-3 * s(J8)
    ];
    const poles = [
      [268.05 - 9e-3 * T + 0.094 * s(J3) + 0.024 * s(J4), 64.5 + 3e-3 * T + 0.04 * c(J3) + 0.011 * c(J4)],
      [268.08 - 9e-3 * T + 1.086 * s(J4) + 0.06 * s(J5) + 0.015 * s(J6) + 9e-3 * s(J7), 64.51 + 3e-3 * T + 0.468 * c(J4) + 0.026 * c(J5) + 7e-3 * c(J6) + 2e-3 * c(J7)],
      [268.2 - 9e-3 * T - 0.037 * s(J4) + 0.431 * s(J5) + 0.091 * s(J6), 64.57 + 3e-3 * T - 0.016 * c(J4) + 0.186 * c(J5) + 0.039 * c(J6)],
      [268.72 - 9e-3 * T - 0.068 * s(J5) + 0.59 * s(J6) + 0.01 * s(J8), 64.83 + 3e-3 * T - 0.029 * c(J5) + 0.254 * c(J6) - 4e-3 * c(J8)]
    ];
    const lam = W.map((w) => w + 180);
    const G = 331.18 + 50.310482 * d;
    const H = 87.45 + 21.569231 * d;
    const corr = [0.473 * s(2 * (lam[0] - lam[1])), 1.065 * s(2 * (lam[1] - lam[2])), 0.165 * s(G), 0.843 * s(H)];
    const rad = [5.9057 - 0.0244 * c(2 * (lam[0] - lam[1])), 9.3966 - 0.0882 * c(2 * (lam[1] - lam[2])), 14.9883 - 0.0216 * c(G), 26.3627 - 0.1939 * c(H)];
    return GALILEANS.map((g, i) => {
      const [ra, dec] = poles[i];
      const pole = { x: c(dec) * c(ra), y: c(dec) * s(ra), z: s(dec) };
      const node = { x: -s(ra), y: c(ra), z: 0 };
      const q = { x: pole.y * node.z - pole.z * node.y, y: pole.z * node.x - pole.x * node.z, z: pole.x * node.y - pole.y * node.x };
      const at = (a) => ({ x: node.x * c(a) + q.x * s(a), y: node.y * c(a) + q.y * s(a), z: node.z * c(a) + q.z * s(a) });
      return { pole, prime: at(W[i]), dir: at(lam[i] + corr[i] + g.off), r: rad[i] * RJ_KM, a: [5.9057, 9.3966, 14.9883, 26.3627][i] * RJ_KM };
    });
  };
  // Jupiter's zonal winds (m/s, east positive, relative to System III) by
  // planetographic latitude: the main jets as Voyager and Cassini measured
  // them (Porco et al. 2003), smoothed. The equator's broad 100 m/s flow,
  // the 150 m/s jet at 23.7 N (the fastest), the retrograde jet along the
  // Red Spot's north edge, and weaker alternating jets toward the poles.
  let JUPITER_WINDS = [
    [-90, 0], [-66, 0], [-57, 25], [-50, -10], [-43, 35], [-36, -15], [-31, 40], [-27, 50],
    [-22, -5], [-18, -55], [-13, -20], [-7, 100], [0, 60], [7, 110], [13, 25], [17.5, -25],
    [21, 30], [23.7, 150], [27, 5], [31, -15], [35.5, 30], [40, -5], [48, 20], [55, -5], [61, 15], [70, 0], [90, 0]
  ];
  // Saturn's zonal winds (m/s, east positive, relative to System III) by
  // planetographic latitude, measured in Cassini images of 2004-2009
  // (Garcia-Melendo et al. 2011, NASA PDS doi 10.17189/1518962), every 3
  // degrees from -88.5.
  let SATURN_WINDS = [
    145, 104, 24, 0, 13, 84, -5, -13, 10, 130, 95, 30, 36, 119, 69, 3, -12, 21, 59, 72, 78, 123, 163, 220, 262, 331, 365, 365, 348, 355,
    354, 357, 378, 376, 327, 272, 211, 175, 126, 88, 75, 59, 6, -18, 16, 119, 95, 19, -2, 30, 90, 64, 63, -1, -11, 22, 31, 19
  ].map((u, i) => [i * 3 - 88.5, u]);
  // Uranus's and Neptune's colour by latitude (data/ice_giant_maps.json,
  // "look"), with the latitude whose wind moves each row.
  let iceLookTex = function iceLookTex(L) {
    const d = new Float32Array(181 * 4);
    for (let i = 0; i < 181; i++) {
      let b = L.bands[0][1];
      for (const [from, at] of L.bands) if (90 - i <= from) b = at;
      d.set([...L.profile[i], b], i * 4);
    }
    const t = new DataTexture(d, 181, 1, RGBAFormat, FloatType);
    t.minFilter = t.magFilter = NearestFilter;
    t.needsUpdate = true;
    return t;
  };
  // As a lookup texture: degrees of longitude a day, by latitude (0 to 1 is
  // -span/2 to +span/2). flat: turns the globe's reduced latitudes into
  // planetographic ones where the table needs it (Saturn).
  let windTex = function windTex(table, R, span, flat) {
    const N = 181;
    const tex = dataTex(N, 1);
    tex.wrapS = ClampToEdgeWrapping;
    const d = tex.image.data;
    for (let i = 0; i < N; i++) {
      const lat0 = i - 90;
      const lat = flat ? Math.atan(Math.tan(Math.max(-89.9, Math.min(89.9, lat0)) * Math.PI / 180) / (1 - flat)) * 180 / Math.PI : lat0;
      let k = 0;
      while (k < table.length - 2 && table[k + 1][0] < lat) k++;
      const [l0, u0] = table[k];
      const [l1, u1] = table[k + 1];
      const f = Math.max(0, Math.min(1, (lat - l0) / (l1 - l0)));
      const u = u0 + (u1 - u0) * (f * f * (3 - 2 * f));
      const r = R * 1e3 * Math.max(0.05, Math.cos(lat0 * Math.PI / 180));
      const degDay = u * 86400 / r * 180 / Math.PI;
      d[i * 4] = Math.round(Math.max(0, Math.min(255, (degDay / span + 0.5) * 255)));
    }
    tex.needsUpdate = true;
    return tex;
  };
  // The Great Red Spot's System II longitude (west), from the JUPOS drift
  // that Sky & Telescope uses: 91 degrees on 2026 June 1 06:00 UT, moving
  // 1.75 degrees a month.
  let grsLongitudeII = function grsLongitudeII(date) {
    const since = (date.getTime() - Date.UTC(2026, 5, 1, 6)) / 864e5;
    return 91 + since * (1.75 * 12 / 365.25);
  };
  // Jupiter's System II central meridian as seen from Earth (Meeus ch. 43,
  // light time included). A feature at System II longitude L sits L - w2
  // degrees west of the middle of the disc we see.
  let jupiterCM2 = function jupiterCM2(date) {
    const D2 = Math.PI / 180;
    const s = (x) => Math.sin(x * D2);
    const c = (x) => Math.cos(x * D2);
    const d = (date.getTime() - Date.UTC(2e3, 0, 1, 12)) / 864e5;
    const V = 172.74 + 111588e-8 * d;
    const M = 357.529 + 0.9856003 * d;
    const N = 20.02 + 0.0830853 * d + 0.329 * s(V);
    const J = 66.115 + 0.9025179 * d - 0.329 * s(V);
    const A = 1.915 * s(M) + 0.02 * s(2 * M);
    const B = 5.555 * s(N) + 0.168 * s(2 * N);
    const K = J + A - B;
    const R = 1.00014 - 0.01671 * c(M) - 14e-5 * c(2 * M);
    const r = 5.20872 - 0.25208 * c(N) - 611e-5 * c(2 * N);
    const dl = Math.sqrt(r * r + R * R - 2 * r * R * c(K));
    const psi = Math.asin(R / dl * s(K)) / D2;
    return ((187.23 + 870.1869088 * (d - dl / 173) + psi - B) % 360 + 360) % 360;
  };
  // When the first Akatsuki map in textures/venus-uv.jpg was taken (its
  // longitudes are the clouds' at this moment; data/venus_uv.json).
  let VENUS_UV_EPOCH = Date.UTC(2017, 1, 10, 9, 4, 48);
  let PLANET_BODIES = {
    mercury: {
      key: "mercury",
      name: "Mercury",
      R: 2439.7,
      home: 9e3,
      zoom: [150, 1.5e5],
      closeAlt: Infinity,
      tex: { hi: "textures/planet-mercury-4k.jpg", near: 3e4, half: true },
      // The low-incidence mosaic: photos taken with the Sun high, so it has
      // the ground's own brightness (bright rays) and no baked-in shadows.
      // (The BDR mosaic changes its shadow angle in strips from pole to pole.)
      views: [
        {
          label: "MESSENGER",
          mode: 0,
          map: "textures/planet-mercury.jpg?v=138",
          layer: { trek: `${TREK}/Mercury/EQ/Mercury_MESSENGER_MDIS_Basemap_LOI_Mosaic_Global_166m/1.0.0/default/default028mm`, ext: "jpg", zMax: 7, label: "Mercury Trek MESSENGER MDIS low-incidence 166 m" }
        },
        {
          label: "Enhanced colour",
          mode: 3,
          map: "textures/planet-mercury.jpg?v=138",
          layer: { trek: `${TREK}/Mercury/EQ/Mercury_MESSENGER_MDIS_Basemap_EnhancedColor_Mosaic_Global_665m/1.0.0/default/default028mm`, ext: "jpg", zMax: 6, gain: false, label: "Mercury Trek MESSENGER enhanced colour 665 m" }
        }
      ]
    },
    venus: {
      key: "venus",
      name: "Venus",
      R: 6051.8,
      home: 2.4e4,
      zoom: [250, 3.5e5],
      closeAlt: Infinity,
      // The upper haze: a glowing rim round the lit limb, over the clouds only.
      haze: { shell: 1.06, color: [1, 0.86, 0.6], gain: 0.55, onlyMode: 1 },
      views: [
        { label: "Clouds", mode: 1, map: "textures/planet-venus.jpg", layer: null },
        {
          label: "Radar surface",
          mode: 2,
          map: "textures/planet-venus.jpg",
          layer: { trek: `${TREK}/Venus/EQ/Venus_Magellan_LeftLook_mosaic_global_75m/1.0.0/default/default028mm`, ext: "png", zMax: 10, gain: false, fill: "#707070", label: "Venus Trek Magellan SAR 75 m" }
        },
        // The cloud deck high above the radar surface, as Akatsuki saw it in
        // ultraviolet (tools/build_venus_uv.py; data/venus_uv.json lists the files).
        { label: "Ultraviolet (Akatsuki)", mode: 11, map: "textures/venus-uv.jpg", layer: null }
      ]
    },
    // Mars: the whole planet in Viking colour (USGS mosaics with one colour
    // balance for the whole map; the Trek MDIM 2.1 colour tiles used before
    // turn dark ground blue-grey and have frost and haze in some frames).
    // Close up, the MRO Context Camera
    // global mosaic, 5 m a pixel (Caltech Murray Lab, served by Esri), its
    // grey shades tinted with the Viking colour beneath.
    mars: {
      key: "mars",
      name: "Mars",
      R: 3389.5,
      home: 1.4e4,
      zoom: [40, 2.5e5],
      closeAlt: Infinity,
      tex: { hi: "textures/planet-mars-4k.jpg", near: 4.4e4, half: true },
      // A thin, dusty sky: a faint butterscotch rim on the day side.
      haze: { shell: 1.02, color: [1, 0.74, 0.55], gain: 0.32 },
      views: [
        {
          label: "Colour + CTX 5 m",
          mode: 4,
          map: "textures/planet-mars.jpg?v=138",
          layer: { tpl: "https://astro.arcgis.com/arcgis/rest/services/OnMars/CTX/MapServer/tile/{z}/{y}/{x}", px: 512, zMax: 12, closeAlt: 2500, label: "MRO CTX global mosaic (Caltech Murray Lab, Esri) 5 m" }
        },
        {
          // Its tiles give the detail, the globe's own map the colour.
          label: "Viking colour",
          mode: 4,
          map: "textures/planet-mars.jpg?v=138",
          layer: { trek: `${TREK}/Mars/EQ/Mars_Viking_MDIM21_ClrMosaic_global_232m/1.0.0/default/default028mm`, ext: "jpg", zMax: 7, closeAlt: 5e3, label: "Mars Trek Viking MDIM 2.1 232 m" }
        },
        {
          label: "Topography",
          mode: 4,
          map: "textures/planet-mars.jpg?v=138",
          layer: { trek: `${TREK}/Mars/EQ/Mars_MGS_MOLA_ClrShade_merge_global_463m/1.0.0/default/default028mm`, ext: "jpg", zMax: 7, color: true, gain: false, label: "Mars Trek MGS MOLA colour hillshade 463 m" }
        }
      ]
    },
    // Jupiter: Cassini's global colour map (NASA PIA07782, 3601 x 1801,
    // public domain), turned so the Great Red Spot sits where it is now.
    // Flattened 6.5% at the poles, as it is.
    jupiter: {
      key: "jupiter",
      name: "Jupiter",
      R: RJ_KM,
      flat: 0.06487,
      home: 3e5,
      zoom: [3.5e4, 5e6], // closer in there is no more map to see
      closeAlt: Infinity,
      // Map longitude (east, map's own) of the Red Spot's centre in PIA07782.
      grsMapLon: -48.5,
      winds: true,
      tex: { hi: "textures/planet-jupiter-3600.jpg", near: 9e5, half: true },
      haze: { shell: 1.012, color: [0.95, 0.88, 0.75], gain: 0.25 },
      views: [{ label: "Cassini colour", mode: 5, map: "textures/planet-jupiter.jpg?v=138", layer: null }]
    },
    // The Galilean moons, from Galileo and Voyager global mosaics on NASA
    // Trek (USGS Astrogeology), Ganymede's with Juno's 2021 flyby added;
    io: {
      key: "io",
      name: "Io",
      parent: "jupiter",
      moon: 0,
      R: 1821.6,
      home: 7e3,
      zoom: [150, 2e6],
      // Jupiter's four big moons: the USGS mosaics with their seams, uneven
      // patches and polar gaps evened out (solar-wallpaper-builds/moon-maps/
      // jupiter), 1K always and 4K close. Closer still, Trek's tiles add only
      // their fine detail (layer.fine), so the seams in them stay out.
      closeAlt: 2200,
      tex: { hi: "textures/jupiter/io-4k.jpg", near: 1.2e4 },
      views: [
        { label: "Galileo colour", mode: 0, map: "textures/jupiter/io-1k.jpg", layer: { trek: `${TREK}/Io/EQ/Io_GalileoSSI_Voyager_Global_Mosaic_ClrMerge_1km/1.0.0/default/default028mm`, ext: "png", zMax: 4, color: true, gain: false, fine: true, label: "Io Trek Galileo SSI + Voyager colour 1 km" } },
        // Io's panel toggle "Show what Juno saw change": the Galileo map with
        // JunoCam's PIA26486 change map laid over it (tools/build_juno_assets.py).
        { label: "Juno changes", mode: 0, map: "textures/juno/io-juno-changes.jpg", layer: null, panelOnly: true, ownMap: true, noHi: true }
      ]
    },
    europa: {
      key: "europa",
      name: "Europa",
      parent: "jupiter",
      moon: 1,
      R: 1560.8,
      home: 6e3,
      zoom: [120, 2e6],
      closeAlt: 1900,
      tex: { hi: "textures/jupiter/europa-4k.jpg", near: 1e4 },
      views: [
        { label: "Galileo + Voyager", mode: 0, map: "textures/jupiter/europa-1k.jpg", layer: { trek: `${TREK}/Europa/EQ/Europa_Voyager_GalileoSSI_global_mosaic_500m/1.0.0/default/default028mm`, ext: "png", zMax: 5, gain: false, fine: true, label: "Europa Trek Voyager + Galileo SSI 500 m" } }
      ]
    },
    ganymede: {
      key: "ganymede",
      name: "Ganymede",
      parent: "jupiter",
      moon: 2,
      R: 2634.1,
      home: 1e4,
      zoom: [150, 2.5e6],
      closeAlt: 3200,
      tint: [0.84, 0.84, 0.84],
      tex: { hi: "textures/jupiter/ganymede-4k.jpg", near: 1.7e4 },
      views: [
        { label: "Juno + Galileo", mode: 0, map: "textures/jupiter/ganymede-1k.jpg", layer: { trek: `${TREK}/Ganymede/EQ/Ganymede_global_equi_000_359m_Juno/1.0.0/default/default028mm`, ext: "png", zMax: 6, gain: false, fine: true, label: "Ganymede Trek Voyager + Galileo + JunoCam 359 m" } }
      ]
    },
    callisto: {
      key: "callisto",
      name: "Callisto",
      parent: "jupiter",
      moon: 3,
      R: 2410.3,
      home: 9e3,
      zoom: [150, 3.5e6],
      closeAlt: 2900,
      // The mosaic is grey; Callisto is a dusky brown-grey.
      tint: [0.86, 0.76, 0.64],
      tex: { hi: "textures/jupiter/callisto-4k.jpg", near: 1.6e4 },
      views: [
        { label: "Galileo + Voyager", mode: 0, map: "textures/jupiter/callisto-1k.jpg", layer: { trek: `${TREK}/Callisto/EQ/Callisto_Voyager_GalileoSSI_global_mosaic_1km/1.0.0/default/default028mm`, ext: "png", zMax: 5, gain: false, fine: true, label: "Callisto Trek Voyager + Galileo SSI 1 km" } }
      ]
    },
    // Saturn: Hubble's OPAL map of September 2026 in natural colour (the strip
    // the rings hid from 2025; tools: solar-wallpaper-builds/saturn-src-maps),
    // 2K always and 3600 px up close; its bands drift with the measured winds. Flattened 9.8% at the poles
    // (60,268 km equator, 54,364 km poles). Its rings and its moons come from
    // the Saturn modules (saturn-src) and data/saturn_moons.json.
    saturn: {
      key: "saturn",
      name: "Saturn",
      R: 60268,
      flat: 1 - 54364 / 60268,
      home: 3.4e5,
      zoom: [3.5e4, 4e7], // as close as its map and rings hold up
      closeAlt: Infinity,
      ring: true,
      winds: true,
      tex: { hi: "textures/saturn/saturn-hubble-3600.jpg", near: 5e5, half: true },
      haze: { shell: 1.01, color: [0.95, 0.86, 0.66], gain: 0.18 },
      views: [{ label: "Hubble colour", mode: 6, map: "textures/saturn/saturn-hubble-2k.jpg", layer: null }]
    },
    // Uranus and Neptune (mode 9): true colour by latitude and clouds, both from
    // Hubble OPAL 2026 (CC BY 4.0; built by solar-wallpaper-builds/ice-src-maps);
    // clouds carried round by the measured winds. A Webb infrared view (mode 10). Narrow rings, moons from data files.
    // cfg.ice is filled at start-up from data/ice_giant_maps.json.
    uranus: {
      key: "uranus",
      name: "Uranus",
      geo: Body.Uranus,
      R: 25559,
      flat: 1 - 24973 / 25559,
      home: 1.6e5,
      zoom: [1500, 4e7],
      closeAlt: Infinity,
      ring: URANUS_RING,
      ice: {},
      haze: { shell: 1.012, color: [0.5, 0.78, 0.86], gain: 0.05 },
      views: [
        { label: "True colour", mode: 9, map: "textures/uranus/uranus-clouds-2k.jpg", layer: null },
        { label: "Webb infrared", mode: 10, map: "textures/uranus/webb-2k.jpg", layer: null, noHi: true }
      ]
    },
    neptune: {
      key: "neptune",
      name: "Neptune",
      geo: Body.Neptune,
      R: 24764,
      flat: 1 - 24341 / 24764,
      home: 1.6e5,
      zoom: [1500, 4e7],
      closeAlt: Infinity,
      ring: NEPTUNE_RING,
      ice: {},
      haze: { shell: 1.012, color: [0.36, 0.62, 0.92], gain: 0.06 },
      views: [
        { label: "True colour", mode: 9, map: "textures/neptune/neptune-clouds-2k.jpg", layer: null },
        { label: "Webb infrared", mode: 10, map: "textures/neptune/webb-2k.jpg", layer: null, noHi: true }
      ]
    },
    // Mars's two small moons, from data/mars_moons.json (saturn-src/40-marsmoons.js):
    // their real shapes (Ernst et al. 2023, JHU APL SBMT) and local Viking
    // maps (Phobos: the USGS global mosaic; Deimos: NASA/JPL/USGS, the parts
    // never photographed in its average grey).
    ...marsMoonBodies(loadJsonSync("data/mars_moons.json")),
    // Pluto and Charon, from New Horizons' 2015 flyby: Pluto in enhanced
    // colour, Charon in grey (USGS mosaics with PIA19956 and PIA19866).
    // only from afar, and the south was in winter darkness.
    pluto: {
      key: "pluto",
      name: "Pluto",
      geo: Body.Pluto,
      R: 1188.3,
      home: 6e3,
      zoom: [60, 3e5],
      closeAlt: Infinity,
      // New Horizons' close-up side: Sputnik Planitia (the heart).
      tourView: { lat: 20, lon: 175 },
      tex: { hi: "textures/pluto/pluto-4k.jpg", near: 8e3 },
      views: [{ label: "New Horizons colour", mode: 0, map: "textures/pluto/pluto-1k.jpg", layer: null }]
    },
    charon: {
      key: "charon",
      name: "Charon",
      parent: "pluto",
      circ: [19595, 133.009, -6.243, 230.468, 56.3625346],
      R: 606,
      home: 3e3,
      zoom: [40, 3e5],
      closeAlt: Infinity,
      tint: [0.84, 0.8, 0.76],
      // New Horizons' close-up side, centred on longitude 0.
      tourView: { lat: 15, lon: 0 },
      tex: { hi: "textures/pluto/charon-4k.jpg", near: 4e3 },
      views: [{ label: "New Horizons", mode: 0, map: "textures/pluto/charon-1k.jpg", layer: null }]
    },
    // Dwarf planets and big asteroids, from data/dwarf_planets.json
    // (saturn-src/70-smallbodies.js): Ceres and Vesta with Dawn's maps and
    // shapes, the rest plain grey at their albedo (no maps exist).
    ...(typeof dwarfPlanetBodies === "function" ? dwarfPlanetBodies() : {})
  };
  // Saturn's moons are data: data/saturn_moons.json (names, JPL ids, sizes,
  // mean orbits, label tiers, maps). Read once at start-up, before the
  // bodies are made. Each entry becomes a PlanetBody config: positions from
  // JPL Horizons (cached on disk by the fetcher) or the mean elements.
  let loadSaturnMoonTable = function loadSaturnMoonTable() {
    try {
      const x = new XMLHttpRequest();
      x.open("GET", "data/saturn_moons.json", false);
      x.send();
      if ((x.status === 200 || x.status === 0) && x.responseText) return JSON.parse(x.responseText);
    } catch (err) {
      note(err);
    }
    return null;
  };
  // How bright each map is drawn: the moon's visible albedo over the map's
  // own mean (the maps are stretched grey, so this puts back true brightness).
  // Scaled against the Moon's map (albedo 0.12): Phoebe (0.06) comes out at
  // half the Moon's brightness; the icy moons (0.6-0.9 and more) are all
  // capped at a linear mean of 0.4, as bright as a screen allows without
  // burning out. Iapetus lower: its map has its real dark and bright halves.
  let SATURN_MOON_GAIN = { mimas: 2.16, enceladus: 2.67, tethys: 1.93, dione: 1.7, rhea: 2.19, iapetus: 1.12, phoebe: 1.26 };
  // The same for Uranus's and Neptune's moons (sys: parent key, Horizons
  // cache, map folder and the name of the sharp map, brightness per moon).
  let SATURN_SYS = { parent: "saturn", eph: null, dir: "textures/saturn", hi: "4k", gain: null, credit: "Cassini" };
  let saturnMoonBodies = function saturnMoonBodies(table, sys) {
    sys = sys || SATURN_SYS;
    const out = {};
    const cross = (a, b) => ({ x: a[1] * b[2] - a[2] * b[1], y: a[2] * b[0] - a[0] * b[2], z: a[0] * b[1] - a[1] * b[0] });
    for (const m of table.moons || []) {
      const key = m.name.toLowerCase();
      if (sys.eph) m._eph = sys.eph;
      const ax = m.axes && m.axes.length === 3 ? m.axes : [m.axes, m.axes, m.axes];
      const R = Math.cbrt(ax[0] * ax[1] * ax[2]);
      const spin = m.spin || { type: "locked" };
      const state = (tl) => {
        const s = saturnMoonState(m, tl);
        const r = Math.hypot(s.p[0], s.p[1], s.p[2]);
        const dir = { x: s.p[0] / r, y: s.p[1] / r, z: s.p[2] / r };
        let pole, prime;
        if (spin.type === "iau_nut") {
          // Triton: the IAU/NAIF model with its nutation terms (it spins
          // backwards about its IAU pole, keeping one face to Neptune).
          ({ pole, prime } = iauNutAxesEqj(spin, tl));
        } else if (spin.type === "iau") {
          ({ pole, prime } = planetAxesEqj({ ra: [spin.ra, 0], dec: [spin.dec, 0], w: [spin.w0, spin.wd] }, tl));
        } else if (spin.type === "tumble") {
          // Hyperion turns chaotically; no model predicts it. A slow tumble:
          // a spin of about 13 days round an axis that wanders.
          const d = (tl.getTime() - Date.UTC(2e3, 0, 1, 12)) / 864e5;
          const ra = (d * 6.9) % 360, dec = 25 * Math.sin(d * 2 * Math.PI / 53.3) + 10 * Math.sin(d * 2 * Math.PI / 21.3);
          ({ pole, prime } = planetAxesEqj({ ra: [ra, 0], dec: [dec, 0], w: [d * 27.7 % 360, 0] }, tl));
        } else {
          // Tidally locked: the pole along the orbit's axis, longitude 0
          // facing Saturn.
          const h = cross(s.p, s.v);
          let hl = Math.hypot(h.x, h.y, h.z) || 1;
          // Uranus's moons orbit backwards about the IAU north pole (the one
          // on the north side of the ecliptic), and the IAU puts their north
          // poles on that side too: the maps are drawn that way up.
          if (sys.parent !== "saturn" && -0.3977771 * h.y + 0.9174821 * h.z < 0) hl = -hl;
          pole = { x: h.x / hl, y: h.y / hl, z: h.z / hl };
          prime = { x: -dir.x, y: -dir.y, z: -dir.z };
        }
        return { dir, r, pole, prime, a: m.a_km, src: s.src };
      };
      const cfg = {
        key,
        name: m.name,
        parent: sys.parent,
        lazy: true,
        id: m.id,
        R,
        // Long axis toward Saturn, short axis along the pole.
        axes: [ax[0], ax[2], ax[1]],
        seg: R > 150 ? 160 : 48,
        P: m.P_days,
        tier: m.tier || 3,
        visit: !!m.visit,
        home: Math.max(4 * R, 30),
        zoom: [Math.max(0.08 * R, 0.3), 3e7],
        closeAlt: Infinity,
        orbitAlpha: m.tier === 1 ? 0.35 : m.tier === 2 ? 0.22 : 0.13,
        state,
        orbitPts: (tl) => saturnMoonOrbit(m, tl, m.P_days > 100 ? 360 : 240)
      };
      const tex = m.texture ? String(m.texture).toLowerCase() : null;
      if (tex === "titan") {
        // From outside, an orange ball of haze. The surface map (Cassini ISS,
        // near-infrared) is its own view, and a faint hint very close up.
        cfg.views = [
          { label: "Haze (true colour)", mode: 7, map: "textures/saturn/titan-ir-1k.jpg?v=148", layer: null },
          { label: "Infrared surface", mode: 8, map: "textures/saturn/titan-ir-1k.jpg?v=148", layer: null }
        ];
        cfg.tex = { hi: "textures/saturn/titan-ir-4k.jpg?v=148", near: 6 * R };
        cfg.haze = { shell: 1.05, color: [1, 0.66, 0.32], gain: 0.55, onlyMode: 7 };
      } else if (tex && !(sys.missing && sys.missing[tex])) {
        cfg.views = [{ label: sys.credit, mode: 0, map: `${sys.dir}/${tex}-1k.jpg?v=148`, layer: null }];
        cfg.tex = { hi: `${sys.dir}/${tex}-${sys.hi}.jpg?v=148`, near: 6 * R };
        const g = (sys.gain || SATURN_MOON_GAIN)[key];
        if (g) cfg.tint = Array.isArray(g) ? g : [g, g, g];
      } else {
        cfg.base = { plain: [132, 128, 124], shared: true, label: `${m.name}: grey (no global map)` };
        cfg.views = [{ label: "Plain", mode: 0, map: null, layer: null }];
      }
      out[key] = cfg;
    }
    return out;
  };
  let PLANET_BODY_VERT = (
    /* glsl */
    `
attribute vec2 latlon;
varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vRel;
#ifdef SHAPE
varying vec3 vNrm;
#endif
${LOG_VERT}
void main() {
  float lat = latlon.x;
  float lon = latlon.y;
  vLocal = vec3(cos(lat) * cos(lon), sin(lat), -cos(lat) * sin(lon));
#ifdef SHAPE
  // A real shape (Phobos, Deimos): vertices in km in the body's own frame,
  // with their true normals.
  vLocal = position;
  vNrm = normal;
#endif
  vUv = uv;
  // Relative to the planet's centre: these sit 100 million km out, too far
  // for 32-bit world positions, so nothing here goes through world space.
  vRel = mat3(modelMatrix) * vLocal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vLocal, 1.0);
  logVert();
}
`
  );
  let PLANET_BODY_FRAG = (
    /* glsl */
    `
precision highp float;
uniform sampler2D uColor;
uniform mat3 uRot;
uniform vec3 uSun;
uniform vec3 uCam;
uniform float uReady;
uniform float uMode; // 0 rock, 1 Venus clouds, 2 Venus radar, 3 rock in colour, 4 Mars
uniform float uCloudLon;
uniform float uLamp; // Mars: the explorer light (js/ui/pioneer.js)
uniform sampler2D uDetail;
uniform vec4 uDetailBox;
uniform float uDetailOn;
uniform float uDetailGain;
uniform vec4 uFine; // x > 0: the layer only adds detail finer than x degrees; y: this map's width, z: the layer's, in pixels
uniform float uDetailColor; // the close-up layer is in colour (else grey, tinted)
uniform vec3 uTint; // (Uranus, Neptune: how fast each colour darkens to the edge)
uniform vec3 uIceCloud;
uniform float uMapShift; // Jupiter: map longitude = surface longitude + this
uniform sampler2D uWinds; // Jupiter: band drift, degrees a day, by latitude
uniform float uWindPhase; // where in the drift cycle (0..1)
uniform float uWindSpan; // the drift cycle's length, days
uniform float uGrsMapLon; // the Red Spot's longitude on the map
// Bodies that can cast a shadow here (Jupiter's moons on Jupiter, Jupiter
// on its moons): centre relative to this body's centre, and radius, in km.
uniform vec4 uOcc[4];
uniform float uSunAng; // the Sun's angular radius here, in radians
uniform float uFlat; // polar flattening (Saturn's rings shadow test)
uniform float uSurf; // Titan: how much of the surface map shows through the haze
varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vRel;
#ifdef SHAPE
varying vec3 vNrm;
#endif
${LOG_FRAG}
${typeof RING_SHADOW_GLSL === "string" ? RING_SHADOW_GLSL : "uniform float uRingOn; float ringTransmit(vec3 P, vec3 L) { return 1.0; }"}
${typeof ICE_WIND_GLSL === "string" ? ICE_WIND_GLSL : "uniform vec4 uIce; uniform float uIceFlat; uniform vec4 uSpot[4]; uniform vec4 uSpotA; float iceShift(float b) { return 0.0; }"}
// Sunlight left at P after the occluders: a sharp umbra in a soft penumbra.
float occlusion(vec3 P) {
  float lit = 1.0;
  for (int i = 0; i < 4; i++) {
    vec4 o = uOcc[i];
    if (o.w <= 0.0) continue;
    vec3 c = o.xyz - P;
    float t = dot(c, uSun);
    if (t <= 0.0) continue;
    float d = length(c - uSun * t);
    float pen = t * uSunAng;
    // Far behind a small body the umbra ends: then only part of the Sun is hidden.
    float deep = min(1.0, (o.w * o.w) / max(pen * pen, 1e-6));
    lit *= 1.0 - deep * (1.0 - smoothstep(abs(o.w - pen), o.w + pen + 1.0, d));
  }
  return lit;
}
vec3 toLin(vec3 c) { return pow(c, vec3(2.2)); }
vec3 toS(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }
float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float vnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// An equirectangular map read at a longitude, without the seam line that a
// wrapped u coordinate leaves (two lookups, keep the one with no jump).
// u2 + 1.0 is the same map u as u1 (mod 1) but with its own jump at lon 0
// instead of at lon 180; the maps repeat in u (polishTexture), so values just
// past 1.0 wrap to the map's left edge.
vec3 mapAt(sampler2D t, float lonDeg, float v) {
  float u1 = fract(lonDeg / 360.0 + 0.5);
  float u2 = fract(lonDeg / 360.0) - 0.5;
  float u = fwidth(u1) <= fwidth(u2) + 1e-6 ? u1 : u2 + 1.0;
  return texture2D(t, vec2(u, v)).rgb;
}
// Jupiter's map close in. px: degrees of latitude in a screen pixel. Nearer
// than the map's own pixels (0.1 degree) it is sharpened, and fine cloud
// streaks are modelled that follow the map's own swirls (its light and dark
// bend them), so they are only finer texture, never a new storm.
vec3 mapClose(sampler2D t, float lonDeg, float v, float px) {
  float mag = 1.0 - smoothstep(0.04, 0.11, px);
  vec3 m = mapAt(t, lonDeg, v);
  if (mag > 0.01) {
  float la = (v - 0.5) * 3.14159265, lo = radians(lonDeg);
  vec3 q = vec3(cos(la) * cos(lo), sin(la) * 5.0, cos(la) * sin(lo)) * 57.3;
  float n1 = vnoise(q * 2.1) - 0.5, n2 = vnoise(q * 2.7 + 19.0) - 0.5;
  // A small wander, so the map's square pixels do not show.
  float u = fract((lonDeg + n1 * 0.22 * mag) / 360.0 + 0.5);
  vec2 uv = vec2(u, v + n2 * 0.12 * mag / 180.0);
  m = textureLod(t, uv, 0.0).rgb;
  m += (m - textureLod(t, uv, 2.5).rgb) * 0.5 * mag;
  float g = m.g * 7.0 + m.b * 3.0;
  float d = (vnoise(q * 1.3 + g) - 0.5) * 0.7
          + (vnoise(q * 3.4 + g * 1.7) - 0.5) * 0.75 * (1.0 - smoothstep(0.03, 0.08, px))
          + (vnoise(q * 8.0 + g * 2.6) - 0.5) * 0.55 * (1.0 - smoothstep(0.012, 0.035, px));
  m = clamp(m * (1.0 + d * 0.13 * mag), 0.0, 1.0);
  }
  return m;
}
#ifdef SHAPE
// The same for a real shape, whose longitude comes from atan() and so jumps
// at 180 degrees: of two lookups (one jumping at 180, one at 0, the map
// repeating), keep the one with no jump here.
vec3 mapAtShape(sampler2D t, float lonDeg, float v) {
  float u1 = fract(lonDeg / 360.0 + 0.5);
  float u2 = fract(lonDeg / 360.0) + 0.5;
  float u = fwidth(u1) <= fwidth(u2) + 1e-6 ? u1 : u2;
  return texture2D(t, vec2(u, v)).rgb;
}
#endif
void main() {
  vec3 p = normalize(vLocal);
  // Longitude and latitude from the mesh's own UVs, not atan(): the sphere
  // has a duplicated seam column (u = 0 and u = 1), so these run smoothly
  // across 180 degrees and nothing that is sampled with them shows a seam.
  float lon = vUv.x * 360.0 - 180.0;
  float lat = vUv.y * 180.0 - 90.0;
#ifdef SHAPE
  // A real shape: the map is read at this point's planetocentric latitude
  // and longitude, worked out per pixel (no pinched poles); mapAtShape()
  // keeps the 180-degree seam clean.
  lat = degrees(asin(clamp(p.y, -1.0, 1.0)));
  lon = degrees(atan(-p.z, p.x));
#endif
  vec3 albedo;
  if (uMode > 5.5 && uMode < 6.5) {
    // Saturn: the bands drift at their measured winds, as on Jupiter below.
    float wind = (texture2D(uWinds, vec2((lat + 90.0) / 180.0, 0.5)).r - 0.5) * 90.0 * uWindSpan;
    vec3 a1 = mapAt(uColor, lon - wind * (uWindPhase - 0.5), vUv.y);
    vec3 a2 = mapAt(uColor, lon - wind * (fract(uWindPhase + 0.5) - 0.5), vUv.y);
    albedo = uReady > 0.5 ? toLin(mix(a2, a1, smoothstep(0.35, 0.65, 1.0 - abs(2.0 * uWindPhase - 1.0)))) : vec3(0.62, 0.52, 0.36);
  } else if (uMode > 6.5 && uMode < 7.5) {
    // Titan as it looks from outside: a smooth orange ball of haze. Up very
    // close, a faint hint of the surface the haze hides.
    albedo = vec3(0.72, 0.42, 0.14);
    albedo *= 0.94 + 0.08 * smoothstep(-0.6, 0.9, p.y); // the darker south hood
    if (uReady > 0.5 && uSurf > 0.0) albedo *= mix(1.0, 0.7 + 0.6 * toLin(texture2D(uColor, vUv).rgb).g, uSurf);
  } else if (uMode > 7.5 && uMode < 8.5) {
    // Titan "infrared": the Cassini ISS surface mosaic (near-infrared,
    // through the haze), shown in grey.
    albedo = uReady > 0.5 ? toLin(texture2D(uColor, vUv).rgb) : vec3(0.2);
  } else if (uMode > 8.5 && uMode < 9.5) {
    // Uranus and Neptune. The colour of each latitude comes from a table
    // (uWinds: Hubble's calibrated brightness and a measured spectrum, as the
    // eye would see it in sunlight; the last number is the latitude whose
    // wind carries these rows). The map holds what sits on top: clouds (red,
    // square root), broad waves in the bands (green), and blue, which falls
    // to 0 where one group of rows meets the next, so each cloud moves as one
    // piece and no edge shows between groups.
    float pr = clamp(90.0 - lat, 0.0, 180.0);
    float p0 = min(floor(pr), 179.0);
    vec4 c0 = texture2D(uWinds, vec2((p0 + 0.5) / 181.0, 0.5));
    vec4 c1 = texture2D(uWinds, vec2((p0 + 1.5) / 181.0, 0.5));
    vec3 prof = mix(c0.rgb, c1.rgb, pr - p0);
    float lonM = lon - iceShift(pr - p0 < 0.5 ? c0.a : c1.a);
    // Below Hubble's half-degree pixels: faint modelled wisps, drawn out
    // along the winds. Only the look of cloud edges and haze, no made-up storms.
    float la = radians(lat), lo = radians(lonM);
    vec3 q = vec3(cos(la) * cos(lo), sin(la) * 5.0, cos(la) * sin(lo));
    float n1 = vnoise(q * 11.0 + 3.7), n2 = vnoise(q * 27.0), n3 = vnoise(q * 66.0), n4 = vnoise(q * 150.0);
    float f3 = 1.0 - clamp(fwidth(lat) * 5.0 * 66.0 / 57.3, 0.0, 1.0), f4 = 1.0 - clamp(fwidth(lat) * 5.0 * 150.0 / 57.3, 0.0, 1.0);
    float wisp = (n1 - 0.5) * 0.4 + (n2 - 0.5) * 0.3 + (n3 - 0.5) * 0.2 * f3 + (n4 - 0.5) * 0.14 * f4;
    vec3 m = uReady > 0.5 ? mapAt(uColor, lonM + (n2 - 0.5) * 5.0 + (n3 - 0.5) * 2.0 * f3, vUv.y + ((n1 - 0.5) * 1.2 + (n3 - 0.5) * 0.5 * f3) / 180.0) : vec3(0.0, 0.5, 0.0);
    float cl = m.r * m.r * clamp(1.0 + wisp * 2.2, 0.0, 2.0);
    albedo = prof * (1.0 + (m.g - 0.5) * 0.12 + wisp * 0.045 * m.b);
    // The clouds are drawn 2.5 times their measured contrast, or the eye
    // would hardly find them.
    albedo += min(mix(vec3(dot(uIceCloud, vec3(0.4))), uIceCloud, 0.3) * 2.5 * cl, vec3(0.9) - min(albedo, 0.9));
    // Neptune's dark spots (real sightings): a dark oval with a soft edge.
    for (int i = 0; i < 4; i++) {
      vec4 s = uSpot[i];
      float k = uSpotA[i];
      if (k <= 0.0) continue;
      float dl = mod(lon - s.y + 540.0, 360.0) - 180.0;
      float q = length(vec2(dl / s.z, (lat - s.x) / s.w));
      albedo *= 1.0 - 0.55 * k * (1.0 - smoothstep(0.55, 1.0, q));
    }
  } else if (uMode > 10.5) {
    // Venus in ultraviolet (Akatsuki UVI, 365 nm): the cloud tops' dark and
    // bright markings, a real map carried round at the clouds' 4-day pace.
    // Shown in grey with a violet cast (ultraviolet has no colour of its own).
    float g = uReady > 0.5 ? mapAt(uColor, lon + uCloudLon, vUv.y).g : 0.6;
    albedo = toLin(vec3(mix(0.26, 1.0, g))) * vec3(0.9, 0.92, 1.0);
  } else if (uMode > 9.5) {
    // Webb's infrared view, wrapped on the globe (no drift: one moment in time).
    albedo = uReady > 0.5 ? toLin(texture2D(uColor, vUv).rgb) : vec3(0.3);
  } else if (uMode > 0.5 && uMode < 1.5) {
    // Venus's cloud deck: the whole top layer laps the planet in about four
    // days (super-rotation), sixty times faster than the ground turns.
    float cl = lon + uCloudLon;
    albedo = uReady > 0.5 ? toLin(mapAt(uColor, cl, vUv.y)) : vec3(0.75, 0.62, 0.4);
    float a = radians(uCloudLon);
    vec3 q = vec3(p.x * cos(a) + p.z * sin(a), p.y, -p.x * sin(a) + p.z * cos(a));
    // Fine streaks the map is too coarse to hold, stretched along the flow.
    vec3 s = q * vec3(1.0, 3.0, 1.0);
    float n = vnoise(s * 9.0) * 0.4 + vnoise(s * 23.0) * 0.28 + vnoise(s * 61.0) * 0.2 + vnoise(s * 160.0) * 0.12;
    float fw = clamp(fwidth(n) * 4.0, 0.0, 1.0);
    albedo *= 1.0 + (n - 0.5) * 0.34 * (1.0 - fw);
  } else if (uMode > 1.5 && uMode < 2.5) {
    albedo = vec3(0.16, 0.07, 0.02);
  } else if (uMode > 4.5 && uMode < 5.5) {
    // Each band drifts at its own wind speed, so the belts and zones slide
    // past each other. The map is a single snapshot, so the drift runs in
    // two staggered cycles that cross-fade (a flow map): every band keeps
    // moving, and no feature smears into a streak however long it runs.
    float wind = (texture2D(uWinds, vec2((lat + 90.0) / 180.0, 0.5)).r - 0.5) * 30.0;
    // The Red Spot is a closed vortex that keeps its shape between the
    // opposing jets on either side: no band drift inside it.
    float gl = mod(lon + uMapShift - uGrsMapLon + 540.0, 360.0) - 180.0;
    wind *= smoothstep(1.0, 1.7, length(vec2(gl / 11.0, (lat + 21.5) / 6.5)));
    float p1 = uWindPhase;
    float p2 = fract(uWindPhase + 0.5);
    float px = length(fwidth(p)) * 57.3;
    // A quick cross-fade: most of the time only one copy shows, and it is sharp.
    float w1 = smoothstep(0.35, 0.65, 1.0 - abs(2.0 * p1 - 1.0));
    vec3 a1 = mapClose(uColor, lon + uMapShift - wind * (p1 - 0.5) * uWindSpan, vUv.y, px);
    vec3 a2 = mapClose(uColor, lon + uMapShift - wind * (p2 - 0.5) * uWindSpan, vUv.y, px);
    albedo = uReady > 0.5 ? toLin(mix(a2, a1, w1)) : vec3(0.55, 0.45, 0.33);
  } else {
#ifdef SHAPE
    albedo = uReady > 0.5 ? toLin(mapAtShape(uColor, lon, lat / 180.0 + 0.5)) * uTint : vec3(0.12);
#else
    albedo = uReady > 0.5 ? toLin(texture2D(uColor, vUv).rgb) * uTint : vec3(0.12);
#endif
  }
  if (uDetailOn > 0.0) {
    float dl = mod(lon - uDetailBox.x + 720.0, 360.0);
    vec2 duv = vec2(dl / uDetailBox.z, (lat - uDetailBox.y) / uDetailBox.w);
    if (duv.x >= 0.0 && duv.x <= 1.0 && duv.y >= 0.0 && duv.y <= 1.0) {
      vec4 t4 = texture2D(uDetail, duv);
      vec3 t = t4.rgb;
      vec3 det;
      if (uFine.x > 0.0) {
        // Only what the tiles show below uFine.x degrees, as a ratio to
        // their own blur, on this map's blur of the same size: steps in tone
        // between a mosaic's photos are left behind. Gaps (black) add nothing.
        float ld = log2(uFine.x / (uDetailBox.z / uFine.z));
        float lm = max(log2(uFine.x / (360.0 / uFine.y)), 0.0);
        vec3 soft = toLin(textureLod(uDetail, duv, max(ld, 0.0)).rgb);
        vec3 wide = toLin(textureLod(uDetail, duv, max(ld, 0.0) + 2.0).rgb);
        vec3 k = clamp((toLin(t) + 0.004) / (soft + 0.004), 0.3, 2.5);
        if (uDetailColor < 0.5) k = vec3(k.g);
        vec3 low = toLin(textureLod(uColor, vUv, lm).rgb) * uTint;
        // Not where the tiles are no sharper than the map itself.
        float ok = smoothstep(lm, lm + 0.7, ld) * smoothstep(0.35, 0.65, (soft.g + 0.001) / (wide.g + 0.001)) * smoothstep(0.004, 0.012, soft.g);
        det = mix(albedo, low * k, ok);
      } else if (uDetailColor > 0.5 || (uMode > 2.5 && uMode < 3.5)) {
        det = toLin(t) * uDetailGain;
      } else if (uMode > 1.5 && uMode < 2.5) {
        // Radar brightness in the Magellan team's amber palette.
        float g = t.g;
        det = toLin(mix(vec3(0.08, 0.03, 0.0), vec3(1.0, 0.78, 0.38), smoothstep(0.02, 0.9, g)) * (0.35 + 0.75 * g));
      } else {
        float g = toLin(t).g * uDetailGain;
        float lum = max(dot(albedo, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
        if (uMode > 3.5) {
          // Mars CTX: images taken years apart under different light, so
          // their brightness jumps. Keep the colour map's brightness and take
          // the texture from CTX, held within reach of it, or sunlit slopes
          // tinted red burn out to neon.
          g = clamp(mix(lum, g, 0.7), lum * 0.35, lum * 1.9);
        }
        det = albedo / lum * g;
      }
      float edge = smoothstep(0.0, 0.04, duv.x) * smoothstep(0.0, 0.04, 1.0 - duv.x)
                 * smoothstep(0.0, 0.04, duv.y) * smoothstep(0.0, 0.04, 1.0 - duv.y);
      // Gaps in a mosaic (transparent) show the global map beneath.
      albedo = mix(albedo, det, edge * uDetailOn * t4.a);
    }
  }
#ifdef SHAPE
  vec3 N = normalize(uRot * normalize(vNrm));
#else
  vec3 N = normalize(uRot * p);
#endif
  vec3 V = normalize(uCam - vRel);
  float muG = dot(N, uSun);
  float mu = max(dot(N, V), 0.0);
  // Eclipses and moon shadows dim the direct sunlight.
  float shade = occlusion(vRel);
  // Saturn: the rings' shadow on the clouds (the ray to the Sun through the
  // ring plane, in the planet's own frame, equatorial radius 1).
  if (uRingOn > 0.5) shade *= ringTransmit(vec3(p.x, p.y * (1.0 - uFlat), p.z), normalize(uSun * uRot));
  float mu0 = max(muG, 0.0) * shade;
  vec3 col;
  if (uMode > 6.5 && uMode < 7.5) {
    // Titan's haze: thick and high, so the light runs well past the
    // terminator and the limb glows orange all round the lit side.
    float day = smoothstep(-0.25, 0.3, muG);
    float lit = pow(mu0, 0.7) + 0.06 * smoothstep(-0.3, 0.05, muG) * shade;
    col = albedo * lit * mix(0.75, 1.0, pow(mu, 0.3));
    col += vec3(0.78, 0.48, 0.2) * pow(1.0 - mu, 3.0) * 0.4 * day;
  } else if (uMode > 7.5 && uMode < 8.5) {
    // The infrared map: a map more than a photograph, lit softly.
    col = albedo * (0.25 + 1.0 * pow(mu0, 0.8)) * mix(0.6, 1.0, smoothstep(-0.2, 0.2, muG));
  } else if ((uMode > 0.5 && uMode < 1.5) || uMode > 10.5) {
    // Thick cloud: bright, soft limb darkening, light carried a little past
    // the terminator, and a pale haze toward the edge of the disc.
    float day = smoothstep(-0.12, 0.25, muG);
    float lit = pow(mu0, 0.75) * 1.05 + 0.04 * smoothstep(-0.15, 0.05, muG);
    col = albedo * lit * mix(0.8, 1.0, pow(mu, 0.35));
    col += vec3(0.9, 0.82, 0.66) * pow(1.0 - mu, 4.0) * 0.35 * day;
    col += albedo * 0.0006;
  } else if (uMode > 1.5 && uMode < 2.5) {
    // A map, not a photograph (radar sees through cloud and night alike):
    // evenly lit, shaded only enough to read as a globe.
    col = albedo * (0.5 + 0.6 * mu) * mix(0.55, 1.0, smoothstep(-0.2, 0.2, muG));
  } else if (uMode > 8.5 && uMode < 9.5) {
    // Uranus and Neptune: Hubble's measured edge darkening (Minnaert), one
    // number per colour: blue fades to the edge while red, soaked up by the
    // methane further in, does not, so the edge turns paler. Near the
    // terminator the law no longer holds: one shared number there.
    vec3 k = mix(vec3(0.8), uTint, 0.6 * smoothstep(0.0, 0.8, mu0));
    vec3 lit = pow(vec3(mu0), k) * pow(vec3(max(mu, 0.12)), k - 1.0);
    // A thick clear atmosphere: a soft terminator, a little light past it.
    lit *= smoothstep(-0.02, 0.12, muG);
    col = albedo * 0.88 * (min(lit, vec3(1.15)) + vec3(0.006, 0.010, 0.016) * smoothstep(-0.16, 0.05, muG) * shade);
    // Smooth gradients: half a level of noise hides the steps.
    col = toLin(toS(col) + (hash(vec3(gl_FragCoord.xy, 1.7)) - 0.5) / 255.0);
  } else if (uMode > 5.5 && uMode < 6.5) {
    // Saturn: a thicker haze than Jupiter's, so a softer terminator; the
    // brightest band stays below white.
    float lit = pow(mu0, 0.8) * smoothstep(-0.08, 0.1, muG) + 0.015 * smoothstep(-0.14, 0.04, muG) * shade;
    col = albedo * lit * mix(0.36, 1.0, pow(mu, 0.5)) * 0.98;
    // Sunlight thrown back by the rings: a dim glow on the night side, on the
    // half of the planet that faces their sunlit side.
    vec3 sl = normalize(uSun * uRot);
    float back = max(p.y * sign(sl.y), 0.0) * abs(sl.y);
    col += albedo * 0.05 * uRingOn * back * (1.0 - smoothstep(-0.1, 0.15, muG));
  } else if (uMode > 4.5) {
    // Jupiter: deep cloud. Strong limb darkening, a soft terminator (light
    // runs a little way round through the haze), no hard edge anywhere.
    float lit = pow(mu0, 0.85);
    lit = lit * smoothstep(-0.06, 0.08, muG) + 0.02 * smoothstep(-0.12, 0.04, muG) * shade;
    col = albedo * lit * mix(0.45, 1.0, pow(mu, 0.45)) * (uMode > 9.5 ? 0.9 : 1.25);
  } else if (uMode > 3.5) {
    // Mars: dusty rock under a thin sky. Rougher light than bare Moon rock,
    // the terminator a little softer, and a faint glow of twilight past it
    // from dust high in the air.
    float ls = 2.0 * mu0 / (mu0 + mu + 0.02);
    float brdf = mix(ls, mu0 * 1.6, 0.45);
    brdf *= smoothstep(-0.015, 0.035, muG);
    col = albedo * brdf * 1.2;
    float dusk = smoothstep(-0.14, 0.0, muG) * (1.0 - smoothstep(0.0, 0.18, muG));
    col += albedo * vec3(1.0, 0.78, 0.62) * 0.035 * dusk;
    float day = smoothstep(-0.1, 0.25, muG);
    col += vec3(0.72, 0.5, 0.36) * pow(1.0 - mu, 3.0) * 0.05 * day;
    col += albedo * uLamp * 1.05 * mu * (1.0 - smoothstep(-0.05, 0.12, muG));
  } else {
    // Bare rock, as on the Moon: Lommel-Seeliger with a little Lambert, and
    // a sharp terminator with no air to soften it.
    float ls = 2.0 * mu0 / (mu0 + mu + 0.02);
    float brdf = mix(ls, mu0 * 1.6, 0.3);
    float aa = fwidth(muG);
    brdf *= smoothstep(-aa, aa + 0.004, muG);
    col = albedo * brdf * 1.25;
    // Jupiter-shine on its moons' night sides, faint.
    col += albedo * 0.0015;
  }
  gl_FragColor = vec4(toS(col), 1.0);
  logFrag();
}
`
  );
  // A planet's upper haze (Venus, Mars): a thin glowing rim round the lit limb.
  let HAZE_FRAG = (
    /* glsl */
    `
precision highp float;
uniform mat3 uRot;
uniform vec3 uSun;
uniform vec3 uCam;
uniform float uShell;
uniform vec3 uHazeCol;
uniform float uHazeGain;
varying vec3 vLocal;
varying vec3 vRel;
${LOG_FRAG}
void main() {
  vec3 n = normalize(uRot * normalize(vLocal));
  vec3 V = normalize(uCam - vRel);
  // How close the line of sight passes to the centre, in planet radii.
  float c = dot(n, V);
  float b = uShell * sqrt(max(0.0, 1.0 - c * c));
  float h = (b - 1.0) / (uShell - 1.0);
  float glow = b < 1.0 ? exp(-(1.0 - b) * 60.0) : exp(-h * 4.0) * (1.0 - h);
  vec3 rim = normalize(n - V * c);
  float sun = smoothstep(-0.35, 0.3, dot(rim, uSun));
  vec3 col = uHazeCol * glow * sun * uHazeGain;
  gl_FragColor = vec4(col, 1.0);
  logFrag();
}
`
  );
  // (Performance pass, Dec 2026) How often each 3D body's position is worked
  // out. A body is recomputed when it would have moved about half a pixel on
  // screen at the current zoom (measured from its last two positions),
  // waiting no more than 60 s; a body that moves that much in under a second
  // (Io up close, a flyby) is recomputed every drawn frame. The body in focus
  // (or on the tour) is recomputed every frame, and so is everything after a
  // jump of the clock or when the camera gets much nearer. The Earth, its
  // layers, the ISS and the Moon are not on this clock: every drawn frame.
  let BodyClock = {
    focus: /* @__PURE__ */ new Set(),
    counts: {},
    since: performance.now(),
    reuse(pb, date, cam) {
      const W = pb._where;
      if (!W || !pb.placed) return null;
      const t = date.getTime();
      // The second pass of the same frame.
      if (t === W.t) return W;
      if (this.focus.has(pb.cfg.key)) return null;
      const now = performance.now();
      if (Math.abs(t - W.t - (now - W.perf)) > 2e3) return null;
      if (cam && cam.position.distanceTo(pb.pos) < W.camDist / 1.5) return null;
      return now - W.perf < W.every ? W : null;
    },
    computed(pb, date, cam, W) {
      const now = performance.now(), P = pb._where;
      const rel = pb.parentBody ? pb.pos.clone().sub(pb.parentBody.pos) : null;
      let every = 0;
      if (P && cam && P.perf < now) {
        const moved = (rel || pb.pos).distanceTo(P.rel || P.pos);
        const dist = Math.max(1, cam.position.distanceTo(pb.pos));
        const radPerPx = cam.fov * Math.PI / 180 / Math.max(1, VIEW.h || window.innerHeight);
        const pxPerSec = moved / dist / radPerPx / ((now - P.perf) / 1e3);
        // Performance mode: half as often (a pixel instead of half a pixel).
        const due = (state.performanceMode ? 1 : 0.5) / Math.max(1e-9, pxPerSec);
        every = due < 1 ? 0 : Math.min(60, due) * 1e3;
      }
      W.t = date.getTime();
      W.perf = now;
      W.every = every;
      W.rel = rel;
      W.pos = pb.pos.clone();
      W.camDist = cam ? cam.position.distanceTo(pb.pos) : Infinity;
      pb._where = W;
      this.counts[pb.cfg.key] = (this.counts[pb.cfg.key] || 0) + 1;
    }
  };
  // How close the camera is to a body, or will be once it gets there: the
  // sharp maps start loading when the flight starts, not when it ends.
  let headingDist = function headingDist(cfg, rig, dist) {
    if (!rig || rig.body !== cfg.key || !(rig.alt >= 0)) return dist;
    return Math.min(dist, rig.alt + cfg.R);
  };
  let PlanetBody = class {
    constructor(parent, cfg) {
      this.cfg = cfg;
      this.look = PLANET_LOOK[cfg.name];
      this.pos = new Vector3(1e8, 0, 0);
      this.rot = new Matrix3();
      this.rot4 = new Matrix4();
      this.ready = false;
      this.radius = cfg.R;
      this.visible = false;
      this.view = -1;
      this.mat = new ShaderMaterial({
        uniforms: {
          uColor: { value: null },
          uRot: { value: this.rot },
          uSun: { value: new Vector3(1, 0, 0) },
          uCam: { value: new Vector3() },
          uReady: { value: 0 },
          uMode: { value: 0 },
          uCloudLon: { value: 0 },
          uLamp: { value: 0 },
          uDetail: { value: null },
          uDetailBox: { value: new Vector4(0, 0, 1, 1) },
          uDetailOn: { value: 0 },
          uDetailGain: { value: 1 },
          uDetailColor: { value: 0 },
        uFine: { value: new Vector4(0, 4096, 1024, 0) },
          uTint: { value: new Vector3(...cfg.ice && cfg.ice.look ? cfg.ice.look.limbK : cfg.tint || [1, 1, 1]) },
          uIceCloud: { value: new Vector3(...cfg.ice && cfg.ice.look ? cfg.ice.look.cloud : [0, 0, 0]) },
          uMapShift: { value: 0 },
          uWinds: { value: cfg.ice && cfg.ice.look ? iceLookTex(cfg.ice.look) : cfg.key === "saturn" ? windTex(SATURN_WINDS, cfg.R, 90, cfg.flat) : cfg.winds ? windTex(JUPITER_WINDS, RJ_KM, 30, 0) : null },
          uWindPhase: { value: 0 },
          uWindSpan: { value: 0.3 },
          uGrsMapLon: { value: cfg.grsMapLon || 0 },
          uOcc: { value: [new Vector4(), new Vector4(), new Vector4(), new Vector4()] },
          uSunAng: { value: 5e-3 },
          uFlat: { value: cfg.flat || 0 },
          uSurf: { value: 0 },
          uRingTex: { value: null },
          uRingR: { value: new Vector2(1.2, 2.3) },
          uRingOn: { value: 0 },
          uIce: { value: new Vector4(1, cfg.R, 0, cfg.key === "neptune" ? 1 : 0) },
          uIceFlat: { value: 1 - (cfg.flat || 0) },
          uSpot: { value: [new Vector4(), new Vector4(), new Vector4(), new Vector4()] },
          uSpotA: { value: new Vector4() },
          logDepthBufFC: { value: 1 }
        },
        vertexShader: PLANET_BODY_VERT,
        fragmentShader: PLANET_BODY_FRAG
      });
      materials.push(this.mat);
      // Bodies whose shadows can fall here, and (for a moon) the planet.
      this.occluders = [];
      this.parentBody = null;
      // A moon's orbit, drawn round its planet while you are in that system:
      // a circle in its equator (the Galilean moons, Phobos, Deimos, Charon),
      // or traced from its orbit model (cfg.orbitPts: the Saturn system,
      // whose orbits are tilted ellipses in their own Laplace planes).
      if (cfg.parent) {
        const pts = [];
        if (!cfg.orbitPts) {
          for (let i = 0; i <= 256; i++) {
            const a = i / 256 * Math.PI * 2;
            pts.push(new Vector3(Math.cos(a), 0, Math.sin(a)));
          }
        }
        // Relative to the "moon" rung of LINES: tier 1 (0.35) the full rung,
        // tiers 2 and 3 a little fainter, still above the small bodies' rung.
        this.orbitAlpha = 0.5 + 0.5 * Math.min(1, (cfg.orbitAlpha || 0.35) / 0.35);
        this.orbit = makeOrbitLine(pts.length ? pts : [[1, 0, 0], [1, 0, 0]], 10075340, this.orbitAlpha, cfg.lineClass || "moon", cfg.key);
        this.orbit.frustumCulled = false;
        this.orbit.matrixAutoUpdate = false;
        this.orbit.visible = false;
        this._tracedAt = -Infinity;
        parent.add(this.orbit);
      }
      // One sphere mesh shared by all bodies of a size class.
      const seg = cfg.seg || 160;
      PlanetBody._geos = PlanetBody._geos || {};
      const geo = PlanetBody._geos[seg] || (PlanetBody._geos[seg] = makeSphere(seg, seg / 2));
      this.mesh = new Mesh(geo, this.mat);
      this.mesh.frustumCulled = false;
      this.mesh.matrixAutoUpdate = false;
      this.mesh.visible = false;
      this.mesh.name = cfg.key;
      parent.add(this.mesh);
      if (cfg.haze) {
        this.shell = cfg.haze.shell;
        this.hazeMat = new ShaderMaterial({
          uniforms: {
            uRot: { value: this.rot },
            uSun: this.mat.uniforms.uSun,
            uCam: { value: new Vector3() },
            uShell: { value: this.shell },
            uHazeCol: { value: new Vector3(...cfg.haze.color) },
            uHazeGain: { value: cfg.haze.gain },
            logDepthBufFC: { value: 1 }
          },
          vertexShader: PLANET_BODY_VERT,
          fragmentShader: HAZE_FRAG,
          transparent: true,
          blending: AdditiveBlending,
          depthWrite: false
        });
        materials.push(this.hazeMat);
        this.haze = new Mesh(makeSphere(96, 48), this.hazeMat);
        this.haze.frustumCulled = false;
        this.haze.matrixAutoUpdate = false;
        this.haze.visible = false;
        this.haze.renderOrder = cfg.ring === true ? 0.5 : 2; // under Saturn's rings
        parent.add(this.haze);
      }
      // Saturn's rings, and their shadow on the planet.
      // Uranus and Neptune: their narrow rings (cfg.ring is the ring set).
      if (cfg.ring && typeof SaturnRings === "function") {
        const RC = cfg.ring === true ? SATURN_RING : cfg.ring;
        this.rings = new SaturnRings(parent, RC);
        this.mat.uniforms.uRingR.value.set(RC.rIn / RC.req, RC.rOut / RC.req);
      }
      this._tmpV = new Vector3();
      this.setView(0);
    }
    // The close-zoom loader (every big map goes through here, the Moon's
    // too): a sharper map while the camera is close (cfg.tex.hi within
    // cfg.tex.near km). Decoded off the main thread. Once the camera pulls
    // back past 1.6 times that, or the body leaves the screen, it is kept
    // for a minute (coming back is instant), then freed from the GPU; the
    // browser cache keeps the file. Performance mode, and quality below High
    // for the maps with tex.half: half the width.
    _lod(dist) {
      const T = this.cfg.tex;
      const u = this.mat.uniforms;
      // A view with a map of its own (Webb's) has no sharper version.
      const v = this.cfg.views && this.cfg.views[this.view];
      const want = !(v && v.noHi) && (dist < T.near || (this._hiState && dist < T.near * 1.6));
      this._hiState = want;
      const now = performance.now();
      if (want) this._hiSeen = now;
      if (want && !this._hiTex && !this._hiBusy && this.ready) {
        this._hiBusy = true;
        const url = T.hi;
        textureFromUrl(url, state.performanceMode || (T.half && (state.quality | 0) < 2) ? 0.5 : 0).then((t) => {
          this._hiBusy = false;
          if (!t) return;
          if (!this._hiState || !this.ready) {
            t.dispose();
            return;
          }
          this._loTex = u.uColor.value;
          this._hiTex = dropCanvasAfterUpload(polishTexture(t, true));
          u.uColor.value = this._hiTex;
          sources[this.cfg.key + "MapHD"] = `${url}, ${t.image ? t.image.width : "?"} px`;
        }).catch((err) => {
          this._hiBusy = false;
          note(err);
        });
      }
      if (!want && this._hiTex && now - (this._hiSeen || 0) > 6e4) this._dropHi();
    }
    _dropHi() {
      const u = this.mat.uniforms;
      if (this._hiTex) {
        if (u.uColor.value === this._hiTex) u.uColor.value = this._loTex || null;
        this._hiTex.dispose();
      }
      this._hiTex = null;
      this._loTex = null;
      this._hiState = false;
      delete sources[this.cfg.key + "MapHD"];
    }
    // Pick one of the body's views (Mercury: MESSENGER or enhanced colour;
    // Venus: clouds or the Magellan radar surface).
    setView(i) {
      const views = this.cfg.views;
      i = (i | 0) % views.length;
      if (i === this.view) return;
      this.view = i;
      const v = views[i];
      this.layer = v.layer;
      this.mat.uniforms.uMode.value = v.mode;
      this.mat.uniforms.uDetailColor.value = v.layer && v.layer.color ? 1 : 0;
      this.mat.uniforms.uDetailOn.value = 0;
      this._det = null;
      if (this._map !== v.map) {
        this._dropHi();
        this._map = v.map;
        this.ready = false;
        this.mat.uniforms.uReady.value = 0;
        this._mapWanted = true;
        // The big map built from tiles was replaced: build it again if wanted.
        this._baseHD = false;
      }
    }
    // The same without a blank moment (the tour): the new map is loaded first.
    async softView(i) {
      const v = this.cfg.views[i];
      if (!v || i === this.view) return;
      const same = v.map === this._map;
      const t = same || !v.map ? null : await textureFromUrl(v.map);
      if (!same && !t) return;
      const old = this.mat.uniforms.uColor.value;
      this.setView(i);
      if (same) return;
      this.mat.uniforms.uColor.value = polishTexture(t, true);
      if (old && old !== t && !old.userData.shared) old.dispose();
      this.mat.uniforms.uReady.value = 1;
      this.ready = true;
      this._mapWanted = false;
      if (this.cfg.base && !this._baseHD && !v.ownMap) this._loadBaseHD();
    }
    _release() {
      this._dropHi();
      // A real shape (Phobos, Deimos) goes too: back to the sphere.
      if (this.cfg.shape && typeof mmShapeRelease === "function") mmShapeRelease(this);
      const u = this.mat.uniforms;
      const t = u.uColor.value;
      u.uColor.value = null;
      if (t && !t.userData.shared) t.dispose();
      const d = u.uDetail && u.uDetail.value;
      if (d && d.isTexture) {
        u.uDetail.value = null;
        d.dispose();
      }
      this._det = null;
      u.uReady.value = 0;
      this.ready = false;
      this._baseHD = false;
      this._mapWanted = true;
    }
    async _loadMap() {
      this._mapWanted = false;
      const url = this._map;
      // No small map of its own (the Galilean moons): straight to the big one.
      if (!url) {
        if (this.cfg.base && !this._baseHD) this._loadBaseHD();
        return;
      }
      try {
        const t = await textureFromUrl(url);
        if (!t) throw new Error(`${this.cfg.name} map did not load`);
        if (url !== this._map) return;
        const old = this.mat.uniforms.uColor.value;
        this.mat.uniforms.uColor.value = polishTexture(t, true);
        if (old && old !== t) old.dispose();
        this.mat.uniforms.uReady.value = 1;
        this.ready = true;
        // A view with a whole map of its own (Io's Juno changes) keeps it.
        if (this.cfg.base && !this._baseHD && !this.cfg.views[this.view].ownMap) this._loadBaseHD();
      } catch (err) {
        note(err);
      }
    }
    // A sharper global map, put together from Trek tiles (level z: 2^(z+1)
    // by 2^z tiles of 256 px), over the small map.
    async _loadBaseHD() {
      if (this._baseBusy) return;
      this._baseBusy = true;
      const B = this.cfg.base;
      try {
        // One whole image, redrawn at most 4096 wide: turned so the map
        // starts at 180 W (B.shift: degrees to turn it by), with the parts
        // that were never seen (B.fill) given the map's average tone.
        if (B.url && (B.shift || B.fill)) {
          const bmp = await loadBitmap(B.url);
          if (!bmp) throw new Error(`${this.cfg.name} map did not load`);
          const W = Math.min(4096, bmp.width), H = W / 2;
          const canvas = document.createElement("canvas");
          canvas.width = W;
          canvas.height = H;
          const g = canvas.getContext("2d", { willReadFrequently: true });
          const dx = Math.round((B.shift || 0) / 360 * W);
          for (const off of [-W, 0, W]) g.drawImage(bmp, dx + off, 0, W, H);
          if (bmp.close) bmp.close();
          if (B.fill) {
            const img = g.getImageData(0, 0, W, H);
            const d = img.data;
            let sr = 0, sg = 0, sb = 0, n = 0;
            for (let i = 0; i < d.length; i += 64) {
              if (d[i] + d[i + 1] + d[i + 2] > 60) {
                sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; n++;
              }
            }
            const f = B.fill / Math.max(1, n);
            const fr = sr * f, fg = sg * f, fb = sb * f;
            for (let i = 0; i < d.length; i += 4) {
              const s = d[i] + d[i + 1] + d[i + 2];
              if (s < 45) {
                // Blended over the last few levels, so the edge is soft.
                const t = Math.min(1, s / 45);
                d[i] = fr + (d[i] - fr) * t;
                d[i + 1] = fg + (d[i + 1] - fg) * t;
                d[i + 2] = fb + (d[i + 2] - fb) * t;
              }
            }
            g.putImageData(img, 0, 0);
          }
          const tex = dropCanvasAfterUpload(polishTexture(new CanvasTexture(canvas), true));
          const old = this.mat.uniforms.uColor.value;
          this.mat.uniforms.uColor.value = tex;
          if (old && old !== tex) old.dispose();
          this.mat.uniforms.uReady.value = 1;
          this.ready = true;
          this._baseHD = true;
          sources[this.cfg.key + "Map"] = `${B.label}, ${W} x ${H}`;
          return;
        }
        // No map exists (Deimos): an even grey, softly mottled.
        // The small moons with no map share one grey texture.
        if (B.plain && B.shared && PlanetBody._plainTex) {
          this.mat.uniforms.uColor.value = PlanetBody._plainTex;
          this.mat.uniforms.uReady.value = 1;
          this.ready = true;
          this._baseHD = true;
          return;
        }
        if (B.plain) {
          const W = B.shared ? 512 : 1024, H = W / 2;
          const canvas = document.createElement("canvas");
          canvas.width = W;
          canvas.height = H;
          const g = canvas.getContext("2d");
          const [r, gg, b] = B.plain;
          g.fillStyle = `rgb(${r},${gg},${b})`;
          g.fillRect(0, 0, W, H);
          let seed = 7;
          const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
          // B.smooth: no mottling at all (bodies never seen up close: nothing
          // is drawn that nobody has observed).
          for (let k = 0; k < (B.smooth ? 0 : 2500); k++) {
            const x = rnd() * W, y = H * (0.5 + Math.asin(rnd() * 2 - 1) / Math.PI), s = 1 + rnd() ** 4 * 14;
            const v = rnd() < 0.5 ? 0 : 255;
            g.fillStyle = `rgba(${v},${v},${v},${0.012 + rnd() * 0.025})`;
            g.beginPath();
            g.ellipse(x, y, s / Math.max(0.15, Math.cos((y / H - 0.5) * Math.PI)), s, 0, 0, Math.PI * 2);
            g.fill();
          }
          const tex = dropCanvasAfterUpload(polishTexture(new CanvasTexture(canvas), true));
          if (B.shared) {
            tex.userData.shared = true;
            PlanetBody._plainTex = tex;
          }
          this.mat.uniforms.uColor.value = tex;
          this.mat.uniforms.uReady.value = 1;
          this.ready = true;
          this._baseHD = true;
          if (!B.shared) sources[this.cfg.key + "Map"] = B.label;
          return;
        }
        // One whole image (Jupiter's Cassini map).
        if (B.url) {
          const t = await textureFromUrl(B.url);
          if (!t) throw new Error(`${this.cfg.name} map did not load`);
          const old = this.mat.uniforms.uColor.value;
          this.mat.uniforms.uColor.value = polishTexture(t, true);
          if (old && old !== t) old.dispose();
          this.mat.uniforms.uReady.value = 1;
          this.ready = true;
          this._baseHD = true;
          sources[this.cfg.key + "Map"] = `${B.label}, ${t.image.width} x ${t.image.height}`;
          return;
        }
        const cols = 2 ** (B.z + 1);
        const rows = 2 ** B.z;
        const canvas = document.createElement("canvas");
        canvas.width = cols * 256;
        canvas.height = rows * 256;
        const g = canvas.getContext("2d");
        const cur = this.mat.uniforms.uColor.value;
        if (cur && cur.image) g.drawImage(cur.image, 0, 0, canvas.width, canvas.height);
        let got = 0;
        const jobs = [];
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            jobs.push(fetch(`${B.trek}/${B.z}/${r}/${c}.${B.ext}`).then((res) => res.ok ? res.blob() : null).then((b) => b ? createImageBitmap(b) : null).then((bmp) => {
              if (!bmp) return;
              g.drawImage(bmp, c * 256, r * 256, 256, 256);
              if (bmp.close) bmp.close();
              got += 1;
            }).catch(() => {
            }));
          }
        }
        await Promise.all(jobs);
        if (got < jobs.length * 0.9) throw new Error(`${this.cfg.name} map: ${got} of ${jobs.length} tiles`);
        if (this.cfg.views[this.view].ownMap) return; // switched meanwhile to a view with its own map
        const tex = dropCanvasAfterUpload(polishTexture(new CanvasTexture(canvas), true));
        const old = this.mat.uniforms.uColor.value;
        this.mat.uniforms.uColor.value = tex;
        if (old && old !== tex) old.dispose();
        this.mat.uniforms.uReady.value = 1;
        this.ready = true;
        this._baseHD = true;
        sources[this.cfg.key + "Map"] = `${B.label}, ${canvas.width} x ${canvas.height}`;
      } catch (err) {
        note(err);
      } finally {
        this._baseBusy = false;
      }
    }
    _hide() {
      this.visible = this.mesh.visible = false;
      this.placed = false;
      if (this.haze) this.haze.visible = false;
      if (this.orbit) this.orbit.visible = false;
      if (this.rings) this.rings.update(this, null);
    }
    // In the same planet's system: the planet itself or one of its moons.
    _family(key) {
      if (!key) return false;
      const home = this.cfg.parent || this.cfg.key;
      const pb = this.all && this.all[key];
      return key === home || !!(pb && pb.cfg.parent === home);
    }
    update(sky2, settings, camera2, rig2) {
      const cfg = this.cfg;
      const date = sky2.date;
      let rotQ = null;
      const toWorld = (v) => geographicFromEquatorial(RotateVector(rotQ || (rotQ = rotationEqjEqd(date)), v), sky2.gast).normalize();
      let pole, prime, deg = 0;
      let X, Y, Z;
      // Where it is and how it is turned: worked out again only when due
      // (BodyClock: when it would have moved half a pixel on screen).
      const W = BodyClock.reuse(this, date, camera2);
      if (W) {
        if (cfg.parent) {
          const par = this.parentBody;
          if (!par || !par.placed) return this._hide();
          if (cfg.lazy && !(rig2 && (this._family(rig2.body) || this._family(rig2.tourFrom))) && (!camera2 || camera2.position.distanceTo(par.pos) > 6e7)) return this._hide();
          this.pos.copy(par.pos).add(W.rel);
        }
        ({ pole, prime, deg, X, Y, Z } = W);
      } else {
      if (cfg.parent) {
        // A moon: placed round its planet, as the planet is seen from Earth
        // (the light left both at the same moment, minutes ago).
        const par = this.parentBody;
        if (!par || !par.placed) return this._hide();
        // Moons of a far-off planet that is not being looked at: skip them
        // (there are dozens of Saturn's), so the rest of the view costs no more.
        if (cfg.lazy && !(rig2 && (this._family(rig2.body) || this._family(rig2.tourFrom))) && (!camera2 || camera2.position.distanceTo(par.pos) > 6e7)) return this._hide();
        const tl = new Date(date.getTime() - par.lightSec * 1e3);
        this._tl = tl;
        const st = cfg.state ? cfg.state(tl) : cfg.circ ? circState(cfg.circ, tl) : galileanState(tl)[cfg.moon];
        // A dwarf planet's moon with no data yet.
        if (!st) return this._hide();
        this.pos.copy(par.pos).addScaledVector(toWorld(st.dir), st.r);
        this.orbitR = st.a;
        this.lightSec = par.lightSec;
        ({ pole, prime } = st);
      } else {
        let b = sky2.bodies && sky2.bodies.find((x) => x.name === cfg.name);
        // Pluto, Uranus and Neptune are not among the sky's planets: worked
        // out here.
        if (!b && cfg.geo) {
          // Every two seconds: the Earth moves 60 km in that time, so the
          // view does not jump (once a minute it moved 1,800 km at a time).
          if (!this._geo || Math.abs(this._geoAt - date.getTime()) > 2e3) {
            this._geo = geoDir(cfg.geo, date);
            this._geoAt = date.getTime();
          }
          b = this._geo;
        }
        // Dwarf planets and big asteroids: their live Horizons position
        // (saturn-src/70-smallbodies.js), with the same light-time.
        if (!b && cfg.helio) b = cfg.helio(sky2);
        const look = this.look;
        if (!b || !b.distKm || !look) return this._hide();
        this.pos.copy(b.dir).multiplyScalar(b.distKm);
        // Turned as it was when the light we see left it.
        this.lightSec = b.distKm / 299792.458;
        ({ pole, prime } = planetAxesEqj(look, new Date(date.getTime() - this.lightSec * 1e3)));
        deg = look.deg;
      }
      this.placed = true;
      X = toWorld(prime);
      Y = toWorld(pole);
      X.addScaledVector(Y, -X.dot(Y)).normalize();
      Z = new Vector3().crossVectors(X, Y);
      this.rot.set(X.x, Y.x, Z.x, X.y, Y.y, Z.y, X.z, Y.z, Z.z);
      BodyClock.computed(this, date, camera2, { pole, prime, deg, X, Y, Z });
      }
      const u = this.mat.uniforms;
      const sunPos = sky2.sunDir.clone().multiplyScalar(sky2.sunDistKm);
      u.uSun.value.copy(sunPos).sub(this.pos).normalize();
      const fine = this.layer && this.layer.fine && u.uDetail.value && u.uColor.value;
      u.uFine.value.x = fine ? 0.36 : 0;
      if (fine) {
        const im = u.uColor.value.image, dm = u.uDetail.value.image;
        u.uFine.value.y = (u.uColor.value.userData.size || [im && im.width])[0] || 1024;
        if (dm && dm.width) u.uFine.value.z = dm.width;
      }
      u.uSunAng.value = SUN_R / Math.max(1, sunPos.distanceTo(this.pos));
      // The pass before the camera moves: where it is is all that is needed.
      if (!rig2) return;
      // Drawn here, rather than as the sky globe, while it is the body in
      // focus or the camera is near enough that its true size is the bigger.
      // Never drawn smaller than the sky globe, so the hand-over is seamless.
      // A moon has no sky globe: drawn at true size while you are anywhere
      // in its planet's system, or within a few million km of it.
      const dist = camera2 ? camera2.position.distanceTo(this.pos) : this.pos.length();
      const tanD = Math.tan(deg * Math.PI / 180);
      // By default nothing is drawn bigger than it is: a point of light
      // (Sky._dots) stands in until the true disc is more than a speck. The
      // place a tour is leaving stays drawn too, with its moons.
      const big = !!settings.bigPlanets, px = cfg.R / Math.max(1, dist) / pixelAngle(camera2);
      const k = cfg.parent || !big ? 1 : Math.max(1, dist * tanD / cfg.R);
      const fam = this._family(rig2.body) || this._family(rig2.tourFrom);
      const near = cfg.parent ? fam || dist < 3e7 : big ? dist * tanD < cfg.R : px > 0.6;
      const on = settings.showPlanets3d !== false && (rig2.body === cfg.key || rig2.tourFrom === cfg.key || near);
      this.visible = on;
      this.mesh.visible = on;
      const hz = cfg.haze;
      if (this.haze) this.haze.visible = on && (hz.onlyMode === void 0 || this.mat.uniforms.uMode.value === hz.onlyMode);
      if (this.orbit) this.orbit.visible = on && settings.showOrbits !== false && fam;
      // Orbit lines fade out as the camera closes in on the body in focus,
      // and come back as it pulls out.
      if (this.orbit && this.orbit.visible) {
        const fb = this.all && this.all[rig2.body];
        let fade = 1;
        if (fb && fb.placed && camera2) {
          const x = camera2.position.distanceTo(fb.pos) / fb.cfg.R;
          fade = Math.max(0, Math.min(1, (x - 3) / 7));
          fade = fade * fade * (3 - 2 * fade);
          // Far from the focus: an orbit many times wider than the camera's
          // distance from the planet (the outer moons, seen from the inner
          // ones) fades out, so close views are not crossed by big rings.
          const par = this.parentBody;
          const a = this.orbitR || 0;
          if (par && par.pos && a > 0) {
            const D = Math.max(1, camera2.position.distanceTo(par.pos));
            fade *= 1 - smooth01((a / D - 4) / 10);
          }
        }
        this.orbit.material.opacity = this.orbitAlpha * fade;
        if (fade <= 0.01) this.orbit.visible = false;
      }
      if (!on) {
        this.mat.uniforms.uDetailOn.value = 0;
        // Off screen for a minute: the sharper map goes too.
        if (this._hiTex && performance.now() - (this._hiSeen || 0) > 6e4) this._dropHi();
        // Out of view for two minutes: give its maps back; they load again
        // when it is next in view.
        const nowMs = performance.now();
        if (!this._offSince) this._offSince = nowMs;
        else if (nowMs - this._offSince > 12e4 && this.ready && !this._baseBusy) this._release();
        if (this.rings) this.rings.update(this, null);
        return;
      }
      this._offSince = 0;
      if (this._mapWanted && (big || px > 2 || fam)) this._loadMap();
      const near2 = headingDist(cfg, rig2, dist);
      if (cfg.tex) this._lod(near2);
      // Phobos and Deimos: their real shapes, the finer one only when close.
      if (cfg.shape && typeof mmShapeLod === "function") mmShapeLod(this, near2);
      const R = cfg.R * k;
      // Jupiter is 6.5% flatter at the poles.
      const Rp = R * (1 - (cfg.flat || 0));
      this.scale = k;
      this.radius = R;
      // Phobos and Deimos are lumpy: an ellipsoid, long axis toward Mars.
      const ax = cfg.axes ? cfg.axes.map((v) => v / cfg.R) : [1, 1, 1];
      // Until its real shape loads; the shape itself is in km already.
      const sh = this._shapeOn;
      const Rx = sh ? 1 : R * ax[0], Ry = sh ? 1 : Rp * ax[1], Rz = sh ? 1 : R * ax[2];
      this.rot4.set(
        X.x * Rx, Y.x * Ry, Z.x * Rz, this.pos.x,
        X.y * Rx, Y.y * Ry, Z.y * Rz, this.pos.y,
        X.z * Rx, Y.z * Ry, Z.z * Rz, this.pos.z,
        0, 0, 0, 1
      );
      // The moon's orbit: a ring in its equator plane round the planet, or
      // its traced orbit (ICRF, planet-centred) turned into the world frame.
      if (this.orbit && this.orbit.visible && cfg.orbitPts) {
        const tl = this._tl.getTime();
        const P0 = this.parentBody.pos;
        if (Math.abs(tl - this._tracedAt) > Math.max(36e5, (cfg.P || 1) * 864e5 / 90)) {
          this._tracedAt = tl;
          this.orbit.setPoints(cfg.orbitPts(this._tl));
        }
        const EX = toWorld({ x: 1, y: 0, z: 0 }), EY = toWorld({ x: 0, y: 1, z: 0 }), EZ = toWorld({ x: 0, y: 0, z: 1 });
        this.orbit.matrix.set(EX.x, EY.x, EZ.x, P0.x, EX.y, EY.y, EZ.y, P0.y, EX.z, EY.z, EZ.z, P0.z, 0, 0, 0, 1);
        this.orbit.matrixWorldNeedsUpdate = true;
      } else if (this.orbit && this.orbit.visible) {
        const a = this.orbitR;
        const P = this.parentBody.pos;
        this.orbit.matrix.set(
          X.x * a, Y.x * a, Z.x * a, P.x,
          X.y * a, Y.y * a, Z.y * a, P.y,
          X.z * a, Y.z * a, Z.z * a, P.z,
          0, 0, 0, 1
        );
        this.orbit.matrixWorldNeedsUpdate = true;
      }
      // Shadows: where the other bodies are, from this one's centre. With
      // more than four that could cast one (Saturn's moons on Saturn), the
      // four whose shadow lines pass closest.
      const occ = u.uOcc.value;
      let cast = this.occluders;
      if (cast.length > 4) {
        const S = u.uSun.value;
        const near = [];
        for (const o of cast) {
          if (!o.placed) continue;
          const c = this._tmpV.copy(o.pos).sub(this.pos);
          const t = c.dot(S);
          if (t <= 0) continue;
          const miss = c.addScaledVector(S, -t).length() - o.cfg.R - cfg.R;
          if (miss < t * u.uSunAng.value + cfg.R) near.push([miss, o]);
        }
        near.sort((a2, b2) => a2[0] - b2[0]);
        cast = near.slice(0, 4).map((x) => x[1]);
      }
      for (let i = 0; i < 4; i++) {
        const o = cast[i];
        if (o && o.placed) occ[i].set(o.pos.x - this.pos.x, o.pos.y - this.pos.y, o.pos.z - this.pos.z, o.cfg.R);
        else occ[i].set(0, 0, 0, 0);
      }
      // Titan: a faint hint of the surface through the haze, only up close.
      if (u.uMode.value === 7) {
        const x = dist / cfg.R;
        u.uSurf.value = 0.3 * (1 - Math.max(0, Math.min(1, (x - 1.3) / 1.7)));
      }
      // Jupiter's map turned so the Great Red Spot is where it is now: its
      // System II longitude, measured from the middle of the disc we see.
      if (cfg.grsMapLon !== void 0) {
        const se = this.latLonOfDir(this.pos.clone().negate());
        const grsLon = se.lon + jupiterCM2(date) - grsLongitudeII(date);
        u.uMapShift.value = ((cfg.grsMapLon - grsLon) % 360 + 360) % 360;
      }
      // The band drift's cycle: 7.2 hours, worked out in doubles here.
      if (cfg.winds) {
        const days = (date.getTime() - Date.UTC(2e3, 0, 1, 12)) / 864e5;
        u.uWindPhase.value = (days / u.uWindSpan.value % 1 + 1) % 1;
      }
      this.mesh.matrix.copy(this.rot4);
      this.mesh.matrixWorldNeedsUpdate = true;
      // Camera relative to the centre, worked out in doubles.
      if (camera2) u.uCam.value.copy(camera2.position).sub(this.pos);
      if (this.haze) {
        const s = this.shell;
        const m = this.rot4.clone();
        for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) m.elements[i] *= s;
        this.haze.matrix.copy(m);
        this.haze.matrixWorldNeedsUpdate = true;
        this.hazeMat.uniforms.uCam.value.copy(u.uCam.value);
        this.hazeMat.uniforms.uShell.value = s;
      }
      // Venus's clouds run west round the planet in about four days, against
      // the ground's own slow turn (243 days, also westward).
      const days = (date.getTime() - Date.UTC(2e3, 0, 1, 12)) / 864e5;
      u.uCloudLon.value = (days * (360 / 4 - 1.4813688)) % 360;
      // The Akatsuki ultraviolet map holds the clouds where they were at its
      // epoch: carried on at the same rate since then.
      if (u.uMode.value === 11) u.uCloudLon.value = (((date.getTime() - VENUS_UV_EPOCH) / 864e5) * (360 / 4 - 1.4813688)) % 360;
      // Uranus and Neptune: how far the winds have carried the clouds since
      // Hubble took the map, Neptune's dark spots, and the Adams ring arcs.
      if (cfg.ice) {
        const S = ICE_SHAPE[cfg.key];
        // As it was when the light we see left it (about 3 and 4 hours ago).
        const tl = date.getTime() - this.lightSec * 1e3;
        u.uIce.value.x = S.sign;
        u.uIce.value.z = cfg.ice.t0 ? (tl - cfg.ice.t0) / 864e5 : 0;
        const A = u.uSpotA.value;
        A.set(0, 0, 0, 0);
        (cfg.ice.spots || []).slice(0, 4).forEach((s, i) => {
          const age = (tl - s.t) / 864e5;
          if (!(age > -1 && age < 2.2 * 365.25)) return;
          // Seen, then fading out over the months to about two years.
          const k = 1 - Math.min(1, Math.max(0, (age - 1.5 * 365.25) / (0.6 * 365.25)));
          const lon = s.lon + iceDriftDegDay(cfg.key, s.latg) * age;
          u.uSpot.value[i].set(s.beta, ((lon % 360) + 540) % 360 - 180, s.hl, s.hb);
          A.setComponent(i, k);
        });
        if (this.rings && this.rings.cfg.narrow) {
          const x = dist / cfg.R;
          const closeK = 1 - Math.max(0, Math.min(1, (x - 6) / 6));
          let arcs = null;
          if (cfg.key === "neptune") {
            // Arc longitudes count from the ascending node of Neptune's equator
            // on the J2000 Earth equator: that node in the planet's own frame.
            const pl = pole, nl = Math.hypot(pl.x, pl.y) || 1;
            const nW = toWorld({ x: -pl.y / nl, y: pl.x / nl, z: 0 });
            const nodeLon = Math.atan2(-nW.dot(Z), nW.dot(X));
            const L0 = adamsFraterniteLon(new Date(tl)) * Math.PI / 180;
            arcs = ADAMS_ARCS.map((a) => ({ lon: nodeLon + L0 + a.off * Math.PI / 180, half: a.half * Math.PI / 180, b: a.b }));
          }
          this.rings.setNarrow(closeK, arcs);
        }
      }
      if (this.rings) {
        this.rings.setDetail(!!(cfg.tex && this._hiState));
        this.rings.update(this, camera2);
        const rt = this.rings.texture;
        u.uRingTex.value = rt || null;
        u.uRingOn.value = rt ? 1 : 0;
      }
      this._detail(rig2);
    }
    // A good first view: half way between the Sun and the Earth as seen from
    // the planet, so it shows a lit half rather than a thin crescent.
    subEarth() {
      const toEarth = this.pos.clone().negate().normalize();
      return this.latLonOfDir(toEarth);
    }
    homeDir() {
      const toSun = this.mat.uniforms.uSun.value.clone();
      // A moon: from its outer side, half lit, its planet in the background.
      if (this.parentBody) {
        const out = this.pos.clone().sub(this.parentBody.pos).normalize();
        const d2 = out.multiplyScalar(1.2).add(toSun);
        return this.latLonOfDir(d2.lengthSq() > 1e-6 ? d2 : toSun);
      }
      if (this.cfg.ring === true) {
        // Saturn: from the sunlit side of the rings, well off to one side of
        // the Sun, so the planet's shadow falls across them in view.
        const s = this.latLonOfDir(toSun);
        return { lat: (s.lat < 0 ? -1 : 1) * Math.max(15, Math.abs(s.lat) + 5), lon: (s.lon + 48 + 540) % 360 - 180 };
      }
      if (this.cfg.ice) {
        // Uranus and Neptune: well to one side of the Sun, so the globe has a
        // day side and a night side. Uranus lies on its side with a pole
        // toward the Sun: from nearer its equator, the bright polar cap on top.
        const s = this.latLonOfDir(toSun);
        return Math.abs(s.lat) > 45 ? { lat: s.lat - 46 * Math.sign(s.lat), lon: (s.lon + 28 + 540) % 360 - 180 } : { lat: s.lat * 0.6, lon: (s.lon + 44 + 540) % 360 - 180 };
      }
      const toEarth = this.pos.clone().negate().normalize();
      const d = toEarth.add(toSun);
      return this.latLonOfDir(d.lengthSq() > 1e-6 ? d : toSun);
    }
  };
  for (const m of ["_detail", "_tile", "_fetchDetail", "_detailGain", "localDir", "worldDir", "northAt", "latLonOfDir"]) {
    PlanetBody.prototype[m] = MoonBody.prototype[m];
  }
  // Ten of Jupiter's smaller moons, as named points on their orbits (not
  // places to visit). Orbits fitted to JPL Horizons, Oct 2026 - Jun 2027,
  // Jupiter-centred, ICRF, epoch 2027 Feb 1.0:
  // - the four inner moons (inside Io): circles, angle th0 + n t, each in
  //   its own plane (pole RA/Dec); within 0.2-2 degrees of Horizons;
  // - six outer irregulars, the largest of their groups (Himalia, Elara
  //   prograde; Pasiphae, Carme, Ananke, Sinope retrograde): ellipses with
  //   drifting node and apse; within about 0.7 degrees over the span. The
  //   Sun pulls these about a lot, so they wander off this fit over years.
  // 2027 Feb 1.0 TDB, which is 69 s ahead of UTC.
  let MINOR_EPOCH = Date.UTC(2027, 1, 1) - 69184;
  // Moons on near-circular orbits, fitted the same way (Phobos within 2
  // degrees, Deimos and Charon within 0.1): [a km, pole RA, pole Dec,
  // angle at the epoch, degrees a day]. All three keep one face to their
  // planet, so their prime meridian points at it.
  let circState = function circState(c, date) {
    const D2 = Math.PI / 180;
    const [a, ra, dec, th0, n] = c;
    const t = (date.getTime() - MINOR_EPOCH) / 864e5;
    const pole = { x: Math.cos(dec * D2) * Math.cos(ra * D2), y: Math.cos(dec * D2) * Math.sin(ra * D2), z: Math.sin(dec * D2) };
    const l = Math.hypot(pole.x, pole.y);
    const ex = [-pole.y / l, pole.x / l, 0];
    const ey = [pole.y * ex[2] - pole.z * ex[1], pole.z * ex[0] - pole.x * ex[2], pole.x * ex[1] - pole.y * ex[0]];
    const th = (th0 + n * t) * D2;
    const v = ex.map((e, k) => Math.cos(th) * e + Math.sin(th) * ey[k]);
    const dir = { x: v[0], y: v[1], z: v[2] };
    return { pole, dir, prime: { x: -v[0], y: -v[1], z: -v[2] }, r: a, a };
  };
  let MINOR_MOONS = [
    { name: "Metis", c: [127979, -91.951, 64.493, 188.0217, 1221.2546646] },
    { name: "Adrastea", c: [128979, -91.938, 64.494, 330.8726, 1206.999025] },
    { name: "Amalthea", c: [181362, -92.071, 64.292, 167.9984, 722.6317235] },
    { name: "Thebe", c: [221921, -91.584, 65.411, 58.7043, 533.7002784] },
    // [a km, e, i, node, w, M0 (deg), n, dnode, dw (deg/day)]
    { name: "Himalia", k: [11462134.6, 0.148691951, 49.6221818, 20.481027, 70.0220785, 189.531642, 1.45268485, -363100571e-11, -0.0152417135] },
    { name: "Elara", k: [11712349.9, 0.225943073, 39.1155128, 49.8742783, 264.985351, 315.878337, 1.38438221, -368953375e-11, 937435791e-11] },
    { name: "Pasiphae", k: [22686064.7, 0.390073158, 148.091841, 121.373204, 328.763505, 42.537229, 0.525641144, -574294719e-11, -0.0165977029] },
    { name: "Carme", k: [23547995.1, 0.262163125, 143.21535, 204.075568, 130.22862, 26.5862323, 0.464355063, -244033829e-11, 0.0286118938] },
    { name: "Ananke", k: [19049879.7, 0.245788167, 134.341638, 133.862248, 185.318574, 181.451926, 0.354511651, -0.0219691603, 0.221300201] },
    { name: "Sinope", k: [23006640.7, 0.271669273, 163.21063, 121.183518, 160.164521, 186.631418, 0.342011566, 0.0848801069, 0.194068904] }
  ];
  // Position (ICRF, km from Jupiter) at t days from the epoch.
  let minorMoonPos = function minorMoonPos(m, t) {
    const D2 = Math.PI / 180;
    if (m.c) {
      const [a, ra, dec, th0, n] = m.c;
      const nr = [Math.cos(dec * D2) * Math.cos(ra * D2), Math.cos(dec * D2) * Math.sin(ra * D2), Math.sin(dec * D2)];
      const l = Math.hypot(nr[0], nr[1]);
      const ex = [-nr[1] / l, nr[0] / l, 0];
      const ey = [nr[1] * ex[2] - nr[2] * ex[1], nr[2] * ex[0] - nr[0] * ex[2], nr[0] * ex[1] - nr[1] * ex[0]];
      const th = (th0 + n * t) * D2;
      return ex.map((e, k) => a * (Math.cos(th) * e + Math.sin(th) * ey[k]));
    }
    const [a, e, inc, node0, w0, M0, n, dn, dw] = m.k;
    const node = (node0 + dn * t) * D2, w = (w0 + dw * t) * D2, i = inc * D2;
    const M = (M0 + n * t) * D2;
    let E = M;
    for (let k = 0; k < 15; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    const xv = a * (Math.cos(E) - e), yv = a * Math.sqrt(1 - e * e) * Math.sin(E);
    const cw = Math.cos(w), sw = Math.sin(w), cn = Math.cos(node), sn = Math.sin(node), ci = Math.cos(i), si = Math.sin(i);
    return [xv * (cw * cn - sw * sn * ci) - yv * (sw * cn + cw * sn * ci), xv * (cw * sn + sw * cn * ci) - yv * (sw * sn - cw * cn * ci), xv * sw * si + yv * cw * si];
  };
  let MinorMoons = class {
    constructor(parent) {
      const N = MINOR_MOONS.length;
      this.group = new Group();
      this.group.matrixAutoUpdate = false;
      this.group.visible = false;
      parent.add(this.group);
      this.geo = new BufferGeometry();
      this.geo.setAttribute("position", new BufferAttribute(new Float32Array(N * 3), 3));
      this.dots = new Points(this.geo, new PointsMaterial({ color: 14014660, size: 3, sizeAttenuation: false, transparent: true, opacity: 0.9, depthWrite: false }));
      this.dots.frustumCulled = false;
      this.group.add(this.dots);
      // Each orbit traced once from the fit over one period around now.
      // Two path meshes: the inner moons' orbits and the outer irregulars'.
      this.orbits = [0.9, 0.7].map((op) => {
        const line = makePathMesh([], 1.6, op, null, "moon");
        this.group.add(line);
        return line;
      });
      this._traced = -1e9;
      this.world = MINOR_MOONS.map(() => new Vector3());
      this.shown = false;
      // For the labels: Amalthea and Himalia (the largest of their groups)
      // are tier 2; the rest tier 3. The inner ones are named close in, the
      // far irregulars once zoomed out to their orbits.
      this.key = "jup";
      this.list = MINOR_MOONS.map((m) => ({ name: m.name, tier: m.name === "Amalthea" || m.name === "Himalia" ? 2 : 3, inner: !!m.c, size: m.name === "Himalia" ? 70 : m.name === "Amalthea" ? 84 : 20 }));
      this.center = null;
    }
    labelOn(m, cam) {
      const dp = this.center ? cam.distanceTo(this.center) : 0;
      if (m.tier <= 2) return dp < 2.5e7;
      return m.inner ? dp < 8e5 : dp > 3e6 && dp < 6e7;
    }
    _trace(t) {
      const inner = [], outer = [], color = hexRgb(10075340);
      MINOR_MOONS.forEach((m) => {
        const P = 360 / (m.c ? m.c[4] : m.k[6]);
        const pts = [];
        for (let k = 0; k <= 240; k++) {
          const p = minorMoonPos(m, t + (k / 240 - 0.5) * P);
          pts.push([p[0], p[1], p[2]]);
        }
        (m.c ? inner : outer).push({ pts, color, key: m.name.toLowerCase() });
      });
      this.orbits[0].setPaths(inner);
      this.orbits[1].setPaths(outer);
      this._traced = t;
    }
    update(jup, sky2, settings, camera2, rig2) {
      const on = !!(jup && jup.lightSec !== void 0 && rig2 && settings.showPlanets3d !== false && jup._family(rig2.body));
      this.group.visible = this.shown = on;
      if (!on) return;
      const t = (sky2.date.getTime() - jup.lightSec * 1e3 - MINOR_EPOCH) / 864e5;
      if (Math.abs(t - this._traced) > 5) this._trace(t);
      // ICRF -> the Earth-fixed world frame, centred on Jupiter.
      const rotQ = Rotation_EQJ_EQD(sky2.date);
      const toW = (x, y, z) => geographicFromEquatorial(RotateVector(rotQ, { x, y, z }), sky2.gast);
      const X = toW(1, 0, 0), Y = toW(0, 1, 0), Z = toW(0, 0, 1);
      const P = jup.pos;
      this.center = P;
      this.group.matrix.set(X.x, Y.x, Z.x, P.x, X.y, Y.y, Z.y, P.y, X.z, Y.z, Z.z, P.z, 0, 0, 0, 1);
      this.group.matrixWorldNeedsUpdate = true;
      const arr = this.geo.attributes.position.array;
      MINOR_MOONS.forEach((m, i) => {
        const p = minorMoonPos(m, t);
        arr.set(p, i * 3);
        this.world[i].set(P.x + X.x * p[0] + Y.x * p[1] + Z.x * p[2], P.y + X.y * p[0] + Y.y * p[1] + Z.y * p[2], P.z + X.z * p[0] + Y.z * p[1] + Z.z * p[2]);
      });
      this.geo.attributes.position.needsUpdate = true;
      // Inner orbits up close, the wide outer ones once zoomed out.
      const far = camera2.position.distanceTo(P);
      const orbitsOn = settings.showOrbits !== false;
      this.orbits[0].visible = orbitsOn && far < 3e6;
      this.orbits[1].visible = orbitsOn && far > 2e6;
    }
  };

  // Saturn's named irregular moons, behind the "Outer moons" setting: dots on
  // their orbits from the JPL mean elements (ecliptic frame), with tier 3
  // labels once zoomed out far enough to see their orbits.
  let OuterMoons = class {
    constructor(parent, list) {
      this.list = (list || []).map((o) => ({ ...o, tier: 3, size: o.R || 3 }));
      this.key = "sat";
      const N = Math.max(1, this.list.length);
      this.group = new Group();
      this.group.matrixAutoUpdate = false;
      this.group.visible = false;
      parent.add(this.group);
      this.geo = new BufferGeometry();
      this.geo.setAttribute("position", new BufferAttribute(new Float32Array(N * 3), 3));
      this.dots = new Points(this.geo, new PointsMaterial({ color: 14014660, size: 2.5, sizeAttenuation: false, transparent: true, opacity: 0.8, depthWrite: false }));
      this.dots.frustumCulled = false;
      this.group.add(this.dots);
      // All their orbits in one path mesh.
      this.orbits = [makePathMesh([], 1.6, 0.66, null, "moon")];
      this.group.add(this.orbits[0]);
      this.world = this.list.map(() => new Vector3());
      this._traced = -1e15;
      this.shown = false;
      this.center = null;
    }
    labelOn(m, cam) {
      return !!this.center && cam.distanceTo(this.center) > 3e6;
    }
    update(sat, sky2, settings, camera2, rig2) {
      const on = !!(this.list.length && settings.showOuterMoons && sat && sat.lightSec !== void 0 && rig2 && settings.showPlanets3d !== false && sat._family(rig2.body));
      this.group.visible = this.shown = on;
      if (!on) return;
      const tl = new Date(sky2.date.getTime() - sat.lightSec * 1e3);
      // Orbits retraced every 30 days of sim time (they take years).
      if (Math.abs(tl.getTime() - this._traced) > 30 * 864e5) {
        this._traced = tl.getTime();
        const color = hexRgb(10075340);
        this.orbits[0].setPaths(this.list.map((o) => ({ pts: saturnOuterMoonOrbit(o, tl, 240).map((q) => [q[0], q[1], q[2]]), color, key: String(o.name || "").toLowerCase() })));
      }
      const rotQ = rotationEqjEqd(sky2.date);
      const toW = (x, y, z) => geographicFromEquatorial(RotateVector(rotQ, { x, y, z }), sky2.gast);
      const X = toW(1, 0, 0), Y = toW(0, 1, 0), Z = toW(0, 0, 1);
      const P = sat.pos;
      this.center = P;
      this.group.matrix.set(X.x, Y.x, Z.x, P.x, X.y, Y.y, Z.y, P.y, X.z, Y.z, Z.z, P.z, 0, 0, 0, 1);
      this.group.matrixWorldNeedsUpdate = true;
      const arr = this.geo.attributes.position.array;
      this.list.forEach((o, i) => {
        const p = saturnOuterMoonPos(o, tl);
        arr.set(p, i * 3);
        this.world[i].set(P.x + X.x * p[0] + Y.x * p[1] + Z.x * p[2], P.y + X.y * p[0] + Y.y * p[1] + Z.y * p[2], P.z + X.z * p[0] + Y.z * p[1] + Z.z * p[2]);
      });
      this.geo.attributes.position.needsUpdate = true;
      const far = camera2.position.distanceTo(P);
      const orbitsOn = settings.showOrbits !== false && far > 3e6;
      for (const l of this.orbits) l.visible = orbitsOn;
    }
  };
  // The Tesla Roadster launched on Falcon Heavy's first flight (2018 Feb 6),
  // tracked by JPL as Horizons target -143205 (solution s11). Its position
  // and velocity round the Sun (ICRF, AU and AU/day), every 8 days from
  // 2026 Jan 1.0 TDB to 2032: Horizons blocks requests from web pages, so
  // the table is kept here and smoothed with cubic Hermite curves.
  let ROADSTER_JD0 = 2461041.5;
  // The camera's distance at 1x; zooming in to 600x narrows the view.
  let ROADSTER_HOME = 5e3;
  let ROADSTER_STEP = 8;
  let ROADSTER = [[-0.8151031,-0.8824946,-0.4085122,0.0090306,-0.0116389,-0.0051095],[-0.7392819,-0.9714785,-0.4474814,0.0099,-0.0106032,-0.0046313],[-0.6570832,-1.0521014,-0.4825991,0.0106269,-0.0095509,-0.0041477],[-0.5695991,-1.1242815,-0.513844,0.0112232,-0.0084942,-0.0036639],[-0.4778292,-1.1880225,-0.5412316,0.0117003,-0.0074425,-0.003184],[-0.3826843,-1.2433937,-0.5648061,0.0120687,-0.0064028,-0.002711],[-0.2849925,-1.2905139,-0.5846325,0.0123385,-0.0053805,-0.0022473],[-0.1855067,-1.3295387,-0.6007914,0.0125187,-0.0043795,-0.0017944],[-0.0849114,-1.3606504,-0.6133744,0.0126172,-0.0034026,-0.0013535],[0.01617,-1.3840504,-0.6224809,0.0126413,-0.0024518,-0.0009254],[0.1171678,-1.3999531,-0.6282155,0.0125973,-0.0015285,-0.0005105],[0.2175604,-1.4085819,-0.6306859,0.0124909,-0.0006335,-0.0001093],[0.3168679,-1.4101654,-0.6300018,0.0123268,0.0002328,0.0002781],[0.4146472,-1.4049354,-0.6262737,0.0121094,0.0010699,0.0006517],[0.5104868,-1.3931252,-0.6196123,0.0118425,0.0018778,0.0010114],[0.6040028,-1.3749684,-0.6101281,0.011529,0.0026565,0.0013574],[0.6948351,-1.3506982,-0.5979311,0.011172,0.0034061,0.0016896],[0.7826439,-1.3205476,-0.583131,0.0107735,0.0041267,0.0020082],[0.8671065,-1.284749,-0.5658367,0.0103357,0.0048182,0.0023131],[0.9479151,-1.2435346,-0.5461573,0.0098602,0.0054806,0.0026045],[1.0247736,-1.1971372,-0.5242015,0.0093484,0.0061139,0.0028822],[1.0973959,-1.1457905,-0.5000784,0.0088014,0.0067179,0.0031463],[1.1655042,-1.0897302,-0.4738982,0.00822,0.0072922,0.0033965],[1.2288266,-1.0291951,-0.4457719,0.007605,0.0078365,0.0036327],[1.2870959,-0.964428,-0.4158127,0.0069568,0.0083501,0.0038547],[1.3400484,-0.8956775,-0.3841361,0.0062759,0.0088322,0.004062],[1.3874226,-0.8231992,-0.3508607,0.0055623,0.0092819,0.0042543],[1.4289579,-0.7472574,-0.3161091,0.0048161,0.0096978,0.0044309],[1.4643942,-0.6681275,-0.2800089,0.0040375,0.0100787,0.0045913],[1.493471,-0.5860974,-0.2426933,0.0032263,0.0104225,0.0047346],[1.5159272,-0.5014708,-0.2043026,0.0023823,0.0107274,0.0048599],[1.5315005,-0.4145693,-0.1649852,0.0015055,0.0109908,0.0049661],[1.5399282,-0.3257356,-0.124899,0.0005959,0.0112099,0.0050519],[1.5409471,-0.2353373,-0.084213,-0.0003466,0.0113814,0.0051158],[1.5342952,-0.1437703,-0.043109,-0.0013218,0.0115014,0.0051561],[1.5197126,-0.0514634,-0.0017837,-0.0023292,0.0115656,0.0051708],[1.4969445,0.041117,0.0395496,-0.003368,0.0115689,0.0051577],[1.4657442,0.1334616,0.0806582,-0.004437,0.0115056,0.0051142],[1.4258779,0.2250123,0.1212877,-0.0055341,0.0113693,0.0050374],[1.3771304,0.3151558,0.1611592,-0.0066567,0.0111525,0.0049241],[1.3193137,0.4032171,0.1999664,-0.0078007,0.0108473,0.0047707],[1.2522769,0.4884528,0.2373726,-0.0089606,0.0104446,0.0045732],[1.1759201,0.570044,0.273008,-0.0101293,0.0099345,0.0043272],[1.0902111,0.6470906,0.3064672,-0.0112969,0.0093066,0.0040283],[0.9952066,0.7186066,0.3373074,-0.0124507,0.00855,0.0036717],[0.8910787,0.7835189,0.3650481,-0.0135747,0.0076539,0.0032527],[0.7781459,0.840669,0.3891728,-0.0146482,0.0066079,0.002767],[0.6569097,0.8888235,0.4091334,-0.0156459,0.0054037,0.0022112],[0.5280954,0.9266922,0.4243596,-0.0165371,0.0040359,0.0015833],[0.3926951,0.9529603,0.434274,-0.017286,0.0025041,0.0008835],[0.2520077,0.9663365,0.4383137,-0.0178518,0.0008148,0.0001155],[0.1076707,0.9656192,0.4359613,-0.018191,-0.0010157,-0.0007128],[-0.0383264,0.9497829,0.4267832,-0.0182597,-0.0029592,-0.0015882],[-0.183658,0.9180786,0.4104752,-0.0180187,-0.0049747,-0.0024916],[-0.3257191,0.870141,0.3869096,-0.0174383,-0.0070075,-0.003398],[-0.4617266,0.8060854,0.3561773,-0.0165046,-0.0089926,-0.004278],[-0.5888671,0.7265762,0.318617,-0.0152245,-0.010859,-0.0050997],[-0.704473,0.6328452,0.2748203,-0.0136278,-0.012537,-0.0058322],[-0.8062044,0.5266494,0.2256105,-0.0117661,-0.0139663,-0.0064491],[-0.8922051,0.4101681,0.1719945,-0.0097075,-0.0151025,-0.0069314],[-0.9612047,0.285856,0.1150942,-0.0075289,-0.0159218,-0.0072693],[-1.0125544,0.1562756,0.056072,-0.0053075,-0.0164207,-0.0074625],[-1.0461965,0.0239406,-0.0039406,-0.0031127,-0.0166142,-0.0075187],[-1.0625835,-0.1088122,-0.0638985,-0.0010021,-0.0165307,-0.0074515],[-1.06257,-0.239909,-0.1228807,0.0009815,-0.0162067,-0.0072778],[-1.0472957,-0.3675834,-0.1801085,0.0028094,-0.0156818,-0.007016],[-1.0180781,-0.4903867,-0.2349485,0.0044656,-0.0149952,-0.0066838],[-0.9763222,-0.6071725,-0.286905,0.0059437,-0.0141831,-0.0062976],[-0.9234514,-0.7170671,-0.3356047,0.007245,-0.0132773,-0.0058718],[-0.8608578,-0.8194325,-0.3807801,0.0083757,-0.0123049,-0.0054184],[-0.7898702,-0.9138276,-0.4222515,0.0093452,-0.0112881,-0.0049473],[-0.7117346,-0.9999725,-0.4599105,0.0101646,-0.010245,-0.0044664],[-0.6276053,-1.077716,-0.4937053,0.0108456,-0.0091899,-0.0039821],[-0.538543,-1.1470081,-0.5236284,0.0113998,-0.0081338,-0.0034992],[-0.4455161,-1.207877,-0.549706,0.0118385,-0.0070853,-0.0030213],[-0.3494067,-1.2604108,-0.5719901,0.0121721,-0.0060509,-0.0025512],[-0.2510164,-1.3047423,-0.5905519,0.0124103,-0.0050354,-0.002091],[-0.1510741,-1.3410371,-0.605476,0.0125615,-0.0040423,-0.001642],[-0.0502425,-1.3694851,-0.6168573,0.0126338,-0.003074,-0.0012054],[0.0508739,-1.3902927,-0.624797,0.0126338,-0.0021324,-0.0007818],[0.1517227,-1.403678,-0.6294011,0.0125678,-0.0012186,-0.0003715],[0.251797,-1.4098666,-0.6307782,0.0124411,-0.0003333,0.000025],[0.3506301,-1.4090884,-0.6290383,0.0122582,0.000523,0.0004077],[0.4477901,-1.4015761,-0.6242922,0.0120234,0.0013502,0.0007765],[0.5428755,-1.387563,-0.6166504,0.0117401,0.0021482,0.0011316],[0.635511,-1.3672829,-0.6062235,0.0114114,0.002917,0.0014729],[0.7253438,-1.3409689,-0.5931213,0.0110398,0.0036567,0.0018004],[0.8120402,-1.3088538,-0.5774532,0.0106277,0.0043673,0.0021143],[0.8952829,-1.27117,-0.5593282,0.0101767,0.0050488,0.0024146],[0.9747684,-1.2281499,-0.5388552,0.0096886,0.0057013,0.0027013],[1.0502042,-1.1800264,-0.5161431,0.0091645,0.0063246,0.0029744],[1.1213073,-1.1270341,-0.4913013,0.0086055,0.0069185,0.0032337],[1.1878021,-1.0694096,-0.4644403,0.0080125,0.0074826,0.0034792],[1.2494185,-1.0073929,-0.4356718,0.007386,0.0080165,0.0037106],[1.3058907,-0.9412288,-0.4051097,0.0067266,0.0085193,0.0039275],[1.3569561,-0.8711682,-0.3728704,0.0060343,0.0089904,0.0041298],[1.4023534,-0.7974693,-0.3390741,0.0053096,0.0094287,0.0043167],[1.4418227,-0.7204002,-0.3038448,0.0045523,0.0098328,0.0044879],[1.4751036,-0.6402402,-0.2673119,0.0037625,0.0102011,0.0046425],[1.5019356,-0.5572825,-0.2296109,0.0029401,0.0105319,0.0047798],[1.5220572,-0.4718365,-0.1908848,0.0020849,0.0108228,0.0048986],[1.5352061,-0.3842307,-0.1512851,0.0011969,0.0110713,0.004998],[1.5411193,-0.2948161,-0.1109733,0.000276,0.0112745,0.0050764],[1.5395339,-0.2039694,-0.0701226,-0.0006777,0.0114287,0.0051324],[1.5301885,-0.1120974,-0.0289198,-0.001664,0.0115301,0.0051641],[1.5128248,-0.0196412,0.0124331,-0.0026822,0.011574,0.0051695],[1.4871902,0.0729188,0.0537164,-0.0037315,0.0115551,0.0051463],[1.453042,0.165057,0.0946902,-0.0048103,0.0114675,0.0050917],[1.410152,0.2561972,0.1350921,-0.0059165,0.0113044,0.0050028],[1.3583135,0.345706,0.1746341,-0.0070468,0.0110583,0.0048761],[1.2973498,0.4328855,0.2129999,-0.0081969,0.0107206,0.0047081],[1.2271261,0.5169673,0.2498417,-0.0093607,0.0102822,0.0044944],[1.1475635,0.5971052,0.2847778,-0.0105301,0.0097329,0.0042309],[1.0586579,0.6723703,0.3173903,-0.0116944,0.0090622,0.0039127],[0.9605025,0.7417468,0.3472233,-0.0128399,0.008259,0.0035353],[0.8533158,0.8041318,0.3737838,-0.013949,0.0073126,0.0030939],[0.737475,0.8583401,0.3965439,-0.0149994,0.0062133,0.0025845],[0.6135536,0.9031163,0.4149467,-0.0159641,0.0049535,0.0020042],[0.4823636,0.9371579,0.4284177,-0.0168107,0.0035294,0.0013515],[0.3449979,0.9591523,0.4363818,-0.0175014,0.0019426,0.0006279],[0.2028683,0.967831,0.4382881,-0.0179944,0.0002029,-0.0001617],[0.0577322,0.962043,0.4336433,-0.0182456,-0.0016698,-0.0010078],[-0.0883028,0.9408459,0.4220533,-0.0182124,-0.0036429,-0.001895],[-0.2328079,0.9036104,0.4032689,-0.0178579,-0.0056706,-0.0028023],[-0.3731043,0.8501263,0.3772333,-0.0171573,-0.0076944,-0.003703],[-0.5063814,0.780691,0.3441199,-0.0161036,-0.0096465,-0.0045665],[-0.6298559,0.6961632,0.304354,-0.0147111,-0.0114557,-0.0053609],[-0.7409537,0.5979616,0.2586102,-0.0130175,-0.0130546,-0.0060564],[-0.8374856,0.4880007,0.2077806,-0.0110807,-0.0143876,-0.0066289],[-0.9177876,0.3685709,0.1529191,-0.0089728,-0.0154172,-0.0070625],[-0.9808011,0.2421814,0.0951694,-0.0067716,-0.0161265,-0.0073507],[-1.0260851,0.1113936,0.0356902,-0.0045523,-0.0165189,-0.007496],[-1.0537664,-0.0213276,-0.0244113,-0.0023808,-0.0166143,-0.0075084],[-1.0644471,-0.1537281,-0.0841294,-0.0003097,-0.0164447,-0.0074029],[-1.0590909,-0.2838362,-0.1425906,0.0016232,-0.0160478,-0.0071972],[-1.0389091,-0.4099942,-0.1990661,0.0033938,-0.0154637,-0.0069095],[-1.0052575,-0.5308592,-0.2529709,0.0049895,-0.0147307,-0.0065573],[-0.9595537,-0.6453814,-0.3038524,0.0064069,-0.0138835,-0.0061562],[-0.9032148,-0.7527716,-0.3513757,0.0076492,-0.0129523,-0.0057198],[-0.8376141,-0.8524628,-0.3953049,0.0087239,-0.0119626,-0.0052594],[-0.7640533,-0.9440725,-0.4354862,0.009641,-0.0109351,-0.0047842],[-0.6837481,-1.0273677,-0.471832,0.0104119,-0.0098864,-0.0043016],[-0.5978208,-1.1022345,-0.5043067,0.0110485,-0.0088299,-0.0038172],[-0.5073002,-1.1686516,-0.5329152,0.0115621,-0.0077755,-0.0033357],[-0.4131248,-1.2266694,-0.5576935,0.0119639,-0.0067312,-0.0028602],[-0.3161486,-1.2763926,-0.5787006,0.012264,-0.0057027,-0.0023932],[-0.2171476,-1.3179664,-0.5960127,0.0124716,-0.0046944,-0.0019367],[-0.1168275,-1.3515654,-0.6097183,0.0125951,-0.0037095,-0.0014918],[-0.0158304,-1.3773859,-0.6199149,0.012642,-0.0027501,-0.0010595],[0.0852577,-1.3956388,-0.6267054,0.0126189,-0.0018178,-0.0006404],[0.1859004,-1.4065451,-0.6301969,0.0125316,-0.0009136,-0.0002348],[0.2856051,-1.4103322,-0.6304987,0.0123852,-0.000038,0.0001571],[0.3839177,-1.4072311,-0.6277209,0.0121842,0.0008085,0.0005351],[0.4804169,-1.3974747,-0.6219745,0.0119325,0.0016258,0.0008992],[0.5747106,-1.3812967,-0.6133699,0.0116333,0.0024139,0.0012496],[0.6664315,-1.3589306,-0.6020175,0.0112897,0.0031728,0.0015862],[0.7552336,-1.3306094,-0.5880269,0.010904,0.0039026,0.0019091],[0.8407891,-1.2965659,-0.5715075,0.0104784,0.0046034,0.0022184],[0.9227856,-1.2570322,-0.552568,0.0100145,0.0052752,0.0025141],[1.0009235,-1.2122409,-0.5313174,0.0095139,0.0059178,0.0027962],[1.0749139,-1.1624255,-0.5078648,0.0089778,0.0065312,0.0030646],[1.1444762,-1.107821,-0.4823198,0.0084071,0.007115,0.0033193],[1.209337,-1.0486651,-0.4547932,0.0078025,0.0076689,0.00356],[1.2692277,-0.9851993,-0.4253975,0.0071646,0.0081924,0.0037865],[1.3238835,-0.9176702,-0.3942474,0.0064939,0.0086846,0.0039986],[1.3730423,-0.846331,-0.3614604,0.0057904,0.0091447,0.0041957],[1.4164433,-0.7714432,-0.3271578,0.0050544,0.0095716,0.0043773],[1.4538262,-0.6932785,-0.2914656,0.0042859,0.0099637,0.004543],[1.4849306,-0.6121208,-0.2545151,0.0034848,0.0103195,0.0046918],[1.5094956,-0.5282684,-0.2164442,0.002651,0.010637,0.0048229],[1.5272591,-0.4420373,-0.1773988,0.0017844,0.0109138,0.0049352],[1.5379585,-0.3537632,-0.1375335,0.000885,0.0111472,0.0050276],[1.5413307,-0.2638057,-0.097014,-0.0000474,0.0113341,0.0050986],[1.5371131,-0.1725516,-0.0560178,-0.0010125,0.0114707,0.0051465],[1.5250449,-0.0804189,-0.0147368,-0.0020099,0.011553,0.0051695],[1.5048693,0.0121381,0.0266212,-0.0030392,0.011576,0.0051653],[1.4763367,0.1046239,0.0678296,-0.004099,0.0115342,0.0051316],[1.4392085,0.1964963,0.1086411,-0.0051877,0.0114215,0.0050656],[1.3932632,0.2871598,0.1487847,-0.0063028,0.0112307,0.0049641],[1.3383031,0.3759594,0.187963,-0.0074407,0.0109541,0.0048237],[1.2741646,0.4621734,0.225849,-0.0085964,0.0105829,0.0046404],[1.2007303,0.5450072,0.2620835,-0.0097633,0.0101074,0.00441],[1.1179451,0.6235864,0.2962724,-0.0109325,0.0095175,0.0041282],[1.0258354,0.6969523,0.3279846,-0.0120922,0.0088022,0.0037901],[0.9245347,0.7640588,0.3567515,-0.0132274,0.0079508,0.0033911],[0.8143122,0.8237736,0.3820673,-0.0143191,0.0069526,0.0029267],[0.6956085,0.8748852,0.4033934,-0.0153434,0.0057987,0.0023931],[0.5690749,0.916119,0.4201652,-0.0162713,0.0044824,0.0017878],[0.4356156,0.946164,0.4318058,-0.0170686,0.0030016,0.0011104],[0.2964299,0.9637159,0.4377451,-0.017696,0.0013605,0.0003632],[0.1530469,0.9675376,0.4374483,-0.0181106,-0.0004279,-0.0004472],[0.0073458,0.9565394,0.4304513,-0.0182683,-0.0023395,-0.0013094],[-0.1384499,0.9298751,0.4164048,-0.0181279,-0.0043371,-0.0022062],[-0.2818151,0.8870491,0.3951212,-0.0176561,-0.0063705,-0.0031144],[-0.4200102,0.8280177,0.3666196,-0.0168336,-0.0083773,-0.0040057],[-0.5502153,0.7532689,0.331159,-0.0156604,-0.0102879,-0.0048488],[-0.6696993,0.6638575,0.2892525,-0.014159,-0.0120314,-0.0056121],[-0.7760032,0.5613834,0.2416543,-0.0123746,-0.0135439,-0.0062674],[-0.8671065,0.4479059,0.1893195,-0.0103707,-0.0147755,-0.0067933],[-0.9415488,0.3258086,0.133341,-0.0082223,-0.0156955,-0.0071771],[-0.9984868,0.197636,0.0748753,-0.0060073,-0.0162944,-0.0074153],[-1.037683,0.0659305,0.0150696,-0.0037982,-0.0165817,-0.0075136],[-1.0594396,-0.066906,-0.0449995,-0.0016566,-0.0165822,-0.0074836],[-1.0644957,-0.1987115,-0.10437,0.0003702,-0.0163303,-0.0073418],[-1.053912,-0.3276211,-0.1622177,0.002249,-0.0158649,-0.007106],[-1.0289592,-0.4520873,-0.2178642,0.0039601,-0.0152259,-0.0067944],[-0.9910219,-0.5708712,-0.2707715,0.0054944,-0.0144503,-0.0064239],[-0.9415226,-0.6830167,-0.3205297,0.006851,-0.0135714,-0.0060094],[-0.8818666,-0.7878153,-0.3668396,0.0080348,-0.0126179,-0.0055638],[-0.8134046,-0.8847674,-0.4094956,0.0090542,-0.0116134,-0.0050975],[-0.7374096,-0.9735455,-0.448368,0.0099199,-0.0105772,-0.0046192],[-0.6550651,-1.0539603,-0.4833885,0.0106435,-0.0095249,-0.0041355],[-0.567461,-1.1259322,-0.5145366,0.0112368,-0.0084683,-0.0036518],[-0.4755943,-1.1894666,-0.5418286,0.011711,-0.0074168,-0.0031721],[-0.3803738,-1.2446339,-0.5653091,0.0120769,-0.0063775,-0.0026994],[-0.2826259,-1.2915538,-0.5850435,0.0123444,-0.0053557,-0.0022359],[-0.1831015,-1.3303827,-0.6011128,0.0125225,-0.0043553,-0.0017833],[-0.0824836,-1.3613031,-0.6136086,0.0126191,-0.003379,-0.0013427],[0.0186055,-1.3845167,-0.6226306,0.0126414,-0.0024289,-0.0009149],[0.1195976,-1.4002384,-0.6282832,0.0125958,-0.0015062,-0.0005005],[0.2199719,-1.4086913,-0.6306743,0.0124878,-0.0006118,-0.0000996],[0.3192494,-1.4101043,-0.6299136,0.0123224,0.0002537,0.0002875],[0.4169878,-1.4047091,-0.6261115,0.0121037,0.0010902,0.0006607],[0.5127763,-1.3927389,-0.6193787,0.0118355,0.0018975,0.0010202],[0.6062315,-1.3744274,-0.6098258,0.0115209,0.0026756,0.0013658],[0.6969938,-1.3500077,-0.5975626,0.0111626,0.0034245,0.0016977],[0.7847237,-1.3197128,-0.5826989,0.0107631,0.0041444,0.002016],[0.869099,-1.2837751,-0.5653436,0.0103243,0.0048352,0.0023206],[0.949812,-1.2424268,-0.5456056,0.0098478,0.005497,0.0026116],[1.026567,-1.1959007,-0.5235938,0.009335,0.0061297,0.0028891],[1.099078,-1.1444305,-0.4994173,0.008787,0.006733,0.0031528],[1.1670673,-1.088252,-0.4731862,0.0082047,0.0073067,0.0034027],[1.230263,-1.027604,-0.4450116,0.0075887,0.0078503,0.0036386],[1.2883982,-0.9627297,-0.4150068,0.0069396,0.0083631,0.0038602],[1.3412091,-0.8938777,-0.3832874,0.0062577,0.0088445,0.0040672],[1.3884341,-0.8213037,-0.349972,0.0055432,0.0092934,0.0042591],[1.4298128,-0.7452725,-0.3151834,0.0047961,0.0097086,0.0044354],[1.4650848,-0.6660596,-0.2790493,0.0040165,0.0100886,0.0045954],[1.4939897,-0.5839535,-0.241703,0.0032043,0.0104316,0.0047383],[1.516266,-0.4992581,-0.2032852,0.0023594,0.0107355,0.0048631],[1.5316517,-0.4122957,-0.1639443,0.0014816,0.0109979,0.0049688],[1.5398837,-0.3234096,-0.1238387,0.0005709,0.0112159,0.0050541],[1.5406988,-0.2329682,-0.0831376,-0.0003726,0.0113862,0.0051174],[1.5338346,-0.1413682,-0.0420233,-0.0013488,0.0115049,0.0051571],[1.5190315,-0.0490395,-0.0006929,-0.0023573,0.0115676,0.0051711],[1.4960345,0.0435504,0.0406397,-0.0033971,0.0115693,0.0051572],[1.4645968,0.1358906,0.0817412,-0.0044671,0.0115041,0.0051129],[1.424485,0.2274214,0.1223566,-0.0055653,0.0113658,0.0050352],[1.3754841,0.3175278,0.1622061,-0.0066888,0.0111468,0.0049208],[1.3174069,0.4055327,0.2009824,-0.0078336,0.010839,0.0047662],[1.2501035,0.4906902,0.2383479,-0.0089943,0.0104333,0.0045674],[1.1734755,0.5721789,0.2739315,-0.0101634,0.00992,0.00432],[1.0874927,0.6490957,0.3073267,-0.0113311,0.0092886,0.0040195],[0.9922148,0.7204519,0.3380893,-0.0124848,0.008528,0.0036611],[0.8878176,0.7851708,0.3657376,-0.0136079,0.0076275,0.0032402],[0.7746246,0.8420914,0.3897536,-0.0146799,0.0065768,0.0027524],[0.6531436,0.8899773,0.4095884,-0.0156752,0.0053677,0.0021944],[0.5241076,0.9275368,0.4246711,-0.016563,0.0039947,0.0015642],[0.3885178,0.9534543,0.4344238,-0.0173072,0.0024577,0.0008622],[0.2476835,0.9664397,0.4382846,-0.017867,0.0007636,0.0000922],[0.1032537,0.9652953,0.4357378,-0.0181987,-0.0010711,-0.0007379],[-0.0427708,0.9490024,0.4263533,-0.0182586,-0.0030178,-0.0016146],[-0.1880542,0.9168222,0.4098316,-0.0180076,-0.0050348,-0.0025185],[-0.3299835,0.8684033,0.3860512,-0.0174164,-0.0070673,-0.0034246],[-0.4657723,0.8038777,0.3551109,-0.0164719,-0.0090499,-0.0043033],[-0.5926089,0.7239277,0.3173571,-0.0151815,-0.0109115,-0.0051226],[-0.7078336,0.6298028,0.2733893,-0.0135759,-0.0125826,-0.0058519],[-0.8091201,0.523275,0.2240376,-0.0117072,-0.0140034,-0.0064648],[-0.8946296,0.4065345,0.1703132,-0.0096441,-0.0151301,-0.0069427],[-0.9631117,0.2820411,0.1133404,-0.0074634,-0.0159395,-0.0072762],[-1.0139369,0.1523578,0.054281,-0.0052422,-0.0164288,-0.0074651],[-1.0470646,0.0199934,-0.0057357,-0.0030497,-0.0166136,-0.0075173],[-1.0629614,-0.1127231,-0.0656683,-0.0009428,-0.0165225,-0.0074467],[-1.0624918,-0.2437276,-0.1246005,0.0010361,-0.0161921,-0.0072702]];
  let roadsterHelio = function roadsterHelio(date) {
    // The live Horizons cache first (saturn-src/50-spacecraft.js); this table otherwise.
    const live = typeof spacecraftHelio === "function" ? spacecraftHelio("roadster", date) : null;
    if (live) return live;
    const jd = date.getTime() / 864e5 + 2440587.5 + 69.184 / 86400;
    const x = (jd - ROADSTER_JD0) / ROADSTER_STEP;
    const i = Math.floor(x);
    if (i < 0 || i >= ROADSTER.length - 1) return null;
    const t = x - i, h = ROADSTER_STEP;
    const a = ROADSTER[i], b = ROADSTER[i + 1];
    const t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
    const d00 = (6 * t2 - 6 * t) / h, d10 = 3 * t2 - 4 * t + 1, d01 = (-6 * t2 + 6 * t) / h, d11 = 3 * t2 - 2 * t;
    const p = [0, 1, 2].map((k) => h00 * a[k] + h10 * h * a[k + 3] + h01 * b[k] + h11 * h * b[k + 3]);
    const v = [0, 1, 2].map((k) => d00 * a[k] + d10 * a[k + 3] + d01 * b[k] + d11 * b[k + 3]);
    return { p, v };
  };
  // The driver's-seat view: a generated image of Starman at the wheel,
  // with the black of space cut out so the real sky
  // shows through the windscreen and around the car. Low in the windscreen,
  // the trip so far.
  let buildCockpit = function buildCockpit(el) {
    el.innerHTML = "";
    const cv = document.createElement("canvas");
    cv.className = "ck-photo";
    const cap = document.createElement("div");
    cap.className = "ck-trip";
    const rows = [0, 1, 2].map(() => cap.appendChild(document.createElement("div")));
    el.append(cv, cap);
    const img = new Image();
    img.onload = () => {
      const W = img.naturalWidth, H = img.naturalHeight;
      cv.width = W;
      cv.height = H;
      const g = cv.getContext("2d", { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const id = g.getImageData(0, 0, W, H), d = id.data;
      // Flood the near-black from the top edge and from inside the
      // windscreen; only what joins up with those is space.
      const sky = new Uint8Array(W * H);
      const stack = [];
      for (let x = 0; x < W; x += 4) stack.push(x);
      for (const [fx, fy] of [[0.52, 0.42], [0.3, 0.42], [0.75, 0.42], [0.97, 0.3]]) stack.push(Math.round(fy * H) * W + Math.round(fx * W));
      while (stack.length) {
        const p = stack.pop();
        if (sky[p]) continue;
        const i = p * 4;
        if (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11 > 26) {
          sky[p] = 2;
          continue;
        }
        sky[p] = 1;
        const x = p % W;
        if (x > 0) stack.push(p - 1);
        if (x < W - 1) stack.push(p + 1);
        if (p >= W) stack.push(p - W);
        if (p < W * (H - 1)) stack.push(p + W);
      }
      // Softened edge: the mask blurred a little each way.
      let m = new Float32Array(W * H);
      for (let p = 0; p < W * H; p++) m[p] = sky[p] === 1 ? 0 : 1;
      const R = 2;
      for (const horiz of [true, false]) {
        const o = new Float32Array(W * H);
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            let s = 0, n = 0;
            for (let k = -R; k <= R; k++) {
              const xx = horiz ? x + k : x, yy = horiz ? y : y + k;
              if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
              s += m[yy * W + xx];
              n++;
            }
            o[y * W + x] = s / n;
          }
        }
        m = o;
      }
      for (let p = 0; p < W * H; p++) d[p * 4 + 3] = Math.round(255 * m[p]);
      g.putImageData(id, 0, 0);
    };
    img.src = "img/roadster-cockpit.webp";
    return {
      set(values, lines) {
        lines.forEach((s, i) => rows[i].textContent = s);
      }
    };
  };  // The Solar System tour: wanders from place to place in a shuffled order
  // (never the same place twice in a row, every place before any repeats),
  // and at each stop films one of a few camera moves before flying on.
  // Touching the mouse hands the camera back; it picks up again after a
  // while left alone.
  let TOUR_MOVES = ["drift", "swoop", "reveal", "tilt"];
  let Tour = class {
    constructor(rig2, state2) {
      this.rig = rig2;
      this.state = state2;
      this.bag = [];
      this.shot = null;
      this.pausedUntil = 0;
      this.seenInput = 0;
      this.ownUntil = 0;
      this.leaveAt = 0;
    }
    _next() {
      // Deimos and Hyperion have no real map, so the tour leaves them out.
      const choices = focusChoices(this.state).filter((f) => f !== this.state.focus && f !== 12 && f !== 23);
      if (!choices.length) return null;
      this.bag = this.bag.filter((f) => choices.includes(f));
      if (!this.bag.length) {
        this.bag = choices.slice();
        for (let i = this.bag.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
        }
      }
      return this.bag.pop();
    }
    _restoreView() {
      const cy = this.cycle;
      this.cycle = null;
      if (!cy || cy.shown === 0) return;
      if (cy.pb) cy.pb.setView(cy.orig);
      else this.state.sunView = cy.orig;
    }
    update(dt) {
      const r = this.rig, now = performance.now();
      // Not before the camera has set itself up.
      if (!r.views) return;
      if (!this.state.tour) {
        r.tourHold = false;
        if (this.on) this._restoreView();
        this.shot = null;
        this.on = false;
        return;
      }
      // Hands on: the tour waits. (Switched on: whatever came before counts
      // as seen, so it starts at once.)
      const input = r._lastInput || 0;
      if (!this.on) {
        this.on = true;
        this.seenInput = input;
        this.pausedUntil = 0;
      }
      if (r.fly) this.ownUntil = Math.max(this.ownUntil, now + 1500);
      if (input > this.seenInput && now > this.ownUntil) this.pausedUntil = now + 45e3;
      this.seenInput = input;
      if (now < this.pausedUntil || r.dragging) {
        r.tourHold = false;
        this._restoreView();
        this.shot = null;
        this.leaveAt = 0;
        return;
      }
      r.tourHold = true;
      if (r.fly) return;
      const stay = Math.max(10, this.state.tourSec || 40) * 1e3;
      if (!this.shot) {
        // Arrived (or resuming): film something here.
        const move = TOUR_MOVES[Math.floor(Math.random() * TOUR_MOVES.length)];
        this.shot = { move, t0: now, lat: r.lat, lon: r.lon, alt: r.alt, spin: Math.random() < 0.5 ? -1 : 1, tilt: (Math.random() < 0.5 ? -1 : 1) * (25 + Math.random() * 30) };
        if (!this.leaveAt) this.leaveAt = now + stay;
        // Step through this place's imagery while here, then put back the
        // one that was chosen.
        const pb = r.planets && r.planets[r.body];
        const nv = r.body === "sun" ? SUN_TOUR_VIEWS : pb ? pb.cfg.views.length : 1;
        if (!this.cycle && nv > 1) this.cycle = { pb, orig: pb ? pb.view : this.state.sunView | 0, n: nv, t0: now, seg: (this.leaveAt - now) / nv, shown: 0 };
        // Bodies seen well on one side only: keep the moves small there.
        this.shot.gentle = !!(pb && pb.cfg.tourView);
        if (this.shot.gentle && this.shot.move === "tilt") this.shot.move = "swoop";
      }
      const cy = this.cycle;
      if (cy) {
        const k = Math.min(cy.n - 1, Math.floor((now - cy.t0) / cy.seg));
        if (k !== cy.shown) {
          cy.shown = k;
          const v = (cy.orig + k) % cy.n;
          if (cy.pb) cy.pb.softView(v);
          else this.state.sunView = v;
        }
      }
      const s = this.shot;
      const T = (this.leaveAt - s.t0) / 1e3;
      const t = Math.min(1, (now - s.t0) / 1e3 / Math.max(1, T));
      const bump = 0.5 - 0.5 * Math.cos(t * Math.PI * 2);
      // Eased: every move starts and ends at rest, so nothing snaps.
      const e = t * t * t * (t * (t * 6 - 15) + 10);
      const [lo, hi] = r.zoomRange();
      const clampAlt = (a) => Math.min(hi * 0.9, Math.max(lo * 1.4, a));
      const inCar = r.body === "roadster";
      let lon = s.lon, lat = s.lat, alt = s.alt;
      const amp = s.gentle ? 0.35 : 1;
      if (inCar) {
        // From the driver's seat: look about, then bring the Earth up close.
        if (s.move === "swoop" || s.move === "reveal") alt = s.alt * Math.pow(1 / 300, bump);
        else lon = s.lon + s.spin * 35 * bump;
      } else if (s.move === "drift") {
        lon = s.lon + s.spin * 40 * amp * e;
        alt = s.alt * (1 - 0.15 * bump);
      } else if (s.move === "swoop") {
        lon = s.lon + s.spin * 25 * amp * e;
        alt = s.alt * Math.pow(0.3, bump);
      } else if (s.move === "reveal") {
        lon = s.lon + s.spin * 20 * amp * e;
        alt = s.alt * Math.pow(4, bump);
      } else {
        lon = s.lon + s.spin * 30 * e;
        lat = s.lat + (Math.max(-70, Math.min(70, s.lat + s.tilt)) - s.lat) * bump;
      }
      r.lat = Math.max(-85, Math.min(85, lat));
      r.lon = ((lon + 540) % 360) - 180;
      r.alt = inCar ? Math.min(hi, Math.max(lo, alt)) : clampAlt(alt);
      r.upL = null;
      r.zoom = null;
      r.moved = true;
      if (now >= this.leaveAt) {
        const f = this._next();
        this._restoreView();
        this.shot = null;
        this.leaveAt = 0;
        if (f == null) return;
        const key = FOCUS_PLANETS[f] || (f === 1 ? "moon" : f === 2 ? "sun" : "earth");
        // Each visit starts from that place's home view, or for a body seen
        // well on one side only, from over that side.
        const tv = r.planets && r.planets[key] && r.planets[key].cfg.tourView;
        if (r.views) {
          if (tv) r.views[key] = { lat: tv.lat, lon: tv.lon, alt: r.planets[key].cfg.home, moved: true, upL: null };
          else delete r.views[key];
        }
        this.ownUntil = now + 1500;
        this.state.focus = f;
      }
    }
  };
  // The Roadster as a place to be: no globe, just a point the camera sits
  // in (the camera orbits a centre 5,000 km off, looking at it, so turning
  // the view is turning your head in the driver's seat). Ecliptic north up.
  let RoadsterBody = class extends PlanetBody {
    update(sky2, settings, camera2, rig2) {
      const date = sky2.date;
      const st = roadsterHelio(date);
      if (!st) return this._hide();
      const rotQ = Rotation_EQJ_EQD(date);
      const toW = (v) => geographicFromEquatorial(RotateVector(rotQ, v), sky2.gast);
      const e = HelioVector(Body.Earth, date);
      const g = { x: st.p[0] - e.x, y: st.p[1] - e.y, z: st.p[2] - e.z };
      this.pos.copy(toW(g)).multiplyScalar(AU_KM);
      this.placed = true;
      this.lightSec = this.pos.length() / 299792.458;
      const eps = 23.4392911 * Math.PI / 180;
      const X = toW({ x: 1, y: 0, z: 0 }).normalize();
      const Y = toW({ x: 0, y: -Math.sin(eps), z: Math.cos(eps) }).normalize();
      X.addScaledVector(Y, -X.dot(Y)).normalize();
      const Z = new Vector3().crossVectors(X, Y);
      this.rot.set(X.x, Y.x, Z.x, X.y, Y.y, Z.y, X.z, Y.z, Z.z);
      const sunPos = sky2.sunDir.clone().multiplyScalar(sky2.sunDistKm);
      this.mat.uniforms.uSun.value.copy(sunPos).sub(this.pos).normalize();
      this.trip = {
        earthKm: this.pos.length(),
        sunAu: Math.hypot(...st.p),
        kms: Math.hypot(...st.v) * AU_KM / 86400
      };
      // Never drawn, and never in the way of a label.
      this.visible = false;
      this.mesh.visible = false;
      if (this.orbit) this.orbit.visible = false;
    }
    // Facing the Earth.
    homeDir() {
      return this.latLonOfDir(this.pos.clone().normalize());
    }
  };
