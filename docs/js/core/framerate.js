// Frame-rate governor (performance pass, Dec 2026). One place decides how
// often the render loop draws. Planets don't visibly move from one second to
// the next, so with nobody touching the wallpaper it draws at the idle rate;
// input brings it to full speed at once. Anything that needs motion asks:
//   requestRate(fps, reason, ms)  -- at least `fps` for the next `ms` ms.
// Never faster than the Wallpaper Engine FPS limit (state.fps). Only frames
// are skipped: render scale, pixel ratio, antialiasing and line widths never
// change between moving and idle (that switch caused the old line flicker).
let FrameRate = {
  reqs: new Map(),
  lastInput: -1e9,
  lastPointer: -1e9,
  kick: false,
  FULL_HOLD: 2e3,
  EASE: 1.5e3,
  POINTER_HOLD: 1e3,
  // Counters for tests (window.__earth.frameRate).
  stats: { drawn: 0, since: performance.now() },
  limit() {
    return Math.max(1, Math.min(240, Number(state.fps) || 30));
  },
  idle() {
    return state.performanceMode ? 5 : 10;
  },
  full() {
    return state.performanceMode ? Math.min(30, this.limit()) : this.limit();
  },
  request(fps, reason, ms = 250) {
    const until = performance.now() + ms;
    const r = this.reqs.get(reason);
    if (r) {
      r.fps = fps;
      r.until = Math.max(r.until, until);
    } else this.reqs.set(reason, { fps, until });
  },
  input() {
    this.lastInput = performance.now();
    this.kick = true;
  },
  pointer() {
    if (performance.now() - this.lastPointer > this.POINTER_HOLD) this.kick = true;
    this.lastPointer = performance.now();
  },
  // The rate to draw at now. `moving`: the camera is dragging, zooming,
  // flying, coasting or on a guided tour.
  target(now, moving) {
    const full = this.full(), idle = this.idle();
    let f = idle;
    if (moving) f = full;
    const since = now - this.lastInput;
    if (since < this.FULL_HOLD) f = Math.max(f, full);
    else if (since < this.FULL_HOLD + this.EASE) f = Math.max(f, full + (idle - full) * (since - this.FULL_HOLD) / this.EASE);
    if (now - this.lastPointer < this.POINTER_HOLD) f = Math.max(f, Math.min(30, full));
    for (const [k, r] of this.reqs) {
      if (r.until < now) this.reqs.delete(k);
      else f = Math.max(f, r.fps);
    }
    return Math.min(f, this.limit());
  }
};
let requestRate = function requestRate(fps, reason, ms) {
  FrameRate.request(fps, reason, ms);
};
for (const t of ["pointerdown", "wheel", "keydown", "touchstart", "touchmove"]) window.addEventListener(t, () => FrameRate.input(), { capture: true, passive: true });
window.addEventListener("pointermove", (e) => (e.buttons ? FrameRate.input() : FrameRate.pointer()), { capture: true, passive: true });
// While paused (Wallpaper Engine setPaused, or the page hidden) nothing new
// goes out on the network: a fetch started then waits for the resume. The
// refresh timers (liveInterval) already skip and catch up on resume.
let pausedFetches = [];
{
  const netFetch = window.fetch.bind(window);
  window.fetch = function (...args) {
    if (!isWallpaperPaused()) return netFetch(...args);
    return new Promise((res) => pausedFetches.push(res)).then(() => netFetch(...args));
  };
  const flush = () => {
    if (isWallpaperPaused()) return;
    const w = pausedFetches;
    pausedFetches = [];
    for (const r of w) r();
  };
  wallpaperPause.onResume = flush;
}
