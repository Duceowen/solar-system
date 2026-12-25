  // src/ui/hud.js
  let Hud = class {
    constructor() {
      const root = document.getElementById("hud");
      root.innerHTML = `
      <div class="events" id="events"><div class="clock" id="clock"></div><div id="evbody"></div></div>
      <div class="legend" id="legend"></div>
      <div class="flag" id="flag"></div>
      <div class="tide" id="tide"></div>
    `;
      this.clock = root.querySelector("#clock");
      this.events = root.querySelector("#events");
      this.evBody = root.querySelector("#evbody");
      this.legend = root.querySelector("#legend");
      this.flag = root.querySelector("#flag");
      this.tide = root.querySelector("#tide");
      this.list = [];
    }
    start(eph2) {
      this.eph = eph2;
      this.renderClock(/* @__PURE__ */ new Date());
    }
    tick(date) {
      document.documentElement.style.setProperty("--text-a", String(state.textOpacity));
      this.renderClock(date);
      if (this.eph && (!this._at || date.getTime() - this._at > 60 * 1e3)) {
        this._at = date.getTime();
        this.list = this.eph.upcoming(date, sources.kpForecast);
      }
      this.renderEvents();
      this.renderFlag();
      this.renderTide();
      this.renderLegend();
    }
    renderClock(date) {
      const utc = formatClock(date, true, state.hour12);
      const local = formatClock(date, false, state.hour12);
      const mode = state.clockMode;
      let html = "";
      if (mode === 0 || mode === 2) {
        html += `<div class="time">${utc.time} <span>UTC</span></div>${mode === 0 ? `<div class="sub">${utc.date}</div>` : ""}`;
      }
      if (mode === 1 || mode === 2) {
        html += `<div class="time">${local.time} <span>local</span></div><div class="sub">${local.date}</div>`;
      }
      if (offsetActive()) html += `<div class="sub warn">Simulated time ${offsetLabel()} \xB7 lighting and stars, not the satellite photo</div>`;
      if (state.showKp && sources.kp) html += `<div class="sub">Kp ${Number(sources.kp.value).toFixed(2)}</div>`;
      if (sources.storm) html += `<div class="sub warn">${sources.storm.title}</div>`;
      if (html !== this._ckHtml) this.clock.innerHTML = this._ckHtml = html;
      // One colour at a time, drifting through the real colours of stars from
      // the hottest to the coolest and back, four small steps a second.
      const step = Math.floor(performance.now() / 250);
      if (step !== this._ckStep) {
        this._ckStep = step;
        const C = [[155, 190, 255], [235, 240, 255], [255, 222, 130], [255, 165, 90]];
        const x = (1 - Math.cos(step / 4 / 40 * 2 * Math.PI)) / 2 * (C.length - 1), i = Math.min(C.length - 2, Math.floor(x));
        this.clock.style.setProperty("--ck", `rgb(${C[i].map((v, n) => Math.round(v + (C[i + 1][n] - v) * (x - i))).join(",")})`);
      }
    }
    renderEvents() {
      if (!state.showEvents) {
        // The clock stays, alone in its panel.
        if (this._evHtml !== "") this.evBody.innerHTML = this._evHtml = "";
        return;
      }
      // The clock's own time zone; three at a time, the next three every 9 s.
      const local = state.clockMode !== 0;
      const when = (t) => local ? t.toLocaleString(I18N.dateLocale("en-US"), { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: !!state.hour12 }) : formatWhen(t).replace(" UTC", "");
      const pages = Math.max(1, Math.ceil(this.list.length / 3)), pg = Math.floor(performance.now() / 9e3) % pages;
      const rows = this.list.slice(pg * 3, pg * 3 + 3).map((ev) => `<div class="pn-row"><b>${ev.title}</b><span>${when(ev.t)}</span></div>`).join("");
      // A solar storm predicted to reach the Earth (NASA DONKI): always on top.
      const st = typeof SunX !== "undefined" ? SunX.earthStorms().filter((s) => !s.here) : [];
      const warn = st.length ? `<div class="pn-alert"><b>${st.length > 1 ? `${st.length} solar storms may reach Earth` : "Solar storm may reach Earth"}</b>${st.slice(0, 3).map((s) => `<div class="pn-row"><span>${when(new Date(s.t))}${local ? "" : " UTC"}</span><span>${[s.impact, s.kp].filter(Boolean).map((x) => `<span>${x}</span>`).join(" · ")}</span></div>`).join("")}</div>` : "";
      const html = `<h2 title="Drag to move, double-click to put back">${local ? "Upcoming \xB7 your time" : "Upcoming \xB7 UTC"}${pages > 1 ? `<i>${pg + 1}/${pages}</i>` : ""}</h2>${warn}<div class="ev-page">${rows || "<div class='sub'>Computing events\u2026</div>"}</div>`;
      // Written only when it changes.
      if (html !== this._evHtml) this.evBody.innerHTML = this._evHtml = html;
    }
    renderFlag() {
      const bits = [];
      const ex = bulgeExaggeration();
      if (ex > 1.05) bits.push(`tidal bulge \xD7${formatExag(ex)}`);
      // Uranus, Neptune and their mapped moons: what is known and what is not.
      const fb = typeof rig !== "undefined" && rig && rig.body;
      if (fb && typeof ICE_NOTES !== "undefined" && ICE_NOTES[fb]) {
        let t = ICE_NOTES[fb];
        const pb = typeof planetBodies !== "undefined" && planetBodies[fb];
        if (pb && pb.cfg.views && pb.cfg.views[pb.view] && pb.cfg.views[pb.view].mode === 10) {
          const W = (typeof WEBB_MAPS !== "undefined" && WEBB_MAPS[fb]) || {};
          t = `${pb.cfg.name} \xB7 Webb infrared${W.obs_time_utc ? ", " + String(W.obs_time_utc).slice(0, 10) : ""}: bands wrapped round the globe; one-off features only where Webb looked (NASA, ESA, CSA, STScI)`;
        }
        bits.push(t);
      }
      const mf = typeof MagField !== "undefined" && fb ? MagField.note(fb) : null;
      if (mf) bits.push(mf);
      // The heliosphere bubble, while it is in view (far out past Neptune).
      const hs = typeof sky !== "undefined" && sky && sky.heliosphere;
      if (hs && hs.mesh && hs.mesh.visible && hs.info && hs.info.debate) bits.push(`Heliosphere \xB7 ${hs.info.debate}`);
      // Each part is translated by itself: joined, they match no catalogue entry.
      this.flag.textContent = bits.map((b) => tx(b)).join("  \xB7  ");
    }
    renderTide() {
      const t = sources.tide;
      if (!t || !t.upcoming || !t.upcoming.length) {
        this.tide.innerHTML = "";
        return;
      }
      const lines = t.upcoming.map((p) => `${p.type === "H" ? "High" : "Low"} ${p.t.slice(11, 16)} UTC ${p.v} m`).join(" \xB7 ");
      this.tide.innerHTML = `<div class="sub">${t.name} \xB7 ${t.km} km \xB7 ${lines}</div>`;
    }
    renderLegend() {
      if (!state.showLegend && !state.learning) {
        this.legend.innerHTML = "";
        return;
      }
      if (!state.showLegend) {
        this.legend.innerHTML = "";
        return;
      }
      const items = [];
      if (state.showClouds) items.push("Clouds \xB7 infrared");
      if (state.showAurora) items.push("Aurora \xB7 OVATION");
      if (state.showLightning) items.push("Lightning \xB7 GLM");
      if (state.showTide) items.push("Tide \xB7 equilibrium");
      if (state.showLights) items.push("City lights");
      this.legend.innerHTML = items.map((t) => `<div>${t}</div>`).join("");
    }
  };
  let formatExag = function formatExag(n) {
    if (n >= 1e3) return Math.round(n).toLocaleString("en-US");
    if (n >= 10) return String(Math.round(n));
    return n.toFixed(1);
  };

  // src/ui/learning.js
  let ORDER = ["imagery", "terminator", "subsolar", "citylights", "clouds", "lightning", "aurora", "tides", "bulge", "shape", "moonlight", "starfield", "events"];
  let Learning = class {
    constructor(canvas2) {
      this.canvas = canvas2;
      this.card = document.getElementById("learn");
      this.strings = null;
      this.topic = "imagery";
      this.idle = 0;
      this.hover = null;
      canvas2.addEventListener("pointermove", () => {
        this.idle = 0;
        this.hover = true;
      });
      canvas2.addEventListener("pointerdown", () => this.advance());
    }
    async start() {
      try {
        this.strings = await (await fetch("data/strings.json")).json();
      } catch (err) {
        this.strings = { topics: {} };
      }
    }
    advance() {
      const i = ORDER.indexOf(this.topic);
      this.topic = ORDER[(i + 1) % ORDER.length];
      this.idle = 0;
    }
    tick(dt) {
      if (!this.card) return;
      if (!state.learning) {
        this.card.innerHTML = "";
        state._learnStars = false;
        return;
      }
      this.idle += dt || 0;
      if (!this.hover && this.idle > 14) {
        this.advance();
      }
      state._learnStars = this.topic === "starfield";
      const topic = this.strings && this.strings.topics && this.strings.topics[this.topic];
      if (!topic) {
        this.card.innerHTML = "";
        return;
      }
      // Translated as a whole, before the live values go in (js/core/i18n.js);
      // the card is then left alone by the page translator.
      const body = fill(tx(topic.body));
      this.card.setAttribute("data-noi18n", "");
      this.card.innerHTML = `<h3>${tx(topic.title)}</h3><p>${body}</p>`;
    }
  };
  let fill = function fill(text) {
    const map = {
      daySource: sources.day.label,
      dayAge: ageText(sources.day.time),
      dayDetail: sources.day.detail,
      dayLicense: sources.day.license,
      snowDetail: sources.snow ? sources.snow.detail : "",
      cloudSource: sources.cloud.label,
      cloudAge: ageText(sources.cloud.time),
      cloudDetail: sources.cloud.detail,
      auroraDetail: sources.aurora.detail,
      auroraAge: ageText(sources.aurora.time),
      // "A solar storm arrived at ...; watch for brighter auroras." (DONKI IPS)
      auroraStorm: typeof SunX !== "undefined" ? SunX.auroraNote() : "",
      lightningDetail: sources.lightning.detail,
      kp: sources.kp ? Number(sources.kp.value).toFixed(2) : "\u2026",
      location: sources.location.label || "",
      bulge: formatExag2(bulgeExaggeration())
    };
    return text.replace(/\{(\w+)\}/g, (_, k) => tx(map[k] ?? ""));
  };
  let formatExag2 = function formatExag2(n) {
    if (n < 1.05) return "1 (true scale)";
    if (n >= 1e3) return Math.round(n).toLocaleString("en-US");
    return n.toFixed(n < 10 ? 1 : 0);
  };

