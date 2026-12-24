// One flight between two places, for both tours (guided-tour.js, and the random
// Tour through CameraRig._switch). It goes the way a person would film it:
//   1. zoom straight out from the place it is at, still facing it;
//   2. turn (pan or tilt) to face the next place;
//   3. zoom in on it, facing it all the way.
// The three overlap a little, so it never stops dead between them. If the last
// place, the Sun or another world is in the way, the path lifts over it (or
// dips under it), up or down from the plane the planets move in.
//   - Distances change by a steady factor (the logistic curve below grows away
//     from the one and shrinks toward the other the same way), so the zoom has
//     one smooth speed whether it is 400,000 km or 20 billion.
//   - Roll: carried along, then eased to the end's own "up".
// Two places on the same world: up, round and down again (this.C).
// Everything is measured from the places themselves each frame: the world frame
// turns with the Earth, and they sweep through it.
let tourEase = (x) => {
  const t = clamp2(x, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
// Directions between p and q; mid: the way round when they are opposite.
let tourSlerp = function tourSlerp(p, q, k, mid) {
  if (mid) {
    const a1 = p.angleTo(mid), h = a1 / (a1 + mid.angleTo(q));
    return k < h ? tourSlerp(p, mid, k / h) : tourSlerp(mid, q, (k - h) / (1 - h));
  }
  const a = p.angleTo(q), s = Math.sin(a);
  if (a < 1e-7 || s < 1e-6) return k < 0.5 ? p.clone() : q.clone();
  return p.clone().multiplyScalar(Math.sin((1 - k) * a) / s).addScaledVector(q, Math.sin(k * a) / s).normalize();
};
let tourSide = function tourSide(d, prefer) {
  const v = prefer.clone().addScaledVector(d, -prefer.dot(d));
  if (v.lengthSq() < 1e-4) v.set(Math.abs(d.x) < 0.9 ? 1 : 0, 0, Math.abs(d.x) < 0.9 ? 0 : 1).addScaledVector(d, -(Math.abs(d.x) < 0.9 ? d.x : d.z));
  return v.normalize();
};
let TourFlight = class {
  // ref(): where the place it leaves is now (null: nothing to follow).
  // end(bodyPose): the pose wanted on arrival { pos, look, up? }, or null.
  constructor(rig, ref, end) {
    const c = rig.camera;
    this.rig = rig;
    this.ref = ref;
    this.end = end;
    this.t = 0;
    this.frames = 0;
    this.done = false;
    this.dir = c.getWorldDirection(new Vector3());
    this.up = c.up.clone().addScaledVector(this.dir, -c.up.dot(this.dir)).normalize();
    // The point it faces, on the camera's own line of sight.
    const look = (rig._look || new Vector3()).clone();
    const d = Math.max(1e-4, look.distanceTo(c.position));
    this.rel0 = this.dir.clone().multiplyScalar(-d);
    this.off = c.position.clone().sub(this.rel0).sub(ref() || new Vector3());
  }
  // The worlds a camera could meet: { key, pos, R }.
  worlds() {
    const r = this.rig, out = [{ key: "earth", pos: new Vector3(), R: 6378 }];
    if (r.sun) out.push({ key: "sun", pos: r.sun.pos, R: SUN_R });
    if (r.moon && r.moon.mesh.visible) out.push({ key: "moon", pos: r.moon.pos, R: MOON_R });
    for (const p of Object.values(r.planets || {})) {
      if (!p.placed || !p.pos || !(p.cfg.R > 50) || p.cfg.craft || p.craft || p.cfg.key === "roadster") continue;
      out.push({ key: p.cfg.key, pos: p.pos, R: p.cfg.axes ? Math.max(p.cfg.R, ...p.cfg.axes) : p.cfg.R });
    }
    return out;
  }
  _plan(end) {
    const A = (this.ref() || new Vector3()).clone().add(this.off), B = end.look;
    const N = this.N = (typeof Spacecraft !== "undefined" && Spacecraft._eclN ? Spacecraft._eclN.clone() : new Vector3(0, 1, 0)).normalize();
    const W = this.worlds();
    const on = (p) => W.find((w) => w.pos.distanceTo(p) < 1.35 * w.R);
    const wa = on(A), wb = on(B);
    const rel1 = end.pos.clone().sub(B);
    const d0 = this.rel0.length(), d1 = Math.max(1e-4, rel1.length());
    const u0 = this.rel0.clone().normalize(), u1 = rel1.clone().normalize();
    if (wa && wa === wb) {
      const a = A.clone().add(this.rel0).sub(wa.pos), b = end.pos.clone().sub(wa.pos);
      const ang = a.angleTo(b), peak = Math.log(wa.R * (1.3 + 1.1 * ang));
      this.C = { w: wa.key, mid: ang > 2.9 ? tourSide(a.clone().normalize(), N) : null, hump: Math.max(0.1, peak - (Math.log(a.length()) + Math.log(b.length())) / 2), up0: this.up.clone() };
      this.T = clamp2(3 + 1.7 * ang, 3.5, 9);
      this.T2 = 0;
      return;
    }
    // 1. Out: to where the place left behind is small, less for a near hop.
    const sep = Math.max(1e-3, A.distanceTo(B)), RA = wa ? wa.R : d0 / 5;
    const D1 = this.D1 = Math.max(d0, Math.min(Math.max(d0 * 1.8, RA * 8), sep * 0.4));
    // Rising (or dipping) on the way when that place would be in the way.
    let uQ = u0.clone();
    if (wa) {
      const side = tourSide(u0, N).multiplyScalar(Math.sign(u0.dot(N)) || 1);
      for (let deg = 0; deg <= 75; deg += 15) {
        const r = deg * Math.PI / 180;
        uQ = u0.clone().multiplyScalar(Math.cos(r)).addScaledVector(side, Math.sin(r));
        const Q = A.clone().addScaledVector(uQ, D1), v = B.clone().sub(Q).normalize(), w = wa.pos.clone().sub(Q);
        const al = w.dot(v);
        if (al <= 0 || w.addScaledVector(v, -al).length() > Math.min(2.4 * wa.R, 0.45 * D1)) break;
      }
    }
    this.uQ = uQ;
    const Q = A.clone().addScaledVector(uQ, D1), V = Q.clone().sub(B), L = Math.max(1e-3, V.length());
    V.divideScalar(L);
    // 3. In: the logistic curve from s0 to s1.
    // (A view from much farther off than it is now is a zoom out.)
    this.s0 = Math.min(-0.5, Math.log(D1 / Math.max(L, d1)));
    this.s1 = Math.max(0.5, Math.log(L / d1));
    const S = this.S = this.s1 - this.s0;
    const f = (s) => 1 / (1 + Math.exp(-s));
    const f0 = f(this.s0), f1 = f(this.s1);
    this.along = (s) => (f(s) - f0) / (f1 - f0);
    // How far round the place it swings to reach its view, over the top (or
    // underneath) when that is on the far side.
    // Low over a world (Hubble, a storm on the Earth): down from straight above.
    this.n = wb && B.distanceTo(wb.pos) > 0.5 * wb.R && L > 6 * wb.R && d1 < 2 * wb.R ? { d: B.clone().sub(wb.pos).normalize(), hi: Math.log(3 * wb.R), lo: Math.log(d1 < 0.15 * wb.R ? 0.3 * wb.R : 3 * wb.R) } : null;
    const swing = this.n ? Math.max(V.angleTo(this.n.d), this.n.d.angleTo(u1)) * 1.3 : V.angleTo(u1);
    this.over = this.n ? 0 : 0.8 * smooth01((swing - 1.9) / 0.8) * (Math.sign(V.dot(N) + u1.dot(N)) || 1);
    this.T1 = D1 > 1.02 * d0 ? clamp2(1.4 + 0.6 * Math.log(D1 / d0), 1.8, 4.5) : 0.8;
    this.T1 = Math.max(this.T1, 1.9 * u0.angleTo(uQ) / (30 * Math.PI / 180));
    const toA = uQ.clone().negate(), toB = V.clone().negate(), pan = toA.angleTo(toB);
    this.mid = pan > 2.8 ? tourSide(toA, new Vector3().crossVectors(this.up, toA)) : null;
    this.T2 = clamp2(1.9 * pan / (42 * Math.PI / 180), 1.2, 7.5);
    this.T3 = Math.max(clamp2(3.5 + 0.17 * S, 5, 10), Math.min(15, 1.9 * swing * (1 + 0.4 * Math.abs(this.over)) / (0.7 * 38 * Math.PI / 180)));
    this.t2 = this.T1 * 0.7;
    this.t3 = this.t2 + this.T2 * 0.72;
    this.T = this.t3 + this.T3;
    // Worlds near the way in: up and over, or down and under.
    this.lifts = [];
    for (const o of W) {
      if (o === wa || o === wb) continue;
      let best = null, bd = Infinity;
      for (let i = 2; i <= 97; i++) {
        const p = this._in(i / 100, V, L, B, d1, u1).sub(o.pos), d = p.length();
        if (d < bd) { bd = d; best = { p, e: this._e(i / 100) }; }
      }
      const M = Math.max(1.8 * o.R, Math.min((o.key === "sun" ? 14 : 7) * o.R, 0.3 * o.pos.distanceTo(A), 0.3 * o.pos.distanceTo(B)));
      if (bd >= M) continue;
      const b = best.p.dot(N), side = b < 0 ? -1 : 1;
      this.lifts.push({ key: o.key, e: best.e, h: -b + side * Math.sqrt(Math.max(0, M * M - bd * bd + b * b)) });
    }
  }
  // Quick to start, slow to settle.
  _e(x) {
    return x * x * (6 - 8 * x + 3 * x * x);
  }
  // On the way in at x (0 to 1), from B + V * L to B + u1 * d1.
  _in(x, V, L, B, d1, u1) {
    const e = this._e(x), k = tourEase((x - 0.3) / 0.7), n = this.n;
    if (n) {
      const dist = L + (d1 - L) * this.along(this.s0 + this.S * e), l = Math.log(dist);
      const top = Math.min(Math.log(L), n.hi + 7);
      const q = tourSlerp(V, n.d, tourEase((top - l) / Math.max(0.5, top - n.hi)));
      return tourSlerp(q, u1, tourEase((n.lo - l) / Math.max(0.2, n.lo - Math.log(d1)))).multiplyScalar(dist).add(B);
    }
    const d = tourSlerp(V, u1, k);
    if (this.over) d.addScaledVector(this.N, this.over * Math.sin(Math.PI * k) ** 2).normalize();
    return d.multiplyScalar(L + (d1 - L) * this.along(this.s0 + this.S * e)).add(B);
  }
  // The pose dt seconds on; null: nowhere to go any more.
  step(dt, bodyPose) {
    const end = this.end(bodyPose);
    if (!end) return null;
    // (A slow frame moves it on by no more than a fifteenth of a second.)
    dt = Math.min(dt, 1 / 15);
    const A = (this.ref() || new Vector3()).clone().add(this.off);
    // The first frames only wait: a far moon gets its position in them.
    if (this.frames++ < 4) {
      const pos = A.add(this.rel0);
      return { pos, look: pos.clone().add(this.dir), up: this.up };
    }
    if (!this.T) this._plan(end);
    this.t = Math.min(this.T, this.t + dt);
    const t = this.t, B = end.look, last = t >= this.T;
    const rel1 = end.pos.clone().sub(B), d1 = Math.max(1e-4, rel1.length()), u1 = rel1.clone().divideScalar(d1);
    let pos, dir;
    if (this.C) {
      const c = this.worlds().find((w) => w.key === this.C.w).pos, k = tourEase(t / this.T);
      const a = A.clone().add(this.rel0).sub(c), b = end.pos.clone().sub(c), la = a.length(), lb = b.length();
      pos = tourSlerp(a.divideScalar(la), b.divideScalar(lb), k, this.C.mid)
        .multiplyScalar(Math.exp(Math.log(la) * (1 - k) + Math.log(lb) * k + this.C.hump * Math.sin(Math.PI * k) ** 2)).add(c);
      const p = A.clone().sub(c), q = B.clone().sub(c), lp = p.length(), lq = q.length();
      const look = lp > 1 && lq > 1 && p.angleTo(q) < 3 ? tourSlerp(p.divideScalar(lp), q.divideScalar(lq), k).multiplyScalar(lp + (lq - lp) * k) : p.lerp(q, k);
      dir = look.add(c).sub(pos).normalize();
    } else {
      const d0 = this.rel0.length(), k1 = tourEase(t / this.T1), k2 = tourEase((t - this.t2) / this.T2);
      const Q = tourSlerp(this.rel0.clone().divideScalar(d0), this.uQ, k1).multiplyScalar(d0 * Math.pow(this.D1 / d0, k1)).add(A);
      const x = clamp2((t - this.t3) / this.T3, 0, 1), e = this._e(x);
      const toA = A.clone().sub(Q).normalize();
      const V = Q.clone().sub(B), L = Math.max(1e-3, V.length());
      pos = e > 0 ? this._in(x, V.divideScalar(L), L, B, d1, u1) : Q;
      for (const l of this.lifts) {
        const sg = Math.max(1.3, this.S * 0.09), w = Math.exp(-(((e - l.e) * this.S / sg) ** 2)) * smooth01(e / 0.08) * smooth01((1 - e) / 0.08);
        pos.addScaledVector(this.N, l.h * w);
      }
      // Never into a world, whatever the plan missed (no nearer than the
      // start and the end are, when those are low over it).
      const g = smooth01(Math.min(t, this.T - t)), p0 = A.clone().add(this.rel0);
      if (g > 0) for (const o of this.worlds()) {
        const v = pos.clone().sub(o.pos), l = v.length() / o.R;
        if (l >= 2.16) continue;
        const lim = Math.min(2.16, end.pos.distanceTo(o.pos) / o.R, p0.distanceTo(o.pos) / o.R);
        if (l >= lim) continue;
        const f = Math.max(lim / 2, Math.min(1.02, lim * 0.97));
        pos.addScaledVector(v.normalize(), g * o.R * (f + (lim - f) * (l / lim) ** 2 - l));
      }
      // (The old place's side as it was before setting off: it is passed fast.)
      const toB = B.clone().sub(pos).normalize();
      dir = k2 <= 0 ? toA : k2 >= 1 ? toB : tourSlerp(toA, toB, k2, this.mid);
    }
    const up = this._roll(dir, end.up, tourEase((t - (this.t2 || 0)) / (this.T - (this.t2 || 0)) / 0.9), dt);
    this.done = last;
    if (last) return { pos: end.pos.clone(), look: end.look.clone(), up };
    return { pos, look: pos.clone().addScaledVector(dir, Math.max(1e-3, pos.distanceTo(B))), up };
  }
  // Once there: any roll still to do finishes, as gently.
  hold(dt, end) {
    return this._roll(end.look.clone().sub(end.pos).normalize(), end.up, 1, Math.min(dt, 1 / 15));
  }
  // Roll: the up vector is carried along, then eased (k: 0 to 1) to the end's
  // own, starting and stopping gently and never faster than 40 degrees a second.
  _roll(dir, to, k, dt) {
    this.up.addScaledVector(dir, -this.up.dot(dir)).normalize();
    const want = (to || this.N).clone();
    want.addScaledVector(dir, -want.dot(dir));
    if (want.length() > 0.1) {
      want.normalize();
      let r = Math.atan2(new Vector3().crossVectors(this.up, want).dot(dir), this.up.dot(want));
      if (this.roll !== void 0) r += 2 * Math.PI * Math.round((this.roll - r) / (2 * Math.PI));
      this.roll = r;
    }
    const gap = (this.roll || 0) * k - (this.rolled || 0), max = 40 * Math.PI / 180;
    const v = clamp2(gap * 4, -max, max), dv = 2 * max * dt;
    this.rollV = clamp2(v, (this.rollV || 0) - dv, (this.rollV || 0) + dv);
    this.rolled = (this.rolled || 0) + this.rollV * dt;
    return this.up.clone().applyAxisAngle(dir, this.rolled);
  }
};
