  // src/layers/tides.js
  let FALLBACK = [
    { id: "9410230", name: "La Jolla, CA", lat: 32.867, lon: -117.257 },
    { id: "9414290", name: "San Francisco, CA", lat: 37.806, lon: -122.465 },
    { id: "9410660", name: "Los Angeles, CA", lat: 33.72, lon: -118.272 },
    { id: "9447130", name: "Seattle, WA", lat: 47.602, lon: -122.339 },
    { id: "8518750", name: "The Battery, NY", lat: 40.7, lon: -74.015 },
    { id: "8443970", name: "Boston, MA", lat: 42.355, lon: -71.052 },
    { id: "8723214", name: "Virginia Key, FL", lat: 25.732, lon: -80.162 },
    { id: "8771450", name: "Galveston, TX", lat: 29.31, lon: -94.793 },
    { id: "1612340", name: "Honolulu, HI", lat: 21.307, lon: -157.867 },
    { id: "9455920", name: "Anchorage, AK", lat: 61.238, lon: -149.89 }
  ];
  let Tides = class {
    constructor() {
      this.stations = FALLBACK.slice();
      this.cache = /* @__PURE__ */ new Map();
    }
    start() {
      this._loadStations();
    }
    async _loadStations() {
      try {
        const res = await fetch("https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=tidepredictions");
        if (!res.ok) return;
        const json = await res.json();
        const list = json.stations || json.stationList || [];
        const parsed = [];
        for (const s of list) {
          const lat = Number(s.lat);
          const lon = Number(s.lng ?? s.lon);
          const id = s.id || s.station;
          if (!id || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
          parsed.push({ id: String(id), name: s.name || id, lat, lon });
        }
        if (parsed.length > 20) this.stations = parsed;
      } catch (err) {
        note("Tide station list unavailable, using a short US list");
      }
    }
    async nearest(lat, lon, altitudeKm) {
      if (altitudeKm > 900) {
        sources.tide = null;
        return null;
      }
      let best = null;
      let bestD = 1e9;
      for (const s of this.stations) {
        const d = haversine(lat, lon, s.lat, s.lon);
        if (d < bestD) {
          bestD = d;
          best = s;
        }
      }
      if (!best || bestD > 180) {
        sources.tide = null;
        return null;
      }
      const key = best.id + (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      if (!this.cache.has(key)) {
        const begin = ymd2(/* @__PURE__ */ new Date());
        const end = ymd2(new Date(Date.now() + 2 * 864e5));
        const url = `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?begin_date=${begin}&end_date=${end}&station=${best.id}&product=predictions&datum=MLLW&time_zone=gmt&interval=hilo&units=metric&format=json`;
        try {
          const json = await (await fetch(url)).json();
          this.cache.set(key, json.predictions || []);
        } catch (err) {
          this.cache.set(key, []);
        }
      }
      const preds = this.cache.get(key) || [];
      const now = Date.now();
      const upcoming = preds.map((p) => ({ ...p, time: Date.parse(p.t.replace(" ", "T") + "Z") })).filter((p) => p.time > now).slice(0, 2);
      sources.tide = {
        name: best.name,
        km: Math.round(bestD),
        upcoming
      };
      return sources.tide;
    }
  };
  let haversine = function haversine(lat1, lon1, lat2, lon2) {
    const r = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    return 2 * r * Math.asin(Math.min(1, Math.sqrt(a)));
  };
  let ymd2 = function ymd2(d) {
    return d.toISOString().slice(0, 10).replace(/-/g, "");
  };

  // src/layers/location.js
  let GEO_KEY = "earthwall-geo";
  let resolveLocation = async function resolveLocation(state2) {
    if (state2.lockLocation) {
      sources.location = { label: state2.locationLabel || "Session", detail: `${state2.lat.toFixed(2)}\xB0, ${state2.lon.toFixed(2)}\xB0` };
      return;
    }
    if (state2.locationMode === 2) {
      state2.lat = state2.manualLat;
      state2.lon = state2.manualLon;
      state2.locationLabel = "Manual";
      sources.location = { label: "Manual", detail: fmt(state2.lat, state2.lon) };
      return;
    }
    if (state2.locationMode === 1 && state2.place.trim()) {
      const hit = await geocode(state2.place.trim());
      if (hit) {
        state2.lat = hit.lat;
        state2.lon = hit.lon;
        state2.locationLabel = hit.label;
        sources.location = { label: hit.label, detail: fmt(hit.lat, hit.lon) };
        return;
      }
    }
    const cached = readCache();
    if (cached) {
      state2.lat = cached.lat;
      state2.lon = cached.lon;
      state2.locationLabel = cached.label;
      sources.location = { label: cached.label, detail: "Cached IP location" };
    }
    const live = await ipLocate();
    if (live) {
      state2.lat = live.lat;
      state2.lon = live.lon;
      state2.locationLabel = live.label;
      sources.location = { label: live.label, detail: "IP geolocation" };
      writeCache(live);
      return;
    }
    if (!cached) {
      state2.lat = 0;
      state2.lon = 0;
      state2.locationLabel = "0\xB0, 0\xB0";
      sources.location = { label: "Unknown", detail: "Geolocation failed, using 0\xB0, 0\xB0" };
    }
  };
  let ipLocate = async function ipLocate() {
    const providers = [
      async () => {
        const j = await (await fetch("https://get.geojs.io/v1/ip/geo.json")).json();
        return { lat: Number(j.latitude), lon: Number(j.longitude), label: [j.city, j.region, j.country].filter(Boolean).join(", ") };
      },
      async () => {
        const j = await (await fetch("https://ipwho.is/")).json();
        if (!j.success) throw new Error("ipwho");
        return { lat: Number(j.latitude), lon: Number(j.longitude), label: [j.city, j.region, j.country].filter(Boolean).join(", ") };
      }
    ];
    for (const fn of providers) {
      try {
        const hit = await fn();
        if (Number.isFinite(hit.lat) && Number.isFinite(hit.lon)) return hit;
      } catch (err) {
        note(err);
      }
    }
    return null;
  };
  let geocode = async function geocode(query) {
    const zip = query.match(/^(\d{5})(?:[-\s].*)?(?:,\s*([A-Za-z]{2}))?$/);
    const postal = query.match(/^([A-Za-z]{2})[\s,]+([A-Za-z0-9 ]+)$/);
    try {
      if (zip) {
        const country = (zip[2] || "us").toLowerCase();
        const j = await (await fetch(`https://api.zippopotam.us/${country}/${zip[1]}`)).json();
        const p = j.places && j.places[0];
        if (p) return { lat: Number(p.latitude), lon: Number(p.longitude), label: `${p["place name"]}, ${p["state abbreviation"] || country.toUpperCase()}` };
      } else if (postal && postal[1].length === 2 && /\d/.test(postal[2])) {
        const j = await (await fetch(`https://api.zippopotam.us/${postal[1].toLowerCase()}/${encodeURIComponent(postal[2].trim())}`)).json();
        const p = j.places && j.places[0];
        if (p) return { lat: Number(p.latitude), lon: Number(p.longitude), label: `${p["place name"]}, ${postal[1].toUpperCase()}` };
      }
    } catch (err) {
      note(err);
    }
    try {
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=8&language=en&format=json`;
      const j = await (await fetch(url)).json();
      const rows = j.results || [];
      if (!rows.length) return null;
      const q = query.toLowerCase();
      rows.sort((a, b) => score(b, q) - score(a, q));
      const hit = rows[0];
      return {
        lat: hit.latitude,
        lon: hit.longitude,
        label: [hit.name, hit.admin1, hit.country_code].filter(Boolean).join(", ")
      };
    } catch (err) {
      note(err);
      return null;
    }
  };
  let score = function score(row, q) {
    let s = Math.log10((row.population || 1e3) + 10);
    const blob = `${row.name} ${row.admin1 || ""} ${row.country || ""} ${row.country_code || ""}`.toLowerCase();
    for (const word of q.split(/[\s,]+/)) {
      if (word && blob.includes(word)) s += 3;
    }
    return s;
  };
  let readCache = function readCache() {
    try {
      const j = JSON.parse(localStorage.getItem(GEO_KEY) || "null");
      if (!j || Date.now() - j.t > 24 * 3600 * 1e3) return null;
      return j;
    } catch (err) {
      return null;
    }
  };
  let writeCache = function writeCache(hit) {
    try {
      localStorage.setItem(GEO_KEY, JSON.stringify({ ...hit, t: Date.now() }));
    } catch (err) {
    }
  };
  let fmt = function fmt(lat, lon) {
    return `${lat.toFixed(2)}\xB0, ${lon.toFixed(2)}\xB0`;
  };

