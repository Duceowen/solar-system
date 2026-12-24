  // src/ui/zoom.js
  // An on-screen zoom slider: Wallpaper Engine does not pass the mouse wheel
  // to web wallpapers, but clicks and drags do arrive. Log scale, closest at top.
  let ZOOM_MIN = 2e3; // closest the user can zoom, km above the surface
  let ZOOM_MAX = 9e5; // far enough to frame the Earth and the Moon together
  // Closest Earth zoom: no closer than about one texel a pixel until the
  // sharp zoom image is in. That image is fetched below 3,200 km, so wait
  // at 3,000 km for it; with zoom images off (Low), the base map decides.
  let earthZoomMin = function earthZoomMin() {
    const st = window.__earth;
    if ((state.quality | 0) > 0) return st && (st.detail === "ready" || st.detail === "cached") ? ZOOM_MIN : 3e3;
    const w = st && st.textures && st.textures[0] && st.textures[0].w || 5400;
    return clamp2(40075 / w * VIEW.h / (2 * Math.tan(20 * Math.PI / 180)), ZOOM_MIN, 2e4);
  };
  let ZoomControl = class {
    constructor(rig2) {
      this.rig = rig2;
      this.el = document.getElementById("zoom");
      this.shown = "";
      if (!this.el) return;
      this.track = this.el.querySelector(".ztrack");
      this.thumb = this.el.querySelector(".zthumb");
      this.fill = this.el.querySelector(".zfill");
      this.label = this.el.querySelector(".zalt");
      this.dragging = false;
      const stop = (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
      };
      this.track.addEventListener("pointerdown", (ev) => {
        if (ev.button !== void 0 && ev.button !== 0) return;
        stop(ev);
        this.dragging = true;
        this.el.classList.add("active");
        try {
          this.track.setPointerCapture(ev.pointerId);
        } catch (_) {
        }
        this._fromY(ev.clientY);
      });
      this.track.addEventListener("pointermove", (ev) => {
        if (this.dragging) this._fromY(ev.clientY);
      });
      const end = () => {
        this.dragging = false;
        this.el.classList.remove("active");
      };
      this.track.addEventListener("pointerup", end);
      this.track.addEventListener("pointercancel", end);
      this.track.addEventListener("lostpointercapture", end);
      // The body picker: names where you are; a click opens the list of
      // every place, the current one marked, and a choice flies there.
      this.focusBtn = this.el.querySelector(".zfocus");
      this.menu = this.el.querySelector(".zmenu");
      if (this.focusBtn && this.menu) {
        this.focusBtn.addEventListener("pointerdown", (ev) => ev.stopPropagation());
        this.focusBtn.addEventListener("click", (ev) => {
          stop(ev);
          this._openMenu(this.menu.hidden);
        });
        this.menu.addEventListener("pointerdown", (ev) => ev.stopPropagation());
        this.menu.addEventListener("click", (ev) => {
          if (ev.target.closest(".bm-search")) return;
          stop(ev);
          if (BodyMenu.click(ev)) return;
          const tg = ev.target.closest("button[data-target]");
          if (tg) {
            this._openMenu(false);
            if (this.onTarget) this.onTarget(tg.dataset.target);
            return;
          }
          const b = ev.target.closest("button[data-focus]");
          if (!b) return;
          this._openMenu(false);
          if (this.onPick) this.onPick(+b.dataset.focus);
        });
        // The list scrolls on its own; the wheel there must not zoom.
        this.menu.addEventListener("wheel", (ev) => ev.stopPropagation(), { passive: true });
        BodyMenu.init(this);
        // A click anywhere else closes it.
        window.addEventListener("pointerdown", () => this._openMenu(false));
      }
      this.viewBtn = this.el.querySelector(".zview");
      if (this.viewBtn) {
        this.viewBtn.addEventListener("pointerdown", (ev) => ev.stopPropagation());
        this.viewBtn.addEventListener("click", (ev) => {
          stop(ev);
          if (this.onSunView) this.onSunView();
        });
      }
      this.fieldBtn = this.el.querySelector(".zfield");
      if (this.fieldBtn) {
        this.fieldBtn.addEventListener("pointerdown", (ev) => ev.stopPropagation());
        this.fieldBtn.addEventListener("click", (ev) => {
          stop(ev);
          if (this.onFields) this.onFields();
        });
      }
      this.northBtn = this.el.querySelector(".znorth");
      if (this.northBtn) {
        this.northBtn.addEventListener("pointerdown", (ev) => ev.stopPropagation());
        this.northBtn.addEventListener("click", (ev) => {
          stop(ev);
          this.rig.release();
          this.rig.resetNorth();
        });
      }
      // + and -: a press zooms one step; holding keeps zooming.
      for (const btn of this.el.querySelectorAll(".zbtn")) {
        let timer = null;
        const step = () => {
          const r = this.rig;
          r.release();
          const from = r.zoom ? r.zoom.alt : r.alt;
          r.zoomTo(from * (btn.dataset.step === "in" ? 0.6 : 1 / 0.6));
        };
        const halt = () => {
          clearTimeout(timer);
          clearInterval(timer);
          timer = null;
          btn.classList.remove("held");
        };
        btn.addEventListener("pointerdown", (ev) => {
          stop(ev);
          if (ev.button !== void 0 && ev.button !== 0) return;
          halt();
          step();
          btn.classList.add("held");
          timer = setTimeout(() => {
            timer = setInterval(step, 140);
          }, 380);
          try {
            btn.setPointerCapture(ev.pointerId);
          } catch (_) {
          }
        });
        btn.addEventListener("click", stop);
        for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) btn.addEventListener(t, halt);
      }
    }
    _openMenu(open) {
      if (!this.menu || this.menu.hidden === !open) return;
      this.menu.hidden = !open;
      if (open) BodyMenu.fit(this.menu);
      this.focusBtn.classList.toggle("open", open);
      this.el.classList.toggle("picking", open);
    }
    _fromY(y) {
      const r = this.track.getBoundingClientRect();
      const t = clamp2((y - r.top) / Math.max(1, r.height), 0, 1);
      this.rig.release();
      const [lo, hi] = this.rig.zoomRange();
      this.rig.zoomTo(Math.exp(Math.log(lo) + t * (Math.log(hi) - Math.log(lo))));
    }
    update(settings) {
      if (!this.el) return;
      const hide = settings.showZoom === false;
      if (hide !== this.el.classList.contains("hidden")) this.el.classList.toggle("hidden", hide);
      const r = this.rig;
      if (hide || r.alt === void 0) return;
      // The body picker: the current place, and the list kept up to date.
      if (this.focusBtn && this.menu) {
        const cur = settings.focus | 0;
        const label = `${FOCUS_LABELS[cur] || "Earth"} ▾`;
        if (this.focusBtn.textContent !== label) this.focusBtn.textContent = label;
        const list = focusChoices(settings, true);
        // Grouped list (saturn-src/96-body-menu.js), rebuilt only when it changes.
        const sig = BodyMenu.signature(list, cur);
        if (sig !== this._menuSig || BodyMenu.dirty) {
          BodyMenu.dirty = false;
          this._menuSig = BodyMenu.signature(list, cur);
          const scroll = this.menu.scrollTop;
          this.menu.replaceChildren(...BodyMenu.build(this.menu, list, cur));
          this.menu.scrollTop = scroll;
          if (BodyMenu._refocus) {
            BodyMenu._refocus = false;
            const s = this.menu.querySelector(".bm-search");
            if (s) {
              s.focus();
              s.setSelectionRange(s.value.length, s.value.length);
            }
          }
        }
        this.focusBtn.style.display = list.length > 1 ? "" : "none";
      }
      // The Sun's view switcher: only on the Sun, labelled with the current view.
      // Also on Mercury and Venus, for their own views.
      if (this.viewBtn) {
        const pl = r.planets && r.planets[r.body];
        const onSun = r.body === "sun" || !!pl;
        if (onSun === this.viewBtn.classList.contains("off")) this.viewBtn.classList.toggle("off", !onSun);
        const label = pl ? pl.cfg.views[pl.view].label : (SUN_VIEWS[settings.sunView | 0] || SUN_VIEWS[0]).label;
        if (onSun && this.viewBtn.textContent !== label) this.viewBtn.textContent = label;
        // "As seen from Earth (SDO)" and the time-lapse under it.
        if (typeof SunX !== "undefined") SunX.note(this.el);
      }
      // The magnetic field switch, where there is a field to show.
      if (this.fieldBtn) {
        const c = this.fieldBtn.classList;
        c.toggle("off", !MAG_BODIES.includes(r.body));
        c.toggle("dim", !settings.showFields);
      }
      // The reset button's arrow points to north on screen.
      if (this.northBtn) {
        const h = Math.round(r.heading());
        if (h !== this._heading) {
          this._heading = h;
          this.northBtn.firstElementChild.style.transform = `rotate(${h}deg)`;
        }
      }
      // While dragging, follow the hand; otherwise show where the camera is.
      const alt = this.dragging && r.zoom ? r.zoom.alt : r.alt;
      const [lo, hi] = r.zoomRange();
      const t = clamp2((Math.log(alt) - Math.log(lo)) / (Math.log(hi) - Math.log(lo)), 0, 1);
      const pct = (t * 100).toFixed(1);
      // In the Roadster the zoom is magnification, as through binoculars.
      const text = r.body === "roadster" ? `${Math.max(1, Math.round(ROADSTER_HOME / alt)).toLocaleString("en-US")}\xD7` : alt < 1 ? Math.round(alt * 1e3) + " m" : Math.round(alt).toLocaleString("en-US") + " km";
      const key = pct + text;
      if (key === this.shown) return;
      this.shown = key;
      this.thumb.style.top = pct + "%";
      this.fill.style.top = pct + "%";
      this.label.textContent = text;
    }
  };

  // src/scene/camera.js
  let MODE_ALT = 15e3;
  let CameraRig = class {
    constructor(camera2, canvas2) {
      this.camera = camera2;
      this.canvas = canvas2;
      this.dragging = false;
      this.last = { x: 0, y: 0 };
      this.pointer = { x: 0, y: 0, inside: false };
      this._ndc = new Vector2();
      this._ray = new Raycaster();
      canvas2.addEventListener("pointerdown", (e) => this._down(e));
      window.addEventListener("pointermove", (e) => this._move(e));
      const release = () => {
        if (this.dragging) {
          this._touch();
          // Coast only if the pointer was still moving when it let go.
          const v = this.vel;
          const fresh = performance.now() - (this._moveAt || 0) < 80;
          if (v && fresh && Math.hypot(v.lon, v.lat) > 2) {
            const cap = 120 * Math.sqrt(this._effAlt() / 8e3);
            const s = Math.min(1, cap / Math.hypot(v.lon, v.lat));
            this.coast = { lon: v.lon * s * 0.5, lat: v.lat * s * 0.5 };
          }
        }
        this.dragging = false;
        this.vel = null;
      };
      window.addEventListener("pointerup", release);
      window.addEventListener("pointercancel", release);
      window.addEventListener("blur", release);
      this._release = release;
      canvas2.addEventListener("wheel", (e) => this._wheel(e), { passive: false });
      // Any press or wheel on the view ends a shot (and the guided tour) where
      // the camera is.
      canvas2.addEventListener("pointerdown", () => this.interrupt(), true);
      canvas2.addEventListener("wheel", () => this.interrupt(), { capture: true, passive: true });
    }
    // Shots: the camera on a target's own view (a pose from get() each frame:
    // { pos, look, up? }, world frame) instead of the focused body's. The
    // focus (state.focus) still picks the body; the camera flies in.
    startShot(get, dur, tour, onEnd) {
      this._flyFrom(dur, tour);
      this.shot = { get, onEnd };
      this.goal = null;
      this.coast = null;
      this.zoom = null;
      this._touch();
    }
    _flyFrom(dur, tour) {
      const c = this.camera;
      this.fly = { t: 0, tour: !!tour, dur, pos: c.position.clone(), look: (this._look || new Vector3()).clone(), up: c.up.clone() };
      this._flyRef();
    }
    // A flight's start moves along with the body it leaves (the world frame
    // turns with the Earth, so far bodies sweep by at great speed).
    _flyRef() {
      const info = this._info();
      if (info) this.fly.ref = { b: info.b, at: info.b.pos.clone() };
    }
    // Fly over the ground to a place on this body (js/ui/pioneer.js): along the
    // surface, up and over on the way, never through the globe.
    flyTo(lat, lon, alt) {
      const a = CameraRig.dirOf(this.lat, this.lon), b = CameraRig.dirOf(lat, lon);
      const ang = a.angleTo(b), info = this._info();
      const [lo, hi] = this.zoomRange();
      const R = info ? info.R : 6378;
      this.goal = this.coast = this.zoom = this.vel = null;
      this.rollHome = false;
      this.trip = { t: 0, dur: 1.6 + 1.6 * ang, body: this.body, a, b, ang, up0: this._upAt(a), up1: CameraRig.northOf(lat, lon), alt0: this.alt, alt1: clamp2(alt, lo, hi), hump: R * 0.9 * Math.sin(ang / 2), lat, lon };
      this.moved = true;
      this._touch();
    }
    _trip(dt) {
      const p = this.trip;
      if (!p) return;
      if (this.dragging || this.zoom || this.goal || this.shot || this.body !== p.body) {
        this.trip = null;
        return;
      }
      p.t += dt / p.dur;
      const e = smooth01(p.t);
      if (p.ang > 1e-4) {
        let ax = new Vector3().crossVectors(p.a, p.b);
        if (ax.lengthSq() < 1e-8) ax = p.up0.clone();
        this._setDir(p.a.clone().applyAxisAngle(ax.normalize(), p.ang * e));
      }
      this.alt = Math.exp(Math.log(p.alt0) * (1 - e) + Math.log(p.alt1) * e) + p.hump * Math.sin(Math.PI * clamp2(p.t, 0, 1));
      const d = CameraRig.dirOf(this.lat, this.lon);
      const u = p.up0.clone().lerp(p.up1, e);
      u.addScaledVector(d, -u.dot(d));
      this.upL = u.lengthSq() > 1e-6 ? u.normalize() : null;
      this._touch();
      if (p.t >= 1) {
        this.lat = p.lat;
        this.lon = p.lon;
        this.alt = p.alt1;
        this.upL = null;
        this.trip = null;
      }
    }
    // Back to the body's own camera, staying where the camera is (only the
    // aim and roll ease over to the body's).
    endShot() {
      const s = this.shot;
      if (!s) return;
      this.shot = null;
      const pos = this.camera.position;
      const info = this._info();
      const [lo, hi] = this.zoomRange();
      if (info) {
        const rel = pos.clone().sub(info.b.pos);
        const dist = rel.length();
        rel.applyMatrix3(info.b.rot.clone().transpose());
        if (rel.lengthSq() > 0) this._setDir(rel);
        // Where it is, even inside the zoom range's floor (only zooming
        // further in is then stopped).
        this.alt = clamp2(dist - info.R, Math.min(lo, Math.max(1, dist - info.R)), hi);
      } else {
        const ll = latLonOf(pos);
        this.lat = ll.lat;
        this.lon = ll.lon;
        const a = pos.length() - 6378;
        this.alt = clamp2(a, Math.min(lo, Math.max(100, a)), hi);
      }
      this.upL = null;
      this.moved = true;
      this._flyFrom(1.4, false);
      this._touch();
      if (s.onEnd) s.onEnd();
    }
    // The person took over: stop the tour (if any) and any shot.
    interrupt() {
      if (this.onInterrupt) this.onInterrupt();
      if (this.shot) this.endShot();
    }
    // The same for the buttons round the view (zoom, north): without it they
    // did nothing while a shot was aiming the camera, which looked stuck.
    release() {
      if (this.shot || this.guided) this.interrupt();
    }
    _touch() {
      this._lastInput = performance.now();
    }
    _ndcOf(ev) {
      const r = this.canvas.getBoundingClientRect();
      this.pointer.x = ev.clientX;
      this.pointer.y = ev.clientY;
      this.pointer.inside = true;
      this._ndc.x = (ev.clientX - r.left) / r.width * 2 - 1;
      this._ndc.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
      return this._ndc;
    }
    pick(ev) {
      this._ndcOf(ev);
      this._ray.setFromCamera(this._ndc, this.camera);
      const o = this._ray.ray.origin;
      const d = this._ray.ray.direction;
      const info = this._info();
      const moon = info && info.b;
      const c = moon ? moon.pos : new Vector3();
      const R = moon ? info.R : 6378.137;
      // From far away the body is small, so the grab zone is at least a few
      // degrees across; clicks well out in space still pass through.
      const dist = o.distanceTo(c);
      const grab = Math.max(R, dist * Math.tan(4 * Math.PI / 180));
      const toC = c.clone().sub(o);
      const along = toC.dot(d);
      if (along <= 0 || toC.lengthSq() - along * along > grab * grab) return null;
      if (moon) {
        const hit = o.clone().addScaledVector(d, along - Math.sqrt(Math.max(0, R * R - (toC.lengthSq() - along * along))));
        return moon.latLonOfDir(hit.sub(c));
      }
      const hit = rayEllipsoid(o, d);
      return hit ? latLonOf(hit) : { lat: this.lat, lon: this.lon };
    }
    // Altitude scaled to Earth size, so drags feel the same on either body.
    _effAlt() {
      const a = Math.max(200, this.alt);
      const info = this._info();
      // Spacecraft proxies (cfg.dragR): turn as if 3 radii out, whatever the zoom.
      if (info && info.b.cfg && info.b.cfg.dragR) return 3 * 6378;
      return info ? a * 6378 / info.R : a;
    }
    // The body the camera is on, other than the Earth: { b, R }.
    _info(name = this.body) {
      if (name === "moon" && this.moon) return { b: this.moon, R: MOON_R };
      if (name === "sun" && this.sun) return { b: this.sun, R: SUN_R };
      const p = this.planets && this.planets[name];
      if (p) return { b: p, R: p.cfg.R };
      return null;
    }
    zoomRange() {
      if (this.body === "sun") return [2e5, 1.6e7];
      const p = this.planets && this.planets[this.body];
      if (p) {
        // Safe radius: the closest zoom counts from the longest axis of a
        // lumpy moon (not its mean radius), and stays clear of the near plane.
        const c = p.cfg, z = c.zoom;
        // Spacecraft pull the near plane in themselves (CraftLook).
        if (c.model || c.craft) return z;
        const big = c.axes ? Math.max(c.R, ...c.axes) : c.R;
        const lo = Math.max(z[0], c.axes ? big - c.R + 0.08 * big : 0, 3 * CRAFT_NEAR0);
        return lo === z[0] ? z : [lo, z[1]];
      }
      if (this.body === "moon") return [300, 9e5];
      return [earthZoomMin(), ZOOM_MAX];
    }
    // Directions in the body's own frame (+x lon 0, +y north, -z lon 90 E).
    static dirOf(lat, lon) {
      const a = lat * Math.PI / 180;
      const o = lon * Math.PI / 180;
      return new Vector3(Math.cos(a) * Math.cos(o), Math.sin(a), -Math.cos(a) * Math.sin(o));
    }
    static northOf(lat, lon) {
      const a = lat * Math.PI / 180;
      const o = lon * Math.PI / 180;
      return new Vector3(-Math.sin(a) * Math.cos(o), Math.cos(a), Math.sin(a) * Math.sin(o));
    }
    _setDir(d) {
      d.normalize();
      this.lat = Math.asin(clamp2(d.y, -1, 1)) * 180 / Math.PI;
      // Exactly over a pole the longitude is arbitrary: keep the old one.
      if (Math.hypot(d.x, d.z) > 1e-9) this.lon = Math.atan2(-d.z, d.x) * 180 / Math.PI;
    }
    // Screen-up for the view, as a direction in the body's frame. It turns
    // with the drags (so the view can roll over a pole without flipping) and
    // only goes back to north-up on reset or when the view returns home.
    _upAt(d) {
      let u = this.upL ? this.upL.clone() : CameraRig.northOf(this.lat, this.lon);
      u.addScaledVector(d, -u.dot(d));
      if (u.lengthSq() < 1e-8) {
        u = CameraRig.northOf(this.lat, this.lon);
        u.addScaledVector(d, -u.dot(d));
        if (u.lengthSq() < 1e-8) u.set(1, 0, 0).addScaledVector(d, -d.x);
      }
      this.upL = u.normalize();
      return this.upL;
    }
    // Turn the view: ax degrees about screen-up (sideways), ay about
    // screen-right (up and down). Works the same everywhere, poles included.
    _rotate(ax, ay) {
      const d = CameraRig.dirOf(this.lat, this.lon);
      const u = this._upAt(d);
      const right = new Vector3().crossVectors(u, d).normalize();
      const q = new Quaternion().setFromAxisAngle(u, ax * Math.PI / 180);
      const q2 = new Quaternion().setFromAxisAngle(right, -ay * Math.PI / 180);
      q.premultiply(q2);
      d.applyQuaternion(q);
      u.applyQuaternion(q);
      this._setDir(d);
      this.upL = u;
      this._clampSun();
    }
    // On the Sun, keep to the side facing Earth: that is all the data shows.
    // (No longer limited: the whole way round is allowed; the far side, which
    // no spacecraft sees today, is drawn as a plain photosphere.)
    _clampSun() {
      return;
      if (this.body !== "sun" || !this.sun) return;
      const se = this.sun.subEarth();
      const c = CameraRig.dirOf(se.lat, se.lon);
      const d = CameraRig.dirOf(this.lat, this.lon);
      // 55 degrees: beyond that most of what is in view was never observed.
      const lim = Math.cos(55 * Math.PI / 180);
      if (d.dot(c) >= lim) return;
      const side = d.clone().addScaledVector(c, -d.dot(c)).normalize();
      d.copy(c).multiplyScalar(lim).addScaledVector(side, Math.sqrt(1 - lim * lim));
      this._setDir(d);
    }
    // Where north is on screen, in degrees clockwise from straight up.
    heading() {
      if (this.lat === void 0) return 0;
      const d = CameraRig.dirOf(this.lat, this.lon);
      const u = this._upAt(d);
      const n = CameraRig.northOf(this.lat, this.lon);
      const right = new Vector3().crossVectors(u, d);
      return Math.atan2(n.dot(right), n.dot(u)) * 180 / Math.PI;
    }
    // Turn back to north-up, smoothly.
    resetNorth() {
      this.rollHome = true;
      this._touch();
    }
    _down(ev) {
      if (ev.button !== void 0 && ev.button !== 0) return;
      // Only grab when the press lands on the globe, so clicks on desktop
      // icons over space or the HUD do not spin the Earth.
      if (!this.pick(ev)) return;
      this.dragging = true;
      this._btn = ev.buttons & 1;
      this.coast = null; // a new press catches the globe
      this.vel = null;
      this.last.x = ev.clientX;
      this.last.y = ev.clientY;
      this._touch();
      try {
        this.canvas.setPointerCapture(ev.pointerId);
      } catch (_) {
      }
    }
    _move(ev) {
      this._ndcOf(ev);
      // The button came up where the page could not see it: let go. Only in the
      // app and on the website: Wallpaper Engine says the button is down at the
      // press but not on the moves, so there this would end every drag.
      if (typeof AppShell !== "undefined" && this.dragging && this._btn && !(ev.buttons & 1)) this._release();
      if (!this.dragging) return;
      const dx = ev.clientX - this.last.x;
      const dy = ev.clientY - this.last.y;
      this.last.x = ev.clientX;
      this.last.y = ev.clientY;
      if (dx === 0 && dy === 0) return;
      const sens = 0.018 * Math.sqrt(this._effAlt() / 8e3);
      // Move a target; update() glides the view to it every frame, so uneven
      // mouse events still give smooth motion.
      // Pending turn (degrees about screen-up and screen-right), eased in by
      // _glide(); no latitude limit, so dragging carries on over the poles.
      const g = this.goal || { lat: 0, lon: 0 };
      g.lon -= dx * sens;
      g.lat += dy * sens;
      this.goal = g;
      // Recent speed in degrees per second, for a gentle coast on release.
      const now = performance.now();
      const span = Math.max(8, now - (this._moveAt || now - 16)) / 1e3;
      this._moveAt = now;
      const vl = -dx * sens / span, va = dy * sens / span;
      this.vel = this.vel ? { lon: this.vel.lon * 0.6 + vl * 0.4, lat: this.vel.lat * 0.6 + va * 0.4 } : { lon: vl, lat: va };
      this.moved = true;
      this._touch();
    }
    // True while the view is following the user, so the frame cap is lifted.
    busy() {
      // Also while easing back home: any motion renders at the display's
      // rate, never in steps at the idle FPS cap.
      return this.dragging || !!this.zoom || !!this.goal || !!this.coast || !!this.fly || !!this.trip || !!this.rollHome || !!this._returning || !!(this.shot && this.shot.moving);
    }
    _glide(dt) {
      const k = 1 - Math.exp(-dt * 22);
      if (this.coast && !this.dragging) {
        // Coast adds to the pending turn, so it blends with the glide.
        const c = this.coast;
        const decay = Math.exp(-dt * 4.5);
        const g0 = this.goal || (this.goal = { lat: 0, lon: 0 });
        g0.lon += c.lon * dt;
        g0.lat += c.lat * dt;
        c.lon *= decay;
        c.lat *= decay;
        this._touch();
        if (Math.hypot(c.lon, c.lat) < 0.05) this.coast = null;
      }
      const g = this.goal;
      if (!g) return;
      const ax = g.lon * k;
      const ay = g.lat * k;
      g.lon -= ax;
      g.lat -= ay;
      this._rotate(ax, ay);
      if (!this.dragging && Math.abs(g.lon) < 1e-3 && Math.abs(g.lat) < 1e-3) this.goal = null;
    }
    _wheel(ev) {
      // Only over the globe, like dragging: scrolling over space or desktop
      // icons leaves the view alone.
      const hit = this.pick(ev);
      if (!hit || this.alt === void 0) return;
      ev.preventDefault();
      // One notch is ~100 px of deltaY in pixel mode; lines and pages scaled to match.
      let dy = ev.deltaY * (ev.deltaMode === 1 ? 33 : ev.deltaMode === 2 ? 400 : 1);
      // A trackpad pinch arrives as ctrl + small pixel steps (scaled for
      // exp(-dy / 100) a step): match the wheel's rate.
      if (ev.ctrlKey && ev.deltaMode === 0) dy *= 3.6;
      dy = clamp2(dy, -300, 300);
      // About 25% per notch, eased in over a few frames by update().
      const from = this.zoom ? this.zoom.alt : this.alt;
      const [zMin, zMax] = this.zoomRange();
      // A limit that just rose (Earth's, while its zoom image loads) only
      // stops further zooming in; it never pushes the camera back out.
      const alt = clamp2(from * Math.exp(dy * 28e-4), Math.min(zMin, from), zMax);
      this.zoom = { alt, lat: hit.lat, lon: hit.lon, inward: alt < this.alt };
      this.moved = true;
      this._touch();
    }
    // Zoom toward the centre of the view (the on-screen zoom control).
    zoomTo(alt) {
      if (this.alt === void 0) return;
      const [zMin, zMax] = this.zoomRange();
      this.zoom = { alt: clamp2(alt, Math.min(zMin, this.alt), zMax), lat: this.lat, lon: this.lon };
      this.moved = true;
      this._touch();
    }
    _ease(dt) {
      const z = this.zoom;
      if (!z) return;
      const before = this.alt;
      const k = 1 - Math.exp(-dt * 12);
      this.alt = before + (z.alt - before) * k;
      if (this.alt < before) {
        // Drift toward the point under the cursor while closing in, so it
        // stays roughly where the cursor is.
        const pull = clamp2((before - this.alt) / before, 0, 0.5);
        const d = CameraRig.dirOf(this.lat, this.lon);
        d.lerp(CameraRig.dirOf(z.lat, z.lon), pull);
        if (d.lengthSq() > 1e-8) this._setDir(d);
        this._clampSun();
      }
      this._touch();
      if (Math.abs(z.alt - this.alt) < z.alt * 2e-3) {
        this.alt = z.alt;
        this.zoom = null;
      }
    }
    // Hand the camera from one body to the other. Each keeps its own view, and
    // the camera flies between them over a couple of seconds.
    _switch(want, sky2, settings) {
      this.views[this.body] = { lat: this.lat, lon: this.lon, alt: this.alt, moved: this.moved, upL: this.upL && this.upL.clone() };
      const near = (n) => n === "earth" || n === "moon";
      const long = !near(want) || !near(this.body);
      this.fly = { t: 0, tour: !!this.tourHold, dur: (long ? 3.6 : 2.6) * (this.tourHold ? 2.8 : 1), pos: this.camera.position.clone(), look: (this._look || new Vector3()).clone(), up: this.camera.up.clone() };
      this._flyRef();
      // The random tour flies like the guided one (tour-flight.js).
      if (this.tourHold && !this.guided && typeof TourFlight !== "undefined") {
        const from = this._info(), b = from && from.b;
        this.tourFrom = this.body;
        this.fly.path = new TourFlight(this, () => b ? b.pos : null, (p) => p);
      } else if (!this.guided) this.tourFrom = null;
      this.body = want;
      const keep = this.views[want];
      this.upL = keep && keep.upL ? keep.upL.clone() : null;
      this.goal = null;
      this.coast = null;
      this.zoom = null;
      this.vel = null;
      const saved = this.views[want];
      // A first visit starts at the body's home view, even in free-camera
      // mode (where the target is otherwise "stay where you are").
      const t = this._target(sky2, settings, true);
      this.lat = saved ? saved.lat : t.lat;
      this.lon = saved ? saved.lon : t.lon;
      this.alt = saved ? saved.alt : t.alt;
      this.moved = saved ? saved.moved : false;
      if (performance.now() < (this._bootUntil || 0)) this.fly = null;
      this._touch();
    }
    // This display's views, to save: the one in use and each body's last.
    snapshot() {
      if (this.lat === void 0) return null;
      const pack = (v) => v && { lat: v.lat, lon: v.lon, alt: v.alt, moved: !!v.moved, upL: v.upL ? v.upL.toArray() : null };
      const views = {};
      for (const [k, v] of Object.entries(this.views || {})) views[k] = pack(v);
      views[this.body] = pack({ lat: this.lat, lon: this.lon, alt: this.zoom ? this.zoom.alt : this.alt, moved: this.moved, upL: this.upL });
      return { body: this.body, views };
    }
    update(dt, sky2, settings) {
      if (this.lat === void 0) {
        this.lat = settings.viewLat;
        this.lon = settings.viewLon;
        this.alt = settings.altitudeKm;
        this.body = "earth";
        this.views = {};
        this._touch();
        this.moved = false;
        // The views saved for this display at the last run.
        const s = this._restore;
        this._restore = null;
        if (s && s.views) {
          for (const [k, v] of Object.entries(s.views)) {
            if (!v || ![v.lat, v.lon, v.alt].every(Number.isFinite)) continue;
            const up = Array.isArray(v.upL) && v.upL.length === 3 && v.upL.every(Number.isFinite) ? new Vector3().fromArray(v.upL) : null;
            this.views[k] = { lat: v.lat, lon: v.lon, alt: v.alt, moved: !!v.moved, upL: up };
          }
          const e = this.views.earth;
          if (e && e.moved) {
            this.lat = e.lat;
            this.lon = e.lon;
            this.alt = e.alt;
            this.upL = e.upL;
            this.moved = true;
          }
        }
        // Start where it was left: no flight there on start-up.
        this._bootUntil = performance.now() + 4e3;
      }
      const pf = FOCUS_PLANETS[settings.focus];
      const want = settings.focus === 2 && this.sun && settings.showSun !== false ? "sun" : settings.focus === 1 && this.moon && this.moon.mesh.visible ? "moon" : pf && this.planets && this.planets[pf] && settings.showPlanets3d !== false ? pf : "earth";
      // A shot belongs to the place it was started for: once another is picked
      // (from the settings, say), it must not keep aiming at the old one.
      if (this.shot && !this.shot.owns && !this.shot.tour && !this.guided) {
        if (this.shot.focus === void 0) this.shot.focus = settings.focus;
        else if (this.shot.focus !== settings.focus) this.endShot();
      }
      if (want !== this.body) this._switch(want, sky2, settings);
      // A view that is not a number (its body had no position yet) would stay
      // broken for good: start again from the body's home view.
      if (![this.lat, this.lon, this.alt].every(Number.isFinite) || this.upL && !Number.isFinite(this.upL.x + this.upL.y + this.upL.z)) {
        const h = this._target(sky2, settings, true);
        this.lat = Number.isFinite(h.lat) ? h.lat : 0;
        this.lon = Number.isFinite(h.lon) ? h.lon : 0;
        this.alt = Number.isFinite(h.alt) ? h.alt : MODE_ALT;
        this.moved = false;
        this.upL = this.goal = this.coast = this.zoom = null;
      }
      const target = this._target(sky2, settings);
      this._glide(dt);
      this._ease(dt);
      this._trip(dt);
      // Wall-clock idle time, independent of frame rate or FPS throttling.
      if (this.dragging) this._touch();
      this.idle = (performance.now() - this._lastInput) / 1e3;
      const north = () => CameraRig.northOf(this.lat, this.lon);
      const hold = this.dragging || settings.viewMode === 4 || !settings.autoReturn || this.tourHold || !!this.shot || performance.now() < (this.holdUntil || 0);
      const returning = !hold && this.moved && this.idle > settings.returnSec;
      // Counted as motion for the first 6 s of the glide home only, so a home
      // that keeps moving can never hold the frame rate up for good.
      this._retFrom = returning ? this._retFrom || performance.now() : 0;
      this._returning = returning && performance.now() - this._retFrom < 6e3;
      if (returning) {
        const k = 1 - Math.exp(-dt * 3);
        const d = CameraRig.dirOf(this.lat, this.lon);
        const dt0 = CameraRig.dirOf(target.lat, target.lon);
        d.lerp(dt0, k);
        if (d.lengthSq() > 1e-8) this._setDir(d);
        this.alt += (target.alt - this.alt) * k;
        // Home is north-up.
        this.upL = this._upAt(d.normalize()).lerp(north(), k).normalize();
        const near = CameraRig.dirOf(this.lat, this.lon).angleTo(dt0) < 1e-3;
        if (near && Math.abs(target.alt - this.alt) < target.alt * 2e-3) this.moved = false;
      } else if (!this.moved && !this.dragging && settings.viewMode !== 4) {
        this.lat = target.lat;
        this.lon = target.lon;
        this.alt = target.alt;
        this.upL = null;
      }
      if (this.rollHome) {
        // The reset button: roll back to north-up.
        const d = CameraRig.dirOf(this.lat, this.lon);
        const u = this._upAt(d);
        const n = north().addScaledVector(d, -north().dot(d)).normalize();
        const k = 1 - Math.exp(-dt * 7);
        if (u.angleTo(n) < 2e-3 || u.dot(n) < -0.999) {
          // Exactly upside-down has no "shorter way": nudge, then continue.
          if (u.dot(n) < -0.999) u.applyAxisAngle(d, 0.05);
          else {
            this.upL = n;
            this.rollHome = false;
          }
        } else {
          this.upL = u.lerp(n, k).normalize();
        }
        this._touch();
      }
      const pos = new Vector3();
      const look = new Vector3();
      const up = new Vector3();
      const info = this._info();
      const dL = CameraRig.dirOf(this.lat, this.lon);
      const upL = this._upAt(dL);
      if (info) {
        const m = info.b;
        const d = m.worldDir(this.lat, this.lon);
        look.copy(m.pos).addScaledVector(d, info.R);
        pos.copy(m.pos).addScaledVector(d, info.R + this.alt);
        up.copy(upL).applyMatrix3(m.rot);
      } else {
        look.copy(geoPoint(this.lat, this.lon));
        pos.copy(look).addScaledVector(geoNormal(this.lat, this.lon), this.alt);
        // The Earth's frame is the world frame.
        up.copy(upL);
      }
      // Zoomed far out, aim between the two bodies so both stay in frame.
      if ((this.body === "earth" || this.body === "moon") && this.moon && this.moon.mesh.visible) {
        const far = smooth01((this.alt - 6e4) / 5e5);
        if (far > 0) {
          const mid = this.moon.pos.clone().multiplyScalar(0.5);
          look.lerp(mid, far);
          // Roll so the Earth-Moon line runs along the screen's long side.
          const view = look.clone().sub(pos).normalize();
          const side = this.moon.pos.clone().addScaledVector(view, -this.moon.pos.dot(view));
          if (side.lengthSq() > 1) {
            side.normalize();
            let want = this.camera.aspect >= 1 ? new Vector3().crossVectors(view, side) : side;
            if (want.dot(up) < 0) want = want.negate();
            up.lerp(want, far).normalize();
          }
        }
      }
      if (this.shot) {
        // A tour leg owns the camera: no body-switch flight underneath it.
        if (this.shot.owns) this.fly = null;
        const p = this.shot.get(dt, { pos: pos.clone(), look: look.clone(), up: up.clone() });
        if (p) {
          pos.copy(p.pos);
          look.copy(p.look);
          if (p.up) up.copy(p.up);
          else {
            // Keep the roll the camera already has (no spin), only square it.
            const v = look.clone().sub(pos).normalize();
            up.copy(this.camera.up).addScaledVector(v, -this.camera.up.dot(v));
            if (up.lengthSq() < 1e-8) up.set(0, 1, 0);
            up.normalize();
          }
        } else this.endShot();
      }
      if (this.fly) {
        const f = this.fly;
        f.t += dt / f.dur;
        const e = smooth01(f.t);
        if (f.ref) {
          const m = f.ref.b.pos.clone().sub(f.ref.at);
          f.pos.add(m);
          f.look.add(m);
          f.ref.at.add(m);
        }
        if (f.path) {
          const p = f.path.step(dt, { pos: pos.clone(), look: look.clone(), up: up.clone() });
          f.t = p && !f.path.done ? Math.min(f.t, 0.99) : 1;
          if (p) {
            pos.copy(p.pos);
            look.copy(p.look);
            up.copy(p.up);
          }
          if (f.t >= 1) this.tourFrom = null;
        } else if (f.tour) {
          // On the tour: first turn to face the place, then glide to it,
          // easing in slowly at the end as it fills the view.
          const tl = smooth01(f.t / 0.35);
          const u = clamp2((f.t - 0.15) / 0.85, 0, 1);
          const tp = u * u * u * (u * (u * 6 - 15) + 10);
          pos.lerpVectors(f.pos, pos, tp);
          look.lerpVectors(f.look, look, tl);
          up.lerpVectors(f.up, up, tl).normalize();
        } else {
          pos.lerpVectors(f.pos, pos, e);
          look.lerpVectors(f.look, look, e);
          up.lerpVectors(f.up, up, e).normalize();
        }
        this._touch();
        if (f.t >= 1) this.fly = null;
      }
      // Never hand the camera a broken pose: keep the last good one, and drop
      // whatever made it.
      if (!Number.isFinite(pos.x + pos.y + pos.z + look.x + look.y + look.z + up.x + up.y + up.z)) {
        this.shot = this.shot && this.shot.owns ? this.shot : null;
        this.fly = null;
        return;
      }
      this.camera.position.copy(pos);
      this.camera.up.copy(up);
      this.camera.lookAt(look);
      this._look = look;
      this.focus = look;
      if (this.body !== "earth") {
        // Earth systems (detail tiles, tides) key off these: give them the
        // camera's real place relative to the Earth.
        const ll = latLonOf(pos);
        settings.viewLat = ll.lat;
        settings.viewLon = ll.lon;
        settings.altitudeKm = pos.length() - 6378;
      } else {
        settings.viewLat = this.lat;
        settings.viewLon = this.lon;
        settings.altitudeKm = this.alt;
      }
      settings.viewHeading = this.heading();
    }
    _target(sky2, settings, home) {
      const free = settings.viewMode === 4 && !home;
      if (this.body === "sun") {
        if (free) return { lat: this.lat, lon: this.lon, alt: this.alt };
        const se = this.sun.subEarth();
        // Far enough out to see the whole disc and the glow around it.
        return { lat: se.lat, lon: se.lon, alt: 4.6e6 };
      }
      if (this.body === "moon") {
        if (free) return { lat: this.lat, lon: this.lon, alt: this.alt };
        const se = this.moon.subEarth();
        return { lat: se.lat, lon: se.lon, alt: 6e3 };
      }
      const pl = this.planets && this.planets[this.body];
      if (pl) {
        if (free) return { lat: this.lat, lon: this.lon, alt: this.alt };
        const h = pl.homeDir();
        return { lat: h.lat, lon: h.lon, alt: pl.cfg.home };
      }
      const base = settings.preferredAlt || MODE_ALT / Math.max(0.35, settings.globeScale);
      if (settings.viewMode === 2) {
        return { lat: sky2.subsolar.lat, lon: sky2.subsolar.lon, alt: base };
      }
      if (settings.viewMode === 3) {
        return { lat: settings.customLat, lon: settings.customLon, alt: base };
      }
      if (settings.viewMode === 1) {
        const lon = terminatorLon(settings.lat, sky2.subsolar, settings.terminatorSide === 0);
        return { lat: clamp2(settings.lat, -80, 80), lon, alt: base };
      }
      if (settings.viewMode === 4) {
        return { lat: this.lat, lon: this.lon, alt: this.alt };
      }
      return { lat: settings.lat, lon: settings.lon, alt: base };
    }
  };
  let smooth01 = function smooth01(x) {
    const t = clamp2(x, 0, 1);
    return t * t * (3 - 2 * t);
  };
  let terminatorLon = function terminatorLon(latDeg, sub, sunrise) {
    const lat = latDeg * Math.PI / 180;
    const dec = sub.lat * Math.PI / 180;
    const c = -Math.tan(lat) * Math.tan(dec);
    if (c <= -1 || c >= 1) return sub.lon;
    const H = Math.acos(c) * 180 / Math.PI;
    return wrap180(sunrise ? sub.lon - H : sub.lon + H);
  };

  // The random tour (Tour, js/bodies/planets.js) picks its stops here: only
  // places with real pictures to show right now (TourCheck, tour-targets.js),
  // the next one chosen and its map loaded while still at this one.
  Tour.prototype._draw = function() {
    const choices = focusChoices(this.state).filter((f) => f !== this.state.focus);
    this.bag = this.bag.filter((f) => choices.includes(f));
    if (!this.bag.length) {
      this.bag = choices;
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
    }
    return this.bag.length ? this.bag.pop() : null;
  };
  Tour.prototype._next = function() {
    // Checked again just before leaving; if its picture has gone since, the
    // first place left in the bag that is ready (null: stay here a while more).
    const good = (f) => {
      if (f == null || f === this.state.focus) return false;
      const r = TourCheck.focus(f, this.state, true);
      return r.s === "ok" && r.real;
    };
    let f = this._plan;
    this._plan = null;
    this._planAt = 0;
    if (good(f)) return f;
    for (f of focusChoices(this.state).filter((x) => this.bag.includes(x) || x === 0 || x === 2)) {
      if (!good(f)) continue;
      this.bag = this.bag.filter((x) => x !== f);
      return f;
    }
    return null;
  };
  {
    const update = Tour.prototype.update;
    Tour.prototype.update = function(dt) {
      TourCheck.plan(this);
      update.call(this, dt);
      // Its slow camera moves in steady small steps, not at the idle rate.
      if (this.state.tour && this.shot) requestRate(Math.min(30, FrameRate.limit()), "tour", 500);
    };
  }
