  // src/core/state.js
  let state = {
    locationMode: 0,
    place: "",
    manualLat: 0,
    manualLon: 0,
    lat: 0,
    lon: 0,
    locationLabel: "",
    lockLocation: false,
    viewMode: 0,
    terminatorSide: 0,
    customLat: 0,
    customLon: 0,
    globeScale: 1,
    autoReturn: true,
    returnSec: 20,
    tour: false,
    tourSec: 40,
    split: 1,
    splitTour: true,
    screenLayout: "",
    showClouds: true,
    cloudOpacity: 0.85,
    cloudMotion: true,
    cloudSource: 0,
    showPrecip: false,
    showLights: true,
    showAurora: true,
    auroraIntensity: 0.85,
    showKp: false,
    showLightning: true,
    lightningIntensity: 0.75,
    lightningFadeMin: 18,
    showEvents: true,
    showZoom: true,
    showStarLabels: false,
    showConstellations: false,
    showConstellationNames: true,
    constellationLang: 0,
    showSkyLabels: true,
    showMoon3d: true,
    showPlanets3d: true,
    showSun: true,
    showOrbits: true,
    sunView: 0,
    sunLayer: 0,
    sunFilter: 1,
    moonSize: 1,
    focus: 0,
    showMilkyWay: true,
    clockMode: 0,
    hour12: false,
    offsetHours: 0,
    offsetDays: 0,
    textOpacity: 0.62,
    quality: 1,
    supersample: true,
    showTide: false,
    showDsn: true,
    showStorms: true,
    bigPlanets: false,
    showFlares: true,
    // Jupiter's and Ganymede's magnetic fields (magnetic.js), off at first.
    showFields: false,
    bulge: 0,
    learning: false,
    showLegend: false,
    fps: 30,
    viewLat: 0,
    viewLon: 0,
    altitudeKm: 15e3,
    userMoved: false,
    idleSec: 0
  };
  let bulgeExaggeration = function bulgeExaggeration() {
    return Math.pow(10, state.bulge / 20);
  };
  let applyQuery = function applyQuery() {
    const q = new URLSearchParams(location.search);
    if (q.has("lat") && q.has("lon")) {
      state.lat = Number(q.get("lat"));
      state.lon = Number(q.get("lon"));
      state.manualLat = state.lat;
      state.manualLon = state.lon;
      state.locationMode = 2;
      state.lockLocation = true;
      state.locationLabel = "set for this session";
      state.viewLat = state.lat;
      state.viewLon = state.lon;
    }
    const view = q.get("view");
    const views = { location: 0, terminator: 1, subsolar: 2, custom: 3, free: 4 };
    if (view && views[view] !== void 0) state.viewMode = views[view];
    if (q.has("alt")) {
      state.altitudeKm = Number(q.get("alt"));
      state.preferredAlt = state.altitudeKm;
    }
    if (q.get("learn") === "1") state.learning = true;
    if (q.has("bulge")) state.bulge = Number(q.get("bulge"));
    if (q.has("quality")) state.quality = Number(q.get("quality"));
    if (q.get("ss") === "0") state.supersample = false;
    if (q.has("offsetHours")) state.offsetHours = Number(q.get("offsetHours"));
    // ?lang=de (tests): the Language setting (js/core/i18n.js).
    if (q.has("lang")) {
      const i = I18N_LANGS.indexOf(q.get("lang"));
      state.constellationLang = i < 0 ? 0 : i + 2;
    }
  };

  // src/core/time.js
  let simDate = function simDate() {
    const ms = Date.now() + (state.offsetDays * 24 + state.offsetHours) * 3600 * 1e3;
    return new Date(ms);
  };
  let offsetActive = function offsetActive() {
    return state.offsetDays !== 0 || Math.abs(state.offsetHours) > 0.01;
  };
  let offsetLabel = function offsetLabel() {
    const hours = state.offsetDays * 24 + state.offsetHours;
    if (Math.abs(hours) < 0.01) return "";
    const sign = hours > 0 ? "+" : "\u2212";
    const abs = Math.abs(hours);
    if (abs >= 48) return `${sign}${Math.round(abs / 24)} d`;
    if (Number.isInteger(state.offsetHours) && state.offsetDays === 0) return `${sign}${Math.abs(state.offsetHours)} h`;
    return `${sign}${abs.toFixed(1)} h`;
  };
  let MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  let formatClock = function formatClock(date, utc, hour12) {
    const h0 = utc ? date.getUTCHours() : date.getHours();
    const mi = utc ? date.getUTCMinutes() : date.getMinutes();
    const s = utc ? date.getUTCSeconds() : date.getSeconds();
    const day = utc ? date.getUTCDate() : date.getDate();
    const mon = MON[utc ? date.getUTCMonth() : date.getMonth()];
    const year = utc ? date.getUTCFullYear() : date.getFullYear();
    let h = h0;
    let suffix = "";
    if (hour12) {
      suffix = h0 >= 12 ? " PM" : " AM";
      h = h0 % 12;
      if (h === 0) h = 12;
    }
    const p = (n) => String(n).padStart(2, "0");
    // The date in the chosen language (js/core/i18n.js); English as before.
    const loc = typeof I18N !== "undefined" && I18N.lang !== "en" ? I18N.locale() : null;
    return {
      time: `${p(h)}:${p(mi)}:${p(s)}${suffix}`,
      date: loc ? date.toLocaleDateString(loc, { year: "numeric", month: "short", day: "numeric", timeZone: utc ? "UTC" : void 0 }) : `${mon} ${day}, ${year}`,
      zone: utc ? "UTC" : "local"
    };
  };
  let formatWhen = function formatWhen(date) {
    const p = (n) => String(n).padStart(2, "0");
    const loc = typeof I18N !== "undefined" && I18N.lang !== "en" ? I18N.locale() : null;
    const day = loc ? date.toLocaleDateString(loc, { month: "short", day: "2-digit", timeZone: "UTC" }) : `${MON[date.getUTCMonth()]} ${p(date.getUTCDate())}`;
    return `${day}  ${p(date.getUTCHours())}:${p(date.getUTCMinutes())} UTC`;
  };
  let ageText = function ageText(iso) {
    if (!iso) return "bundled";
    const min = (Date.now() - new Date(iso).getTime()) / 6e4;
    if (!Number.isFinite(min) || min < 0) return "just updated";
    if (min < 1.5) return "just now";
    if (min < 90) return `${Math.round(min)} min old`;
    const h = min / 60;
    if (h < 48) return `${h < 10 ? h.toFixed(1) : Math.round(h)} h old`;
    return `${Math.round(h / 24)} d old`;
  };

  // src/core/origin.js
  let shift = new Vector3();
  let recenter = function recenter(world2, focusKm) {
    if (!focusKm) {
      world2.position.set(0, 0, 0);
      return;
    }
    shift.copy(focusKm).multiplyScalar(-1);
    world2.position.copy(shift);
  };

