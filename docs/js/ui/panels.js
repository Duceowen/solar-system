  // The info panels (solar weather, info, coming events) can be dragged by
  // their headings to anywhere on the screen, and stay there: remembered per
  // display, as a share of the free room, so they never end up off screen. A
  // double click on the heading puts one back in its usual place. main.js
  // calls apply() four times a second (panels grow and shrink).
  let PanelDrag = {
    ids: ["solar", "craftinfo", "events", "pioneer"],
    pos: {},
    drag: null,
    key: "rte.panels:" + [screen.availLeft ?? window.screenX, screen.availTop ?? window.screenY, screen.width, screen.height].map((v) => Math.round(Number(v) || 0)).join(","),
    init() {
      try {
        const p = JSON.parse(localStorage.getItem(this.key) || "{}") || {};
        for (const id of this.ids) if (Array.isArray(p[id]) && p[id].every(Number.isFinite)) this.pos[id] = p[id];
      } catch (_) {
      }
      const HEAD = "#solar h3, #craftinfo > h3, #events h2, #clock, #pioneer > h3";
      document.addEventListener("pointerdown", (ev) => {
        const h = ev.button === 0 && ev.target.closest && ev.target.closest(HEAD);
        const el = h && h.closest("#solar, #craftinfo, #events, #pioneer");
        if (!el) return;
        ev.preventDefault();
        ev.stopPropagation();
        const r = el.getBoundingClientRect();
        this.drag = { id: el.id, dx: ev.clientX - r.left, dy: ev.clientY - r.top, x: ev.clientX, y: ev.clientY, on: false };
      }, true);
      window.addEventListener("pointermove", (ev) => {
        const d = this.drag, el = d && document.getElementById(d.id);
        if (!el || !d.on && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 5) return;
        d.on = true;
        const R = el.offsetParent.getBoundingClientRect();
        const share = (v, room) => room > 1 ? clamp2(v / room, 0, 1) : 0;
        this.pos[d.id] = [share(ev.clientX - d.dx - R.left, R.width - el.offsetWidth), share(ev.clientY - d.dy - R.top, R.height - el.offsetHeight)];
        this.apply();
      });
      const end = () => {
        if (this.drag && this.drag.on) this.save();
        this.drag = null;
      };
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
      document.addEventListener("dblclick", (ev) => {
        const h = ev.target.closest && ev.target.closest(HEAD);
        const el = h && h.closest("#solar, #craftinfo, #events, #pioneer");
        if (!el || !this.pos[el.id]) return;
        delete this.pos[el.id];
        this.save();
        this.apply();
      });
    },
    save() {
      try {
        localStorage.setItem(this.key, JSON.stringify(this.pos));
      } catch (_) {
      }
    },
    moved(id) {
      return !!this.pos[id];
    },
    apply() {
      for (const id of this.ids) {
        const el = document.getElementById(id);
        if (!el) continue;
        const p = this.pos[id];
        let css = ["", "", "", ""];
        if (p) {
          const R = el.offsetParent;
          if (!R || !el.offsetHeight) continue;
          css = [Math.round(p[0] * Math.max(0, R.clientWidth - el.offsetWidth)) + "px", Math.round(p[1] * Math.max(0, R.clientHeight - el.offsetHeight)) + "px", "auto", "auto"];
        }
        ["left", "top", "right", "bottom"].forEach((k, i) => {
          if (el.style[k] !== css[i]) el.style[k] = css[i];
        });
      }
    }
  };
