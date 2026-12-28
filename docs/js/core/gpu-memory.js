// Graphics memory (Dec 2026).
// 1. Squeeze: a big map that has settled is re-encoded on the GPU as BC7
//    (colour, 4 bytes a pixel down to 1) or BC5 (two channels, 2 down to 1)
//    and swapped in under three.js. The picture is the same to the eye.
//    three.js still owns the Texture object: a later needsUpdate or dispose()
//    works as before (an updated map is uploaded afresh, then squeezed again).
// 2. Sleep: the moment the wallpaper is paused (a game, a covered screen; all
//    in one go, because Wallpaper Engine may freeze the page right after) the squeezed maps are taken off the graphics card and the drawing
//    buffer is shrunk to a pixel; a still picture stands in for the canvas. The
//    maps wait in ordinary memory (rec.data, which Windows may page out) and go
//    straight back on resume: nothing is loaded or decoded again.
let GpuMem = {
  MIN: 512 * 256, // pixels; smaller maps are left alone
  SETTLE: 4e3, // ms unchanged before a map is squeezed
  recs: new Map(), // Texture -> { data, levels, fmt, version, ... }
  seen: new Map(), // Texture -> { version, at }
  redone: new WeakMap(), // Texture -> times it changed after being squeezed
  asleep: false,
  still: null,
  job: null,
  stats: { squeezed: 0, savedMB: 0, sleeps: 0, wakeMs: 0 },
  // renderer, scene; draw(): draws one frame now; resize(): sets the canvas size.
  init(renderer, scene, draw, resize) {
    this.renderer = renderer;
    this.scene = scene;
    this.draw = draw;
    this.resize = resize;
    const gl = this.gl = renderer.getContext();
    this.bc7 = gl.getExtension("EXT_texture_compression_bptc");
    this.bc5 = gl.getExtension("EXT_texture_compression_rgtc");
    this.on = !!(this.bc7 || this.bc5) && !/[?&]nosqueeze=1\b/.test(location.search);
    gl.canvas.addEventListener("webglcontextlost", () => {
      this.on = false;
      this.job = null;
      this.recs.clear();
    });
    // Paused before there was anything to put to sleep.
    if (isWallpaperPaused()) setTimeout(() => this.paused(isWallpaperPaused()), 0);
  },
  // The last few pauses and wakes, kept to see what happened inside
  // Wallpaper Engine (localStorage "gpumem").
  _log(what) {
    try {
      const l = JSON.parse(localStorage.getItem("gpumem") || "[]").slice(-11);
      l.push([new Date().toISOString(), what, this.recs.size, Math.round(performance.now())]);
      localStorage.setItem("gpumem", JSON.stringify(l));
    } catch (_) {
    }
  },
  // After each drawn frame.
  tick(now) {
    if (this.still) this._dropStill();
    if (!this.on) return;
    for (const [t, r] of this.recs) if (t.version !== r.version) {
      // The app changed the map: back to a plain texture at the next draw.
      this.redone.set(t, (this.redone.get(t) || 0) + 1);
      t.dispose();
    }
    if (this.job) return this._finish();
    if (now < (this._next || 0)) return;
    this._next = now + 500;
    const t = this._pick(now);
    if (t) {
      try {
        this._encode(t);
      } catch (err) {
        this.on = false;
        this.job = null;
        console.warn("map squeezing off:", err);
      } finally {
        this.renderer.resetState();
      }
    }
  },
  _size(t) {
    const s = t.userData.size;
    return s || [t.image && t.image.width | 0, t.image && t.image.height | 0];
  },
  // The biggest settled map in the scene that is not squeezed yet.
  _pick(now, settle = this.SETTLE) {
    const found = new Map(), handles = new Map();
    const add = (t) => {
      if (!t || !t.isTexture || found.has(t)) return;
      const p = this.renderer.properties.get(t);
      if (!p.__webglTexture) return;
      found.set(t, p);
      handles.set(p.__webglTexture, (handles.get(p.__webglTexture) || 0) + 1);
    };
    this.scene.traverse((o) => {
      if (!o.material) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m.uniforms) for (const k in m.uniforms) {
          const v = m.uniforms[k] && m.uniforms[k].value;
          // (A bump map in three channels shows its blocks in slanting light.)
          if (k === "uNormal" && v && v.format === RGBAFormat) continue;
          if (Array.isArray(v)) v.forEach(add);
          else add(v);
        }
        add(m.map);
      }
    });
    let best = null, bestPx = 0;
    for (const [t, p] of found) {
      if (this.recs.has(t) || p.__version !== t.version) continue;
      if (t.type !== UnsignedByteType || t.colorSpace !== NoColorSpace || t.isDataArrayTexture || t.isData3DTexture || t.isCompressedTexture || t.isVideoTexture || t.isRenderTargetTexture) continue;
      if (!(t.format === RGBAFormat ? this.bc7 : t.format === RGFormat && this.bc5)) continue;
      const [w, h] = this._size(t);
      if (w * h < this.MIN || w & 3 || h & 3 || Math.max(w, h) > this.renderer.capabilities.maxTextureSize) continue;
      // Two Textures on one upload, or a map that keeps changing: left alone.
      if (handles.get(p.__webglTexture) > 1 || (this.redone.get(t) || 0) > 2) continue;
      const s = this.seen.get(t);
      if (!s || s.version !== t.version) {
        this.seen.set(t, { version: t.version, at: now });
        continue;
      }
      if (now - s.at < settle) continue;
      if (w * h > bestPx) {
        best = t;
        bestPx = w * h;
      }
    }
    for (const t of this.seen.keys()) if (!found.has(t)) this.seen.delete(t);
    return best;
  },
  _program(two) {
    const k = two ? "_p5" : "_p7";
    if (this[k]) return this[k];
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, "#version 300 es\nvoid main(){gl_Position=vec4(vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.0-1.0,0.0,1.0);}"], [gl.FRAGMENT_SHADER, two ? BC5_FRAG : BC7_FRAG]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("squeeze shader: " + gl.getProgramInfoLog(p));
    return this[k] = { p, src: gl.getUniformLocation(p, "uSrc"), lod: gl.getUniformLocation(p, "uLod"), size: gl.getUniformLocation(p, "uSize") };
  },
  // Every mip level's 4 x 4 blocks are worked out by a shader into an integer
  // target and copied to a buffer; _finish picks them up once the GPU is done.
  _encode(t) {
    const gl = this.gl, two = t.format === RGFormat, prog = this._program(two);
    const [w, h] = this._size(t), handle = this.renderer.properties.get(t).__webglTexture;
    const mips = t.generateMipmaps && t.minFilter !== LinearFilter && t.minFilter !== NearestFilter;
    const n = mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
    const levels = [];
    let bytes = 0;
    for (let i = 0; i < n; i++) {
      const lw = Math.max(1, w >> i), lh = Math.max(1, h >> i), bw = lw + 3 >> 2, bh = lh + 3 >> 2;
      levels.push({ lw, lh, bw, bh, at: bytes, size: bw * bh * 16 });
      bytes += bw * bh * 16;
    }
    while (gl.getError() !== gl.NO_ERROR) ;
    const tmp = gl.createTexture(), fb = gl.createFramebuffer(), pbo = gl.createBuffer(), vao = gl.createVertexArray();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tmp);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, levels[0].bw, levels[0].bh);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tmp, 0);
    gl.bindVertexArray(vao);
    for (const c of [gl.DEPTH_TEST, gl.BLEND, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST, gl.SAMPLE_ALPHA_TO_COVERAGE]) gl.disable(c);
    gl.colorMask(true, true, true, true);
    gl.useProgram(prog.p);
    gl.bindTexture(gl.TEXTURE_2D, handle);
    gl.uniform1i(prog.src, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ);
    levels.forEach((L, i) => {
      gl.viewport(0, 0, L.bw, L.bh);
      gl.uniform1i(prog.lod, i);
      gl.uniform2i(prog.size, L.lw, L.lh);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, L.bw, L.bh, gl.RGBA_INTEGER, gl.UNSIGNED_INT, L.at);
    });
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const par = [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER, gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].map((k) => [k, gl.getTexParameter(gl.TEXTURE_2D, k)]);
    const an = gl.getExtension("EXT_texture_filter_anisotropic");
    if (an) par.push([an.TEXTURE_MAX_ANISOTROPY_EXT, gl.getTexParameter(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT)]);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    gl.deleteFramebuffer(fb);
    gl.deleteTexture(tmp);
    gl.deleteVertexArray(vao);
    const err = gl.getError();
    if (err) {
      gl.deleteBuffer(pbo);
      gl.deleteSync(sync);
      throw new Error("GL error " + err);
    }
    this.job = { t, handle, version: t.version, levels, bytes, pbo, sync, par, w, h, fmt: two ? this.bc5.COMPRESSED_RED_GREEN_RGTC2_EXT : this.bc7.COMPRESSED_RGBA_BPTC_UNORM_EXT, was: (two ? 2 : 4) * w * h * (mips ? 4 / 3 : 1) };
  },
  // now: wait for the GPU here instead of looking again next frame.
  _finish(now) {
    const gl = this.gl, J = this.job;
    if (!now && gl.clientWaitSync(J.sync, 0, 0) === gl.TIMEOUT_EXPIRED) return;
    this.job = null;
    gl.deleteSync(J.sync);
    const p = this.renderer.properties.get(J.t);
    // Changed or dropped meanwhile: nothing to swap.
    if (p.__webglTexture === J.handle && J.t.version === J.version) {
      const data = new Uint8Array(J.bytes);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, J.pbo);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, data);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      const rec = { data, levels: J.levels, fmt: J.fmt, version: J.version, par: J.par, w: J.w, h: J.h, saved: J.was - J.bytes };
      const tex = this._upload(rec);
      if (tex) {
        gl.deleteTexture(J.handle);
        p.__webglTexture = tex;
        this.recs.set(J.t, rec);
        this.stats.squeezed++;
        const gone = () => {
          J.t.removeEventListener("dispose", gone);
          this.recs.delete(J.t);
          this.seen.delete(J.t);
        };
        J.t.addEventListener("dispose", gone);
        let s = 0;
        for (const r of this.recs.values()) s += r.saved;
        this.stats.savedMB = Math.round(s / 1048576);
      } else this.on = false;
      this.renderer.resetState();
    }
    gl.deleteBuffer(J.pbo);
  },
  _upload(rec) {
    const gl = this.gl, tex = gl.createTexture();
    while (gl.getError() !== gl.NO_ERROR) ;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    for (const [k, v] of [[gl.UNPACK_ROW_LENGTH, 0], [gl.UNPACK_SKIP_ROWS, 0], [gl.UNPACK_SKIP_PIXELS, 0], [gl.UNPACK_ALIGNMENT, 4], [gl.UNPACK_FLIP_Y_WEBGL, false], [gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false]]) gl.pixelStorei(k, v);
    gl.texStorage2D(gl.TEXTURE_2D, rec.levels.length, rec.fmt, rec.w, rec.h);
    rec.levels.forEach((L, i) => gl.compressedTexSubImage2D(gl.TEXTURE_2D, i, 0, 0, L.lw, L.lh, rec.fmt, rec.data, L.at, L.size));
    for (const [k, v] of rec.par) gl.texParameterf(gl.TEXTURE_2D, k, v);
    const err = gl.getError();
    if (!err) return tex;
    gl.deleteTexture(tex);
    console.warn("map squeezing off: GL error " + err);
    return null;
  },
  // Paused or resumed (js/data/live-pause.js setWallpaperPaused).
  paused(yes) {
    if (!yes) return this.wake();
    if (!this.renderer || this.asleep || this.gl.isContextLost()) return;
    const t0 = performance.now();
    this._drain();
    this.sleep();
    this.stats.sleepMs = Math.round(performance.now() - t0);
    this._log("sleep " + this.stats.sleepMs + " ms");
  },
  // Before sleeping: squeeze what is not squeezed yet (paused soon after the
  // start, say, or behind a game from the start), or it would stay on the card.
  _drain() {
    if (!this.on) return;
    try {
      this.draw();
      if (this.job) this._finish(true);
      for (let n = 0; n < 60 && this.on; n++) {
        // (The first look only notes a new map; the second takes it.)
        const now = performance.now(), t = this._pick(now, 0) || this._pick(now, 0);
        if (!t) break;
        this._encode(t);
        this._finish(true);
      }
    } catch (err) {
      this.on = false;
      this.job = null;
      console.warn("map squeezing off:", err);
    }
    this.renderer.resetState();
  },
  sleep() {
    if (this.asleep || !isWallpaperPaused() || this.gl.isContextLost()) return;
    const gl = this.gl, view = gl.canvas;
    // The still: this moment, drawn and copied in one go (kept in main memory).
    const c = document.createElement("canvas");
    c.width = view.width;
    c.height = view.height;
    c.id = "still";
    this.draw();
    c.getContext("2d", { alpha: false, willReadFrequently: true }).drawImage(view, 0, 0);
    if (this.still) this.still.remove();
    view.after(c);
    this.still = c;
    this.asleep = true;
    this.stats.sleeps++;
    for (const [t, r] of this.recs) {
      const p = this.renderer.properties.get(t);
      if (t.version !== r.version || !p.__webglTexture) continue;
      gl.deleteTexture(p.__webglTexture);
      p.__webglTexture = null;
      r.out = true;
    }
    this.renderer.setSize(1, 1, false);
    this.renderer.resetState();
    gl.flush();
  },
  wake() {
    if (!this.asleep) return;
    const t0 = performance.now();
    this.asleep = false;
    if (!this.gl.isContextLost()) {
      for (const [t, r] of [...this.recs]) {
        if (!r.out) continue;
        r.out = false;
        const tex = this._upload(r);
        if (tex) this.renderer.properties.get(t).__webglTexture = tex;
        else t.dispose();
      }
      this.renderer.resetState();
    }
    this.resize();
    this.stats.wakeMs = Math.round(performance.now() - t0);
    this._log("wake " + this.stats.wakeMs + " ms");
    // The still goes once the first new frame is drawn (tick).
  },
  _dropStill() {
    this.still.remove();
    this.still.width = this.still.height = 1;
    this.still = null;
  }
};
// BC7 mode 6: one line of 16 colours per block, 7 bits and a shared low bit per end.
let BC7_FRAG = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uSrc; uniform int uLod; uniform ivec2 uSize;
out uvec4 o;
const int W[16] = int[16](0,4,9,13,17,21,26,30,34,38,43,47,51,55,60,64);
vec4 px[16];
// The nearest 7-bit end point with whichever low bit fits better.
void quant(vec4 e, out ivec4 q, out int p) {
  vec4 q0 = clamp(floor(e * 0.5 + 0.5), 0.0, 127.0), q1 = clamp(floor((e - 1.0) * 0.5 + 0.5), 0.0, 127.0);
  vec4 d0 = q0 * 2.0 - e, d1 = q1 * 2.0 + 1.0 - e;
  if (dot(d0, d0) < dot(d1, d1)) { q = ivec4(q0); p = 0; } else { q = ivec4(q1); p = 1; }
}
float fit(vec4 a, vec4 b, out ivec4 qa, out ivec4 qb, out int pa, out int pb, out int ix[16]) {
  quant(a, qa, pa); quant(b, qb, pb);
  vec4 ea = vec4(qa * 2 + pa), eb = vec4(qb * 2 + pb), d = eb - ea;
  float dd = dot(d, d), err = 0.0;
  for (int i = 0; i < 16; i++) {
    float t = dd > 0.0 ? clamp(dot(px[i] - ea, d) / dd, 0.0, 1.0) : 0.0;
    int k = int(t * 15.0 + 0.5);
    ix[i] = k;
    vec4 c = floor((ea * float(64 - W[k]) + eb * float(W[k]) + 32.0) / 64.0) - px[i];
    err += dot(c, c);
  }
  return err;
}
void main() {
  ivec2 b = ivec2(gl_FragCoord.xy) * 4;
  vec4 m = vec4(0.0);
  for (int i = 0; i < 16; i++) {
    px[i] = floor(texelFetch(uSrc, min(b + ivec2(i & 3, i >> 2), uSize - 1), uLod) * 255.0 + 0.5);
    m += px[i];
  }
  m /= 16.0;
  mat4 C = mat4(0.0);
  for (int i = 0; i < 16; i++) { vec4 d = px[i] - m; C += outerProduct(d, d); }
  // The block's main direction, by power iteration from its strongest row.
  vec4 v = C[0];
  if (C[1][1] > v[0]) v = C[1];
  if (C[2][2] > max(C[0][0], C[1][1])) v = C[2];
  if (C[3][3] > max(C[0][0], max(C[1][1], C[2][2]))) v = C[3];
  for (int i = 0; i < 6; i++) { float s = max(max(abs(v.x), abs(v.y)), max(abs(v.z), abs(v.w))); if (s > 0.0) v = C * (v / s); }
  float l = length(v);
  v = l > 0.0 ? v / l : vec4(0.0);
  float lo = 1e9, hi = -1e9;
  for (int i = 0; i < 16; i++) { float t = dot(px[i] - m, v); lo = min(lo, t); hi = max(hi, t); }
  ivec4 qa, qb, ra, rb; int pa, pb, sa, sb; int ix[16]; int jx[16];
  float e = fit(clamp(m + v * lo, 0.0, 255.0), clamp(m + v * hi, 0.0, 255.0), qa, qb, pa, pb, ix);
  // Twice: the best ends for those steps (least squares), kept if better.
  for (int r = 0; r < 2; r++) {
    float aa = 0.0, ab = 0.0, bb = 0.0; vec4 xa = vec4(0.0), xb = vec4(0.0);
    for (int i = 0; i < 16; i++) {
      float t = float(W[ix[i]]) / 64.0, s = 1.0 - t;
      aa += s * s; ab += s * t; bb += t * t; xa += s * px[i]; xb += t * px[i];
    }
    float det = aa * bb - ab * ab;
    if (abs(det) < 1e-4) break;
    float f = fit(clamp((xa * bb - xb * ab) / det, 0.0, 255.0), clamp((xb * aa - xa * ab) / det, 0.0, 255.0), ra, rb, sa, sb, jx);
    if (f >= e) break;
    e = f; qa = ra; qb = rb; pa = sa; pb = sb; ix = jx;
  }
  // The first step's top bit is implied 0: turn the line round if it is not.
  if (ix[0] > 7) {
    ivec4 q = qa; qa = qb; qb = q; int p = pa; pa = pb; pb = p;
    for (int i = 0; i < 16; i++) ix[i] = 15 - ix[i];
  }
  uvec4 A = uvec4(qa), B = uvec4(qb);
  o.x = 64u | A.r << 7 | B.r << 14 | A.g << 21 | B.g << 28;
  o.y = B.g >> 4 | A.b << 3 | B.b << 10 | A.a << 17 | B.a << 24 | uint(pa) << 31;
  o.z = uint(pb) | uint(ix[0]) << 1;
  for (int i = 1; i < 8; i++) o.z |= uint(ix[i]) << (4 * i);
  o.w = 0u;
  for (int i = 0; i < 8; i++) o.w |= uint(ix[8 + i]) << (4 * i);
}`;
// BC5: red and green each as 8 even steps between the block's lowest and highest.
let BC5_FRAG = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uSrc; uniform int uLod; uniform ivec2 uSize;
out uvec4 o;
uvec2 bc4(float v[16]) {
  float lo = 255.0, hi = 0.0;
  for (int i = 0; i < 16; i++) { lo = min(lo, v[i]); hi = max(hi, v[i]); }
  uvec2 r = uvec2(uint(hi) | uint(lo) << 8, 0u);
  if (hi <= lo) return r;
  for (int i = 0; i < 16; i++) {
    int n = int((hi - v[i]) / (hi - lo) * 7.0 + 0.5);
    uint c = n == 0 ? 0u : n == 7 ? 1u : uint(n + 1);
    int at = 16 + 3 * i;
    if (at < 32) { r.x |= c << at; if (at > 29) r.y |= c >> (32 - at); }
    else r.y |= c << (at - 32);
  }
  return r;
}
void main() {
  ivec2 b = ivec2(gl_FragCoord.xy) * 4;
  float R[16]; float G[16];
  for (int i = 0; i < 16; i++) {
    vec2 c = floor(texelFetch(uSrc, min(b + ivec2(i & 3, i >> 2), uSize - 1), uLod).rg * 255.0 + 0.5);
    R[i] = c.r; G[i] = c.g;
  }
  o = uvec4(bc4(R), bc4(G));
}`;
