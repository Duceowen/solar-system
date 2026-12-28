  // src/main.js
  applyQuery();
  // Translation: watch the page, then load the language (js/core/i18n.js).
  I18N.start();
  I18N.select(state.constellationLang);
  let canvas = document.getElementById("view");
  let renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    // ?shot=1 keeps the frame readable, for making the Workshop preview image.
    preserveDrawingBuffer: /[?&]shot=1\b/.test(location.search),
    logarithmicDepthBuffer: true,
    powerPreference: "high-performance"
  });
  renderer.setClearColor(0, 1);
  setGpuLimits(renderer);
  let scene = new Scene();
  scene.name = "solar-system";
  let world = new Group();
  world.name = "world";
  scene.add(world);
  recenter(world, null);
  // Far enough for the planets' orbits (Saturn's reaches 1.5 billion km).
  let camera = new PerspectiveCamera(40, 1, 0.5, 4e9);
  let eph = new Ephemeris();
  let earth = new Earth(world);
  let sky = new Sky(world);
  let moonBody = new MoonBody(world);
  sky.moonBody = moonBody;
  let sunBody = new SunBody(world);
  sky.sunBody = sunBody;
  // Heliopause bubble (saturn-src/60-heliosphere.js): drawn only far out.
  let heliosphere = new Heliosphere(world);
  sky.heliosphere = heliosphere;
  // Each pane (one per screen when split) takes its input on its own layer
  // and draws its labels into its own layer.
  let hitsEl = document.getElementById("hits");
  let labelsRoot = document.getElementById("labels");
  let paneEls = function paneEls() {
    const hit = document.createElement("div");
    hit.className = "pane-hit";
    hitsEl.appendChild(hit);
    const lab = document.createElement("div");
    lab.className = "pane-labels";
    labelsRoot.appendChild(lab);
    return { hit, lab };
  };
  let mainEls = paneEls();
  sky.labelLayer = mainEls.lab;
  let rig = new CameraRig(camera, mainEls.hit);
  rig.moon = moonBody;
  rig.sun = sunBody;
  // Mercury and Venus, keyed by focus name (rig) and by sky name (sky).
  let planetBodies = {};
  rig.planets = planetBodies;
  sky.planetBodies = {};
  let SATURN_TABLE = loadSaturnMoonTable();
  if (SATURN_TABLE) Object.assign(PLANET_BODIES, saturnMoonBodies(SATURN_TABLE));
  // Uranus's and Neptune's moons, through the same code as Saturn's.
  let ICE_MAPS = loadJsonSync("data/ice_giant_maps.json?v=140") || {};
  let WEBB_MAPS = loadJsonSync("data/webb_maps.json") || {};
  let URANUS_TABLE = loadJsonSync("data/uranus_moons.json");
  let NEPTUNE_TABLE = loadJsonSync("data/neptune_moons.json");
  if (URANUS_TABLE) Object.assign(PLANET_BODIES, saturnMoonBodies(URANUS_TABLE, { parent: "uranus", eph: UranusEphem, dir: "textures/uranus", hi: "full", gain: ICE_MOON_GAIN, credit: "Voyager 2", missing: ICE_MISSING_MAPS }));
  if (NEPTUNE_TABLE) Object.assign(PLANET_BODIES, saturnMoonBodies(NEPTUNE_TABLE, { parent: "neptune", eph: NeptuneEphem, dir: "textures/neptune", hi: "4k", gain: ICE_MOON_GAIN, credit: "Voyager 2" }));
  // When Hubble took each map (the clouds drift from there), and Neptune's
  // dark spots (data/neptune_spots.json: real sightings only).
  for (const k of ["uranus", "neptune"]) {
    const I = PLANET_BODIES[k].ice;
    const M = ICE_MAPS[k] || {};
    I.t0 = Date.parse(M.t_obs) || 0;
    I.look = M.look || null;
  }
  {
    const sp = loadJsonSync("data/neptune_spots.json");
    PLANET_BODIES.neptune.ice.spots = (sp && sp.spots || []).map((s) => {
      const latg = Number(s.lat);
      const beta = Math.atan(24341 / 24764 * Math.tan(latg * Math.PI / 180)) * 180 / Math.PI;
      const sz = s.size_deg || [6, 4];
      return { t: Date.parse(s.seen), latg, beta, lon: Number(s.lon), hl: sz[0] / 2, hb: sz[1] / 2 };
    }).filter((s) => isFinite(s.t) && isFinite(s.latg) && isFinite(s.lon));
  }
  for (const cfg of Object.values(PLANET_BODIES)) {
    const pb = new PlanetBody(world, cfg);
    planetBodies[cfg.key] = pb;
    sky.planetBodies[cfg.name] = pb;
    pb.all = planetBodies;
  }
  // Jupiter's system: each moon knows its planet; the moons' shadows fall
  // on Jupiter, and Jupiter's on each moon.
  for (const pb of Object.values(planetBodies)) {
    const par = pb.cfg.parent && planetBodies[pb.cfg.parent];
    if (!par) continue;
    pb.parentBody = par;
    pb.occluders = [par];
    par.occluders.push(pb);
  }
  let roadster = new RoadsterBody(world, {
    key: "roadster",
    name: "Roadster",
    R: 1e3,
    home: ROADSTER_HOME,
    zoom: [ROADSTER_HOME / 600, ROADSTER_HOME],
    closeAlt: Infinity,
    base: { plain: [0, 0, 0], label: "none" },
    views: [{ label: "Driver's seat", mode: 0, map: null, layer: null }]
  });
  planetBodies.roadster = roadster;
  let cockpitEl = document.getElementById("cockpit");
  let tour = new Tour(rig, state);
  roadster.all = planetBodies;
  // Spacecraft: focus proxies, markers, paths, labels, info panel (saturn-src/50-spacecraft.js).
  spacecraftInit(world, planetBodies, sky, { camera, rig, hit: mainEls.hit });
  // Small bodies: belts, comets' tails, flybys, meteor showers (saturn-src/70-74).
  if (typeof smallBodiesInit === "function") smallBodiesInit(world, planetBodies, sky, { camera, rig, hit: mainEls.hit });
  // Split across screens (one wallpaper spanning them): the main view, with
  // the controls and the remembered place, on the rightmost screen; each
  // screen to its left its own camera, place and tour. All share one scene
  // and one copy of every map.
  let panes = [{ main: true, camera, rig, state, tour, hit: mainEls.hit, lab: mainEls.lab }];
  let SPLIT_START = [2, 6, 1];
  let addPane = function addPane(i) {
    const els = paneEls();
    const cam = new PerspectiveCamera(40, 1, 0.5, 4e9);
    const r = new CameraRig(cam, els.hit);
    r.moon = moonBody;
    r.sun = sunBody;
    r.planets = planetBodies;
    const st = Object.create(state);
    st.focus = SPLIT_START[i % SPLIT_START.length];
    Object.defineProperty(st, "tour", { get: () => state.splitTour !== false, set() {} });
    return { main: false, camera: cam, rig: r, state: st, tour: new Tour(r, st), hit: els.hit, lab: els.lab };
  };
  let paneKey = "";
  let mainUi = document.getElementById("mainui");
  // "x,y,w,h; x,y,w,h; ..." in desktop pixels, the main screen first, as
  // Windows places the screens. Scaled to the window, which spans them all.
  let screenRects = function screenRects() {
    const txt = String(state.screenLayout || "").trim();
    if (!txt) return null;
    const rs = txt.split(/[;|\n]+/).map((s) => s.trim().split(/[\s,x]+/).map(Number)).filter((a) => a.length === 4 && a.every(Number.isFinite) && a[2] > 0 && a[3] > 0).slice(0, 4);
    if (rs.length < 2) return null;
    const x0 = Math.min(...rs.map((r) => r[0])), y0 = Math.min(...rs.map((r) => r[1]));
    const x1 = Math.max(...rs.map((r) => r[0] + r[2])), y1 = Math.max(...rs.map((r) => r[1] + r[3]));
    const sx = window.innerWidth / (x1 - x0), sy = window.innerHeight / (y1 - y0);
    return rs.map((r) => ({ x: Math.round((r[0] - x0) * sx), y: Math.round((r[1] - y0) * sy), w: Math.round(r[2] * sx), h: Math.round(r[3] * sy) }));
  };
  let layoutPanes = function layoutPanes() {
    const want = (state.split | 0) > 1;
    const rects = want ? screenRects() : null;
    const n = rects ? rects.length : want ? Math.min(3, state.split | 0) : 1;
    while (panes.length < n) panes.unshift(addPane(panes.length - 1));
    const W = window.innerWidth, H = Math.max(1, window.innerHeight);
    const active = panes.slice(panes.length - n);
    const key = `${n},${W},${H},${rects ? JSON.stringify(rects) : ""}`;
    if (key !== paneKey) {
      paneKey = key;
      // The main view (drawn last) takes the first screen listed.
      const boxes = rects ? [...rects.slice(1), rects[0]] : active.map((_, i) => {
        const x = Math.round(i * W / n);
        return { x, y: 0, w: Math.round((i + 1) * W / n) - x, h: H };
      });
      active.forEach((p, i) => Object.assign(p, boxes[i]));
      for (const p of active) {
        p.hit.style.top = p.lab.style.top = p.y + "px";
        p.hit.style.height = p.lab.style.height = p.h + "px";
        p.gy = H - p.y - p.h;
      }
      const m = active[active.length - 1];
      if (mainUi) mainUi.style.cssText = n > 1 ? `left:${m.x}px;top:${m.y}px;width:${m.w}px;height:${m.h}px` : "";
      for (const p of panes) {
        const on = active.includes(p);
        p.hit.style.display = on ? "" : "none";
        p.lab.style.display = on ? "" : "none";
        if (!on) p.lab.innerHTML = "";
      }
      active.forEach((p) => {
        p.hit.style.left = p.lab.style.left = p.x + "px";
        p.hit.style.width = p.lab.style.width = p.w + "px";
        p.camera.aspect = p.w / p.h;
        p.camera.updateProjectionMatrix();
      });
    }
    VIEW.panes = n;
    return active;
  };
  let minorMoons = new MinorMoons(world);
  sky.minorMoons = minorMoons;
  let outerMoons = new OuterMoons(world, SATURN_TABLE && SATURN_TABLE.outer);
  sky.outerMoons = outerMoons;
  // Uranus's and Neptune's irregular moons: the same dots, same setting.
  let outerMoonsU = new OuterMoons(world, URANUS_TABLE && URANUS_TABLE.outer);
  outerMoonsU.key = "ura";
  let outerMoonsN = new OuterMoons(world, NEPTUNE_TABLE && NEPTUNE_TABLE.outer);
  outerMoonsN.key = "nep";
  sky.outerMoonsMore = [outerMoonsU, outerMoonsN, ...(sky.outerMoonsMore || [])];
  // The moons' positions: the Horizons caches written by the fetcher, read
  // now and re-read every hour (the moons use the mean elements without them).
  for (const E of [SaturnEphem, UranusEphem, NeptuneEphem]) {
    E.load();
    liveInterval(() => E.load(), 36e5);
  }
  let zoomControl = new ZoomControl(rig);
  zoomControl.onPick = (f) => {
    rig.interrupt();
    state.focus = f;
    BodyMenu.noteVisit(f);
    // Saved once the camera has arrived there.
    setTimeout(saveMemory, 4e3);
  };
  // The guided tour (saturn-src/97-guided-tour.js, data/tour.json).
  GuidedTour.init(rig, state);
  Pioneer.init(rig, state);
  // The left column never overlaps: solar weather round the clock at the
  // top; at the bottom the info panel, with the planet facts stacked on top
  // of it, the panel no taller than the room left between them.
  PanelDrag.init();
  setInterval(() => {
    const ci = document.getElementById("craftinfo"), ln = document.getElementById("learn"), so = document.getElementById("solar");
    const H = window.innerHeight;
    const lnH = ln && ln.textContent.trim() ? [...ln.children].reduce((h, k) => h + k.offsetHeight, 0) : 0;
    // (A panel dragged elsewhere, js/ui/panels.js, no longer counts here.)
    const ciShown = ci && !ci.hidden && getComputedStyle(ci).display !== "none";
    const ciOn = ciShown && !PanelDrag.moved("craftinfo");
    if (ciShown && !ciOn) ci.style.maxHeight = H - 60 + "px";
    const soOn = so && !so.classList.contains("off") && !PanelDrag.moved("solar");
    if (so && PanelDrag.moved("solar")) so.style.maxHeight = H - 32 + "px";
    // On a short screen the solar box gives up its lowest lines first.
    if (soOn) {
      const below = 70 + (lnH ? lnH + 12 : 0) + (ciOn ? Math.min(ci.offsetHeight, 166) + 12 : 0) + 12;
      const mh = Math.max(160, H - 16 - below) + "px";
      if (so.style.maxHeight !== mh) so.style.maxHeight = mh;
    }
    const top = soOn ? so.getBoundingClientRect().bottom + 12 : 24;
    // The zoom column (centred on the right) moves down clear of the list
    // of coming events when the screen is short.
    const zm = document.getElementById("zoom"), ev = document.getElementById("events");
    if (zm && ev) {
      const eb = ev.offsetHeight && !PanelDrag.moved("events") ? ev.getBoundingClientRect().bottom + 12 : 0;
      // Too tall for the room between the events and the legend: a shorter
      // zoom track (its slider works in fractions of its height).
      const lg = document.querySelector(".legend");
      const lt = lg && lg.offsetHeight ? lg.getBoundingClientRect().top - 12 : H - 8;
      const tr = zm.querySelector(".ztrack");
      if (tr) {
        const cur = tr.offsetHeight || 240;
        const fit = clamp2(240 - (zm.offsetHeight - cur + 240 - (lt - eb)), 90, 240);
        const th = fit < 240 ? fit + "px" : "";
        if (tr.style.height !== th) tr.style.height = th;
      }
      const want = eb > H / 2 - zm.offsetHeight / 2 ? Math.min(eb + zm.offsetHeight / 2, H - zm.offsetHeight / 2 - 8) + "px" : "";
      if (zm.style.top !== want) zm.style.top = want;
    }
    if (ciOn) {
      // (max-height is the content box: less the panel's padding and border.)
      const room = Math.max(140, H - top - 70 - (lnH ? lnH + 12 : 0) - (ci.offsetHeight - ci.clientHeight + 24) - 2);
      const mh = room + "px";
      if (ci.style.maxHeight !== mh) ci.style.maxHeight = mh;
    }
    if (ln) {
      const b = ciOn ? 70 + ci.offsetHeight + 12 + "px" : "";
      if (ln.style.bottom !== b) ln.style.bottom = b;
    }
    PanelDrag.apply();
  }, 250);
  // "Happening now": fly to a live target's own view.
  zoomControl.onTarget = (id) => {
    rig.interrupt();
    if (goToTarget(rig, state, id)) BodyMenu.noteVisit(id);
  };
  // Per-display memory. Each display runs its own copy of the wallpaper; they
  // share storage, so each keeps its own record, named by where its screen is.
  // Remembered: the view (each body's), the focus and the Sun view picked on
  // screen. A setting changed in Wallpaper Engine overrides the remembered
  // choice; the same value sent again at start-up does not.
  let MEM_KEY = "rte.display:" + [screen.availLeft ?? window.screenX, screen.availTop ?? window.screenY, screen.width, screen.height].map((v) => Math.round(Number(v) || 0)).join(",");
  let mem = {};
  try {
    mem = JSON.parse(localStorage.getItem(MEM_KEY) || "null") || {};
  } catch (_) {
  }
  if (Number.isFinite(mem.focus)) state.focus = mem.focus;
  if (Number.isFinite(mem.sunView)) state.sunView = mem.sunView;
  if (mem.showFields) state.showFields = true;
  if (mem.planetViews && typeof mem.planetViews === "object") {
    for (const [k, v] of Object.entries(mem.planetViews)) if (planetBodies[k] && Number.isFinite(v)) planetBodies[k].setView(v);
  }
  if (mem.camera) rig._restore = mem.camera;
  let memShown = "";
  let saveMemory = function saveMemory() {
    // (What the tour changes for show is not remembered.)
    const was = GuidedTour.active && GuidedTour._saved || {};
    mem.focus = state.focus | 0;
    mem.sunView = state.sunView | 0;
    mem.showFields = was.planetViews ? was.showFields : !!state.showFields;
    mem.planetViews = {};
    for (const [k, pb] of Object.entries(planetBodies)) mem.planetViews[k] = was.planetViews ? was.planetViews[k] : pb.view;
    const cam = rig.snapshot();
    if (cam) mem.camera = cam;
    const s = JSON.stringify(mem);
    if (s === memShown) return;
    memShown = s;
    try {
      localStorage.setItem(MEM_KEY, s);
    } catch (_) {
    }
  };
  setInterval(saveMemory, 3e3);
  window.addEventListener("beforeunload", saveMemory);
  setTimeout(() => {
    if (window.__earth) window.__earth.memoryKey = MEM_KEY;
  });
  // A Wallpaper Engine setting for something also chosen on screen.
  let syncProp = function syncProp(propKey, stateKey) {
    const p = state[propKey + "Prop"];
    if (p === void 0) return;
    mem.props = mem.props || {};
    if (mem.props[propKey] === p) return;
    mem.props[propKey] = p;
    state[stateKey] = p | 0;
  };
  zoomControl.onSunView = () => {
    const pb = planetBodies[rig.body];
    if (pb) {
      // Views offered only from a panel toggle (Io's Juno changes) are skipped.
      const vs = pb.cfg.views;
      let n = pb.view;
      do n = (n + 1) % vs.length;
      while (vs[n].panelOnly && n !== pb.view);
      pb.setView(n);
    } else state.sunView = ((state.sunView | 0) + 1) % SUN_VIEWS.length;
    saveMemory();
  };
  // The "Magnetic field" button. At Jupiter, back off far enough to see it.
  zoomControl.onFields = () => {
    state.showFields = !state.showFields;
    if (state.showFields) rig.release();
    if (state.showFields && rig.body === "jupiter" && rig.alt < 1.2e6) rig.zoomTo(1.7e6);
    if (state.showFields && rig.body === "ganymede" && rig.alt < 1.2e4) rig.zoomTo(1.6e4);
    const fz = state.showFields && FIELD_CFG[rig.body];
    if (fz && rig.alt < fz.zoom[0]) rig.zoomTo(fz.zoom[1]);
    saveMemory();
  };
  let syncSunViewProp = function syncSunViewProp() {
    syncProp("focus", "focus");
    syncProp("sunView", "sunView");
    syncProp("showFields", "showFields");
  };
  let imagery = new Imagery(earth);
  let clouds = new Clouds(earth);
  let aurora = new Aurora(earth);
  let lightning = new Lightning(earth);
  // For testing in a browser only (index.html?dbg=1): a handle on the scene.
  if (new URLSearchParams(location.search).has("dbg")) window.__rt = { rig, planetBodies, state, sky, camera, Vector3, getTourTarget, tourTargetIds, SunX, sunBody, sunCarringtonL0, renderer, PlanetX, Seasons, lightning, imagery, earth, moonBody, eph, LINES, scene, GuidedTour, BodyMenu, Pioneer, panes: () => panes };
  let tides = new Tides();
  let hud = new Hud();
  let learning = new Learning(hitsEl);
  // Wallpaper Engine sends the saved settings a moment after start-up, so the
  // first ground and cloud pass can run at the default quality. Redo them once
  // the quality is known (or changed), instead of waiting for the next refresh.
  let lastDataQuality = state.quality | 0;
  let qualityTimer = 0;
  bindProperties((q) => {
    earth.setQuality(q);
    if ((q | 0) === lastDataQuality) return;
    lastDataQuality = q | 0;
    clearTimeout(qualityTimer);
    qualityTimer = setTimeout(() => {
      imagery.refresh();
      clouds.refresh();
    }, 1500);
  });
  resolveLocation(state);
  sky.load().catch((err) => sources.errors.push(String(err)));
  imagery.start();
  clouds.start();
  aurora.start();
  lightning.start();
  tides.start();
  hud.start(eph);
  learning.start();
  let status = { sources, state, ready: false, errors: sources.errors };
  window.__earth = status;
  Object.defineProperty(status, "_debug", { value: { rig, moonBody, camera, sky, renderer, scene, panes }, enumerable: false });
  let renderScale = function renderScale() {
    const dpr = window.devicePixelRatio || 1;
    // Performance mode: never more than one pixel per screen pixel.
    if (state.performanceMode) return Math.min(dpr, 1);
    if ((state.quality | 0) >= 3 && state.supersample !== false) return Math.min(1.5, Math.max(dpr, 1.25));
    if ((state.quality | 0) >= 2) return Math.min(1.25, Math.max(dpr, 1));
    return Math.min(dpr, 1);
  };
  let resize = function resize() {
    // Asleep the canvas is one pixel; waking sets its size (js/core/gpu-memory.js).
    if (GpuMem.asleep) return;
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    renderer.setPixelRatio(renderScale());
    renderer.setSize(w, h, false);
    paneKey = "";
    status.renderScale = renderScale();
    status.drawingBuffer = { w: renderer.domElement.width, h: renderer.domElement.height };
  };
  window.addEventListener("resize", resize);
  resize();
  window.addEventListener("error", (e) => sources.errors.push(String(e.message || e.error || e)));
  window.addEventListener("unhandledrejection", (e) => sources.errors.push(String(e.reason && e.reason.message ? e.reason.message : e.reason)));
  let last = performance.now();
  let lastStep = last;
  let acc = 0;
  let frame = function frame(now) {
    requestAnimationFrame(frame);
    if (isWallpaperPaused()) {
      last = now;
      lastStep = now;
      return;
    }
    drawFrame(now);
    GpuMem.tick(now);
  };
  let drawFrame = function drawFrame(now) {
    const raw = Math.min(0.1, (now - last) / 1e3);
    last = now;
    if (status.renderScale !== renderScale()) resize();
    // How often to draw: the frame-rate governor (js/core/framerate.js).
    // Full speed (up to the Wallpaper Engine FPS limit) while the camera moves
    // or for 2 s after input, then easing down to the idle rate; effects on
    // screen ask for what they need. Input draws on the very next refresh.
    const active = layoutPanes();
    BodyClock.focus.clear();
    for (const p of active) BodyClock.focus.add(p.rig.body);
    const moving = active.some((p) => p.rig.busy() || p.rig.guided);
    const fps = FrameRate.target(now, moving);
    VIEW.fps = fps;
    acc += raw;
    // (Still never closer together than the FPS limit allows.)
    if (FrameRate.kick && (now - lastStep) / 1e3 >= 1 / FrameRate.limit() - 2e-3) {
      FrameRate.kick = false;
      acc = Math.max(acc, 1 / fps);
    }
    // 2 ms early is fine: the display's refresh rarely divides evenly.
    if (acc < 1 / fps - 2e-3) return;
    // (A drawn-early frame's 2 ms is paid back, so the average never tops the limit.)
    acc = Math.min(Math.max(-2e-3, acc - 1 / fps), 1 / fps);
    FrameRate.stats.drawn++;
    // Time since the last rendered step, not since the last display refresh.
    const dt = Math.min(0.25, (now - lastStep) / 1e3);
    lastStep = now;
    const date = simDate();
    const skyState = eph.update(date);
    _tourSky = skyState;
    status.lastSky = skyState;
    earth.update(skyState, state);
    // Performance mode: the Earth's fast layers on every other drawn frame.
    if (!state.performanceMode || (FrameRate.stats.drawn & 1) === 0) {
      clouds.update(state, skyState);
      aurora.update(state);
      lightning.update(state, skyState);
    }
    syncSunViewProp();
    const split = active.length > 1;
    VIEW.anySun = active.some((p) => p.rig.body === "sun" && !p.rig.fly);
    // Live lightning is fetched only while some pane is looking at the Earth.
    VIEW.earthOnScreen = active.some((p) => p.rig.body === "earth");
    VIEW.touring = active.some((p) => !!p.state.tour || p.rig.guided);
    renderer.setScissorTest(split);
    // One pass per pane, the main view last (what runs after the passes,
    // such as the ground imagery, follows the main view).
    for (const p of active) {
      const cam = p.camera, r = p.rig, st = p.state;
      VIEW.w = p.w;
      VIEW.h = p.h;
      sky.labelLayer = p.lab;
      moonBody.update(skyState, st, cam, r);
      // Twice: before the rig (where they are now, for the camera to follow)
      // and after it (what depends on this frame's camera).
      for (const pb of Object.values(planetBodies)) pb.update(skyState, st, cam, null);
      if (!r.guided) p.tour.update(dt);
      r.update(dt, skyState, st);
      for (const pb of Object.values(planetBodies)) pb.update(skyState, st, cam, r);
      minorMoons.update(planetBodies.jupiter, skyState, st, cam, r);
      outerMoons.update(planetBodies.saturn, skyState, st, cam, r);
      outerMoonsU.update(planetBodies.uranus, skyState, st, cam, r);
      outerMoonsN.update(planetBodies.neptune, skyState, st, cam, r);
      Spacecraft.update(skyState, st, cam, r);
      if (typeof smallBodiesUpdate === "function") smallBodiesUpdate(skyState, st, cam, r);
      // In the Roadster, zooming narrows the field of view (the camera only
      // ever sits a few thousand km off the car, which shows nothing).
      if (cam._fov0 === void 0) cam._fov0 = cam.fov;
      const mag = r.body === "roadster" ? Math.max(1, ROADSTER_HOME / Math.max(1, r.alt)) : 1;
      const fovWant = 2 * Math.atan(Math.tan(cam._fov0 * Math.PI / 360) / mag) * 180 / Math.PI;
      if (Math.abs(cam.fov - fovWant) > 1e-9) {
        cam.fov = fovWant;
        cam.updateProjectionMatrix();
      }
      // At Mercury or Venus the planet's own orbit runs right past the camera
      // and across the globe: fade the orbits out over a longer reach there.
      if (sky.planetPaths && sky.planetPaths.material) {
        const atPlanet = !!planetBodies[r.body];
        sky.planetPaths.material.uniforms.uNear.value.set(atPlanet ? 1e7 : 4e5, atPlanet ? 6e7 : 4e6);
      }
      // This pane's body in focus: its orbit line gets the gentle highlight.
      LINES.hiKey = r.body;
      // After the rig, so the Sun's halo faces this frame's camera.
      sunBody.update(skyState, st, cam, r);
      // Solar storms (CMEs) and Deep Space Network beams (saturn-src/80-sun.js).
      if (typeof SunX !== "undefined") SunX.update(skyState, st, cam, r);
      sky.update(skyState, st, cam);
      heliosphere.update(skyState, cam);
      setLogDepth(2 / (Math.log(cam.far + 1) / Math.LN2));
      renderer.setViewport(p.x, p.gy, p.w, p.h);
      renderer.setScissor(p.x, p.gy, p.w, p.h);
      // Spacecraft 3D models when close (and the near plane they need).
      if (typeof CraftLook !== "undefined") CraftLook.beforeRender(cam, skyState, r);
      renderer.render(scene, cam);
    }
    // Labels: swapped onto the page only when they changed (js/core/sky.js).
    commitLabels();
    // In the Roadster's driver's seat: the cockpit, and the trip so far.
    const carPane = active.find((p) => p.rig.body === "roadster" && !p.rig.fly);
    const inCar = !!carPane && !!roadster.trip;
    if (cockpitEl && cockpitEl.hidden === inCar) cockpitEl.hidden = !inCar;
    if (inCar) {
      const css = split ? `left:${carPane.x}px;top:${carPane.y}px;width:${carPane.w}px;height:${carPane.h}px;right:auto;bottom:auto` : "";
      if (cockpitEl._css !== css) {
        cockpitEl._css = css;
        cockpitEl.style.cssText = css;
      }
    }
    if (inCar && performance.now() - (cockpitEl._at || 0) > 1e3) {
      cockpitEl._at = performance.now();
      const tr = roadster.trip;
      const lt = Math.round(tr.earthKm / 299792.458);
      const launched = (skyState.date.getTime() - Date.UTC(2018, 1, 6, 20, 45)) / 864e5;
      if (!cockpitEl._ck) cockpitEl._ck = buildCockpit(cockpitEl);
      cockpitEl._ck.set([tr.kms, tr.sunAu], [
        `${(tr.earthKm / 1e6).toFixed(1)} million km from Earth`,
        `Radio delay ${Math.floor(lt / 60)} min ${lt % 60} s · ${tr.sunAu.toFixed(3)} AU from the Sun`,
        `Day ${Math.floor(launched).toLocaleString()} since launch · JPL Horizons -143205`
      ]);
    }
    zoomControl.update(state);
    // Close-up ground imagery: check often (cheap; it only fetches when the
    // view leaves the current image), but not while the view is still moving.
    if ((status._det || 0) < now && !rig.dragging && !rig.zoom) {
      status._det = now + 600;
      imagery.detail(state);
    }
    if ((status._aux || 0) < now) {
      status._aux = now + 4e3;
      tides.nearest(state.viewLat, state.viewLon, state.altitudeKm);
    }
    hud.tick(date);
    learning.tick(dt);
    Pioneer.tick(dt);
    status.ready = true;
    status.view = { lat: state.viewLat, lon: state.viewLon, alt: state.altitudeKm };
  };
  GpuMem.init(renderer, scene, () => {
    acc = 1;
    drawFrame(performance.now());
  }, resize);
  requestAnimationFrame(frame);
