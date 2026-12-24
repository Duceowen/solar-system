  // src/ui/properties.js
  // The settings schema: every Wallpaper Engine property the wallpaper reads,
  // one row each: key (project.json, lower case), type, default, group (the
  // "Show settings" page it is on), label, and how it sets the state (state
  // key, or set(v)). hidden: not in project.json (yet). project.json is laid
  // out to match (pages by condition on "settingspage").
  // Merged settings (Dec 2026): five pairs of toggles became combos with new
  // keys; the old keys (old: {...}) are still honoured once if Wallpaper
  // Engine sends them, so an old choice carries over.
  let SETTINGS_GROUPS = ["Basic", "Display", "Objects", "Live data", "Sun", "Tour", "Location and screens"];
  let SETTINGS = [
    { key: "settingspage", type: "combo", def: 0, group: "Basic", label: "Show settings" },
    { key: "tour", type: "bool", def: false, group: "Basic", label: "Solar System tour", state: "tour" },
    { key: "quality", type: "combo", def: 1, group: "Basic", label: "Quality", state: "quality" },
    // Performance mode (Dec 2026): every feature stays; only the dials turn
    // further (js/core/framerate.js, renderScale, BodyClock, PlanetBody._lod).
    { key: "performancemode", type: "bool", def: false, group: "Basic", label: "Performance mode", desc: "Uses less of your computer. Everything still shows; motion is a bit less smooth when you're not using it.", state: "performanceMode" },
    { key: "locationmode", type: "combo", def: 0, group: "Basic", label: "Location", state: "locationMode" },
    { key: "viewmode", type: "combo", def: 0, group: "Basic", label: "View", state: "viewMode" },
    { key: "planets3d", type: "bool", def: true, group: "Basic", label: "3D planets and their moons", state: "showPlanets3d" },
    { key: "orbits", type: "bool", def: true, group: "Basic", label: "Orbit lines", state: "showOrbits" },
    { key: "orbitbrightness", type: "slider", def: 1, group: "Basic", label: "Orbit line brightness", set: (v) => LINES.orbit = clamp2(Number(v) || 0, 0, 2) },
    { key: "skylabels", type: "bool", def: true, group: "Basic", label: "Labels", state: "showSkyLabels" },
    { key: "sunmode", type: "combo", def: 1, group: "Basic", label: "Sun",
      set: (v) => { v |= 0; state.showSun = v > 0; if (v > 0) state.sunViewProp = v - 1; },
      old: { sun: (o) => o.sunview === void 0 ? (o.sun ? 1 : 0) : o.sun ? (o.sunview | 0) + 1 : 0, sunview: null } },
    // Display
    { key: "constellationsmode", type: "combo", def: 0, group: "Display", label: "Constellations",
      set: (v) => { v |= 0; state.showConstellations = v > 0; state.showConstellationNames = v === 2; },
      old: { constellations: (o) => o.constellations ? (o.constellationnames === false ? 1 : 2) : 0, constellationnames: null } },
    { key: "constellationbrightness", type: "slider", def: 1, group: "Display", label: "Constellation line brightness", set: (v) => LINES.con = clamp2(Number(v) || 0, 0, 2) },
    // One language for the whole wallpaper: names in the sky and all text
    // (js/core/i18n.js). 1 = English with Latin constellation names.
    { key: "constellationlang", type: "combo", def: 0, group: "Display", label: "Language",
      set: (v) => { state.constellationLang = v | 0; I18N.select(v); } },
    { key: "starlabels", type: "bool", def: false, group: "Display", label: "Star labels", state: "showStarLabels" },
    { key: "milkyway", type: "bool", def: true, group: "Display", label: "Milky Way", state: "showMilkyWay" },
    { key: "clockstyle", type: "combo", def: 0, group: "Display", label: "Clock",
      set: (v) => { v |= 0; state.clockMode = [0, 1, 1, 2, 2][v] ?? 0; state.hour12 = v === 2 || v === 4; },
      old: { clockmode: (o) => { const m = o.clockmode | 0, h = !!o.hour12; return m === 0 ? 0 : m === 1 ? (h ? 2 : 1) : h ? 4 : 3; }, hour12: null } },
    { key: "showevents", type: "bool", def: true, group: "Display", label: "Events panel", state: "showEvents" },
    { key: "showzoom", type: "bool", def: true, group: "Display", label: "Zoom slider and body menu", state: "showZoom" },
    { key: "textopacity", type: "slider", def: 0.62, group: "Display", label: "Text opacity", state: "textOpacity" },
    { key: "legend", type: "bool", def: false, group: "Display", label: "Overlay legend", state: "showLegend" },
    { key: "learning", type: "bool", def: false, group: "Display", label: "Learning mode", state: "learning" },
    { key: "supersample", type: "bool", def: true, group: "Display", label: "Ultra supersampling", state: "supersample" },
    { key: "globesize", type: "slider", def: 1, group: "Display", label: "Globe size", state: "globeScale" },
    { key: "autoreturn", type: "bool", def: true, group: "Display", label: "Return to the view after idle", state: "autoReturn" },
    { key: "returnsec", type: "slider", def: 20, group: "Display", label: "Idle seconds before return", state: "returnSec" },
    { key: "offsethours", type: "slider", def: 0, group: "Display", label: "Time offset (hours)", state: "offsetHours" },
    { key: "offsetdays", type: "slider", def: 0, group: "Display", label: "Time offset (days)", state: "offsetDays" },
    // Objects
    { key: "moonmode", type: "combo", def: 2, group: "Objects", label: "Moon",
      set: (v) => { v |= 0; state.showMoon3d = v > 0; if (v > 0) state.moonSize = v - 1; },
      old: { moon3d: (o) => o.moon3d === false ? 0 : (o.moonsize === void 0 ? 1 : o.moonsize | 0) + 1, moonsize: null } },
    { key: "outermoons", type: "bool", def: false, group: "Objects", label: "Small far-off moons", state: "showOuterMoons" },
    { key: "bigplanets", type: "bool", def: false, group: "Objects", label: "Make far-off planets look bigger", state: "bigPlanets" },
    { key: "focus", type: "combo", def: 0, group: "Objects", label: "Focus on", state: "focusProp" },
    { key: "bulge", type: "slider", def: 0, group: "Objects", label: "Tidal bulge", state: "bulge" },
    // Live data
    { key: "cloudlayer", type: "combo", def: 1, group: "Live data", label: "Clouds",
      set: (v) => { v |= 0; state.showClouds = v > 0; if (v > 0) state.cloudSource = v - 1; },
      old: { showclouds: (o) => o.showclouds === false ? 0 : (o.cloudsource | 0) + 1, cloudsource: null } },
    { key: "cloudopacity", type: "slider", def: 0.85, group: "Live data", label: "Cloud opacity", state: "cloudOpacity" },
    { key: "cloudmotion", type: "bool", def: true, group: "Live data", label: "Cloud motion extrapolation", state: "cloudMotion" },
    { key: "showprecip", type: "bool", def: false, group: "Live data", label: "Precipitation tint", state: "showPrecip" },
    { key: "citylights", type: "bool", def: true, group: "Live data", label: "City lights", state: "showLights" },
    { key: "showaurora", type: "bool", def: true, group: "Live data", label: "Aurora", state: "showAurora" },
    { key: "auroraintensity", type: "slider", def: 0.85, group: "Live data", label: "Aurora intensity", state: "auroraIntensity" },
    { key: "showkp", type: "bool", def: false, group: "Live data", label: "Kp readout", state: "showKp" },
    { key: "showlightning", type: "bool", def: true, group: "Live data", label: "Lightning", state: "showLightning" },
    { key: "lightningintensity", type: "slider", def: 0.75, group: "Live data", label: "Lightning intensity", state: "lightningIntensity" },
    { key: "showtide", type: "bool", def: false, group: "Live data", label: "Ocean tide overlay", state: "showTide" },
    { key: "showdsn", type: "bool", def: true, group: "Live data", label: "Deep Space Network links", state: "showDsn" },
    { key: "showstorms", type: "bool", def: true, group: "Live data", label: "Solar storm clouds", state: "showStorms" },
    { key: "showflares", type: "bool", def: true, group: "Live data", label: "Solar flare markers", state: "showFlares" },
    { key: "showfields", type: "bool", def: false, group: "Live data", label: "Magnetic fields", state: "showFieldsProp" },
    // Sun: the Sun's own (sunmode is on the first page).
    // Tour
    { key: "toursec", type: "slider", def: 40, group: "Tour", label: "Tour: seconds at each stop (random tour)", state: "tourSec" },
    { key: "splittour", type: "bool", def: true, group: "Tour", label: "Other screens tour the Solar System", state: "splitTour" },
    // Location and screens
    { key: "place", type: "textinput", def: "", group: "Location and screens", label: "City, region, or ZIP and country", set: (v) => state.place = String(v || "") },
    { key: "lat", type: "slider", def: 0, group: "Location and screens", label: "Latitude", state: "manualLat" },
    { key: "long", type: "slider", def: 0, group: "Location and screens", label: "Longitude", state: "manualLon" },
    { key: "terminatorside", type: "combo", def: 0, group: "Location and screens", label: "Terminator", state: "terminatorSide" },
    { key: "customlat", type: "slider", def: 0, group: "Location and screens", label: "Custom latitude", state: "customLat" },
    { key: "customlong", type: "slider", def: 0, group: "Location and screens", label: "Custom longitude", state: "customLon" },
    { key: "split", type: "combo", def: 1, group: "Location and screens", label: "Split across screens", state: "split" },
    { key: "screenlayout", type: "textinput", def: "", group: "Location and screens", label: "Screen layout", set: (v) => state.screenLayout = String(v || "") },
    { key: "rightmargin", type: "slider", def: 100, group: "Location and screens", label: "Right edge margin", set: (v) => document.documentElement.style.setProperty("--edge-right", `${Number(v) || 0}px`) }
  ];
  let SETTING_BY_KEY = new Map(SETTINGS.map((s) => [s.key, s]));
  // Old key -> the merged setting that reads it.
  let SETTING_OLD = new Map();
  for (const s of SETTINGS) if (s.old) for (const k of Object.keys(s.old)) SETTING_OLD.set(k, s);
  let applySetting = function applySetting(s, v) {
    if (s.set) s.set(v);
    else if (s.state) state[s.state] = s.type === "bool" ? !!v : s.type === "textinput" ? String(v ?? "") : Number(v);
  };
  // (The state's own defaults match the schema's; nothing is applied at
  // start-up, so the focus and Sun view remembered per display survive.)
  let bindProperties = function bindProperties(onQuality) {
    const apply = (props) => {
      if (!props) return;
      let locationChanged = false;
      const vals = {};
      for (const [key, value] of Object.entries(props)) vals[key.toLowerCase()] = value && typeof value === "object" && "value" in value ? value.value : value;
      // Old keys of merged settings: honoured when the new key is not sent,
      // or once when it still has its default (the first run after the update).
      for (const [ok, s] of SETTING_OLD) {
        if (!(ok in vals) || !s.old[ok]) continue;
        let done = {};
        try {
          done = JSON.parse(localStorage.getItem("rte.merged") || "{}");
        } catch (_) {}
        if (s.key in vals && (vals[s.key] !== s.def || done[s.key])) continue;
        vals[s.key] = s.old[ok](vals);
        done[s.key] = 1;
        try {
          localStorage.setItem("rte.merged", JSON.stringify(done));
        } catch (_) {}
      }
      for (const [id, v] of Object.entries(vals)) {
        const s = SETTING_BY_KEY.get(id);
        if (s) applySetting(s, v);
        if (id === "locationmode" || id === "place" || id === "lat" || id === "long") locationChanged = true;
      }
      if (locationChanged && !state.lockLocation) resolveLocation(state);
      if (onQuality) onQuality(state.quality);
    };
    // Where settings come from: Wallpaper Engine's listener, or the app's own
    // settings panel (js/platform/*.js, whichever index.html loads).
    Platform.init(apply);
  };

