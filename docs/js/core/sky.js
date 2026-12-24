  // src/scene/sky.js
  // Stars. Brightness follows magnitude: the peak is the star's real flux put
  // through the screen's 2.2 gamma, up to full white at magnitude 2. Brighter
  // stars cannot go past white, so they get a wider core and a soft glow.
  // The core is a Gaussian never narrower than 2 drawn pixels (1.8 screen
  // pixels), and faint stars dim instead of shrinking: a star then gives the
  // same total light wherever it falls on the pixel grid, so it cannot flicker
  // as the sky turns.
  let STAR_VERT = (
    /* glsl */
    `
attribute float aMag;
attribute vec3 aColor;
uniform float uPx;
varying vec3 vColor;
varying float vPeak;
varying float vSize;
varying float vCore;
varying float vGlow;
void main() {
  vColor = aColor;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  float over = max(0.0, 2.0 - aMag);
  vPeak = min(1.0, pow(10.0, -0.4 * (aMag - 2.0) / 2.2));
  float w = max(2.0, 1.8 * uPx) * pow(10.0, 0.08 * over);
  vCore = 2.7726 / (w * w);
  vGlow = min(0.16, 0.06 * over);
  vSize = 2.0 * (1.5 * w + 4.5 * uPx * over) + 1.0;
  gl_PointSize = vSize;
}
`
  );
  let STAR_FRAG = (
    /* glsl */
    `
precision highp float;
varying vec3 vColor;
varying float vPeak;
varying float vSize;
varying float vCore;
varying float vGlow;
void main() {
  float r = length(gl_PointCoord - 0.5) * vSize;
  float edge = max(0.0, 1.0 - 2.0 * r / vSize);
  float core = vPeak * exp(-vCore * r * r);
  float glow = vGlow * edge * edge * edge;
  float a = core + glow * (1.0 - core);
  if (a < 0.002) discard;
  // A bright star's centre washes out toward white; its colour shows around it.
  vec3 c = mix(vColor, vec3(1.0), 0.45 * core * core * min(1.0, vGlow * 10.0));
  gl_FragColor = vec4(c, min(1.0, a));
}
`
  );
  // The Milky Way: NASA's Deep Star Maps 2020, the layer without the bright
  // Hipparcos and Tycho stars, so none of the stars above is doubled.
  // textures/sky/milkyway.jpg stores (linear light / 0.6) ^ (1 / 2.4). It is
  // plate carree in ICRF: RA 0h in the middle, RA increasing to the left.
  // Looked up by true direction per pixel, so the box it is drawn on does not
  // show and the map is exact everywhere, poles included.
  let MILKY_VERT = (
    /* glsl */
    `
attribute vec3 aEqj;
varying vec3 vEqj;
void main() {
  vEqj = aEqj;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // Behind everything, whatever the near and far planes are.
  gl_Position.z = gl_Position.w * 0.999999;
}
`
  );
  let MILKY_FRAG = (
    /* glsl */
    `
precision highp float;
uniform sampler2D uMap;
uniform float uGain;
varying vec3 vEqj;
void main() {
  vec3 d = normalize(vEqj);
  float turn = atan(d.y, d.x) / 6.283185307;
  vec2 uv = vec2(0.5 - turn, 0.5 + asin(clamp(d.z, -1.0, 1.0)) / 3.141592654);
  // atan jumps at RA 12h: take the gradient from whichever branch is smooth.
  float other = fract(turn);
  vec2 g1 = vec2(dFdx(turn), dFdy(turn)), g2 = vec2(dFdx(other), dFdy(other));
  vec2 gu = dot(g1, g1) < dot(g2, g2) ? g1 : g2;
  vec3 t = textureGrad(uMap, uv, vec2(-gu.x, dFdx(uv.y)), vec2(-gu.y, dFdy(uv.y))).rgb;
  const vec3 LUM = vec3(0.2126, 0.7152, 0.0722);
  vec3 lin = pow(t, vec3(2.4)) * 0.6;
  // Where the map is faint its single-pixel star grain is all that would show:
  // there use the smoothed map; the band, clusters and galaxies stay sharp.
  vec3 soft = pow(textureLod(uMap, uv, 2.5).rgb, vec3(2.4)) * 0.6;
  lin = mix(soft, lin, smoothstep(0.02, 0.08, max(dot(soft, LUM), 0.6 * dot(lin, LUM))));
  // Toe: the sky away from the band stays black, as the eye sees it.
  float l = dot(lin, LUM);
  lin *= l / (l + 0.03);
  vec3 c = pow(lin * uGain, vec3(1.0 / 2.2));
  // A grain finer than one grey level, so the faint gradients do not band.
  float g = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  gl_FragColor = vec4(max(c + g / 255.0, vec3(0.0)), 1.0);
}
`
  );
  // Every screen-space line (constellations, orbits, paths, tails) has a
  // Gaussian cross-section, full width at half maximum uWidth (at least 2
  // screen pixels). Its total light is then the same wherever the line falls
  // on the pixel grid, even after gamma and the browser's rescale of a
  // supersampled frame. The old flat-topped box lines kept the sum of pixel
  // values but not the light: between pixels they gave off up to a third
  // less, so lines creeping sub-pixel at the end of a turn (or drifting with
  // the sky) dimmed and brightened after the camera had seemingly stopped.
  // How bright each kind of line is drawn: one ladder, set here only. Each
  // rung is the peak opacity of that kind of line; a path's own opacity is
  // relative to it (1 = the rung; moon tiers and fading ends below that).
  // `orbit` and `con` are the two settings ("Orbit line brightness",
  // "Constellation brightness"). Planets faintest-but-clear (60% of their old
  // look), moons fainter, small bodies and spacecraft fainter still. Normal
  // alpha blending: crossings never stack into bright bundles.
  let LINES_HI = 1.6;
  // Label layers built through the spare layer (Sky._labels), and the swap.
  let labelLayers = /* @__PURE__ */ new Set();
  let commitLabels = function commitLabels() {
    const add = Node.prototype.appendChild;
    for (const L of labelLayers) {
      const N = L._next;
      const sig = N.innerHTML.replace(/(-?\d+\.\d+)px/g, (m, v) => Math.round(Number(v)) + "px");
      const intact = L._fade.parentNode === L && L.childNodes.length === (L._count || 0) + 1;
      if (sig === L._sig && intact) continue;
      L._sig = sig;
      for (const k of [...L.childNodes]) if (k !== L._fade) k.remove();
      if (L._fade.parentNode !== L) add.call(L, L._fade);
      L._count = N.childNodes.length;
      while (N.firstChild) add.call(L, N.firstChild);
    }
  };
  let LINES = {
    orbit: 1,
    con: 1,
    // (Thin 1.6 px paths are drawn at 0.8 of their opacity, so the planets
    // peak at 0.24, moons 0.16 down to 0.105 by tier, small bodies and
    // spacecraft 0.09.)
    ladder: { planet: 0.3, sky: 0.33, moon: 0.2, small: 0.09, craft: 0.09 },
    // The body in focus (its orbit gets the gentle highlight), and where the
    // camera's focus is, for fading far-off moon orbits.
    hiKey: null,
    gain(cls) {
      const l = this.ladder[cls];
      return l === void 0 ? 1 : l * this.orbit;
    }
  };
  let LINE_GLSL = `
float lineSigma(float w, float px) { return max(w / 2.3548, 0.85 * px); }
float lineHalf(float w, float px) { return 3.0 * lineSigma(w, px); }
float lineProfile(float side, float w, float px) {
  float s = lineSigma(w, px);
  float d = abs(side) * 3.0 * s;
  // Peak scaled so the total matches a flat line uWidth wide.
  return min(1.0, w / (2.5066 * s)) * exp(-0.5 * d * d / (s * s));
}
`;
  let CON_LINE_VERT = (
    /* glsl */
    `
attribute vec3 aOther;
attribute float aSide;
uniform vec2 uRes;
uniform float uWidth;
uniform float uPx;
varying float vSide;
varying vec3 vW;
${LOG_VERT}
${LINE_GLSL}
// Trim segment a-b (clip space) to what lies in front of the camera and
// within a band four screens wide. Without this, an end just in front of
// the camera projected millions of pixels away, and the GPU drew those huge
// shapes differently from frame to frame: lines reaching past the camera
// flashed on and off as the view moved.
bool clipSeg(inout vec4 a, inout vec4 b) {
  float t0 = 0.0, t1 = 1.0;
  vec4 d = b - a;
  for (int i = 0; i < 5; i++) {
    float fa, fd;
    if (i == 0) { fa = a.w - 1e-3 * max(abs(a.w), abs(b.w)) - 1e-6; fd = d.w; }
    else if (i == 1) { fa = 4.0 * a.w - a.x; fd = 4.0 * d.w - d.x; }
    else if (i == 2) { fa = 4.0 * a.w + a.x; fd = 4.0 * d.w + d.x; }
    else if (i == 3) { fa = 4.0 * a.w - a.y; fd = 4.0 * d.w - d.y; }
    else { fa = 4.0 * a.w + a.y; fd = 4.0 * d.w + d.y; }
    if (abs(fd) < 1e-20) {
      if (fa < 0.0) return false;
    } else {
      float t = -fa / fd;
      if (fd > 0.0) t0 = max(t0, t); else t1 = min(t1, t);
    }
  }
  if (t0 >= t1) return false;
  vec4 a2 = a + d * t0;
  b = a + d * t1;
  a = a2;
  return true;
}
void main() {
  vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vec4 b = projectionMatrix * modelViewMatrix * vec4(aOther, 1.0);
  vSide = sign(aSide);
  vW = (modelMatrix * vec4(position, 1.0)).xyz;
  if (!clipSeg(a, b)) {
    gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
    logVert();
    return;
  }
  vec2 sa = a.xy / a.w * uRes * 0.5;
  vec2 sb = b.xy / b.w * uRes * 0.5;
  // |aSide| is 1 at a segment's first end and 2 at its second, where "other"
  // points back: flip there so both ends agree which side is which.
  vec2 d = (sb - sa) * (abs(aSide) > 1.5 ? -1.0 : 1.0);
  float len = length(d);
  vec2 n = len > 1e-4 ? vec2(-d.y, d.x) / len : vec2(0.0);
  gl_Position = a;
  // Out to three sigmas of the line's Gaussian profile (lineHalf()).
  gl_Position.xy += n * sign(aSide) * lineHalf(uWidth, uPx) / (uRes * 0.5) * a.w;
  logVert();
}
`
  );
  let CON_LINE_FRAG = (
    /* glsl */
    `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uWidth;
uniform float uPx;
uniform vec3 uSunDir;
uniform vec2 uSunCos;
varying float vSide;
varying vec3 vW;
${LOG_FRAG}
${LINE_GLSL}
void main() {
  float a = lineProfile(vSide, uWidth, uPx);
  // Not across the Sun: the lines fade out over its disc and glow.
  a *= 1.0 - smoothstep(uSunCos.x, uSunCos.y, dot(normalize(vW - cameraPosition), uSunDir));
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a * uOpacity);
  logFrag();
}
`
  );
  // Paths (planet tracks, the Moon's orbit): the same soft screen-space quads
  // as the constellation lines, with a colour and fade per vertex.
  let PATH_VERT = (
    /* glsl */
    `
attribute vec3 aOther;
attribute float aSide;
attribute vec3 aColor;
attribute float aAlpha;
attribute float aPid;
uniform vec2 uRes;
uniform float uWidth;
uniform float uPx;
uniform vec2 uNear;
uniform float uHi;
varying float vSide;
varying vec3 vColor;
varying float vAlpha;
${LOG_VERT}
${LINE_GLSL}
// Trim segment a-b (clip space) to what lies in front of the camera and
// within a band four screens wide. Without this, an end just in front of
// the camera projected millions of pixels away, and the GPU drew those huge
// shapes differently from frame to frame: lines reaching past the camera
// flashed on and off as the view moved.
bool clipSeg(inout vec4 a, inout vec4 b) {
  float t0 = 0.0, t1 = 1.0;
  vec4 d = b - a;
  for (int i = 0; i < 5; i++) {
    float fa, fd;
    if (i == 0) { fa = a.w - 1e-3 * max(abs(a.w), abs(b.w)) - 1e-6; fd = d.w; }
    else if (i == 1) { fa = 4.0 * a.w - a.x; fd = 4.0 * d.w - d.x; }
    else if (i == 2) { fa = 4.0 * a.w + a.x; fd = 4.0 * d.w + d.x; }
    else if (i == 3) { fa = 4.0 * a.w - a.y; fd = 4.0 * d.w - d.y; }
    else { fa = 4.0 * a.w + a.y; fd = 4.0 * d.w + d.y; }
    if (abs(fd) < 1e-20) {
      if (fa < 0.0) return false;
    } else {
      float t = -fa / fd;
      if (fd > 0.0) t0 = max(t0, t); else t1 = min(t1, t);
    }
  }
  if (t0 >= t1) return false;
  vec4 a2 = a + d * t0;
  b = a + d * t1;
  a = a2;
  return true;
}
void main() {
  vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vec4 b = projectionMatrix * modelViewMatrix * vec4(aOther, 1.0);
  vSide = sign(aSide);
  vColor = aColor;
  // The selected body's path, gently brighter (LINES.hi).
  vAlpha = aAlpha * (abs(aPid - uHi) < 0.5 ? ${LINES_HI.toFixed(2)} : 1.0);
  if (!clipSeg(a, b)) {
    gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
    logVert();
    return;
  }
  vec2 sa = a.xy / a.w * uRes * 0.5;
  vec2 sb = b.xy / b.w * uRes * 0.5;
  // |aSide| is 1 at a segment's first end and 2 at its second, where "other"
  // points back: flip there so both ends agree which side is which.
  vec2 d = (sb - sa) * (abs(aSide) > 1.5 ? -1.0 : 1.0);
  float len = length(d);
  vec2 n = len > 1e-4 ? vec2(-d.y, d.x) / len : vec2(0.0);
  // A segment seen nearly end-on is a dot whose sideways direction flips
  // from frame to frame (it flashed): fade it. And, for the planets' orbits,
  // fade out close to the camera, where Earth's own orbit runs past it.
  vAlpha *= smoothstep(0.75, 3.0, len / max(uPx, 1.0));
  if (uNear.y > 0.0) vAlpha *= smoothstep(uNear.x, uNear.y, length((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition));
  gl_Position = a;
  gl_Position.xy += n * sign(aSide) * lineHalf(uWidth, uPx) / (uRes * 0.5) * a.w;
  logVert();
}
`
  );
  let PATH_FRAG = (
    /* glsl */
    `
uniform float uWidth;
uniform float uPx;
uniform float uOpacity;
uniform float uGain;
varying float vSide;
varying vec3 vColor;
varying float vAlpha;
${LOG_FRAG}
${LINE_GLSL}
void main() {
  float a = lineProfile(vSide, uWidth, uPx) * vAlpha * uOpacity * uGain;
  if (a < 0.003) discard;
#ifdef LINE_MAX
  // Orbit lines blend by maximum (premultiplied): where several cross or
  // run together, the pixel shows the brightest one, never their sum.
  gl_FragColor = vec4(vColor * a, a);
#else
  gl_FragColor = vec4(vColor, a);
#endif
  logFrag();
}
`
  );
  // The size, in device pixels, of the viewport being drawn: the pane's, not
  // the whole canvas. With the split view the canvas spans every screen, and
  // sizing lines by it made them about half as wide as meant on each screen
  // (about 1 px on a three-screen span), thin enough to shimmer as they moved.
  let _lineVp = new Vector4();
  let lineViewport = function lineViewport(renderer2, out) {
    renderer2.getCurrentViewport(_lineVp);
    out.set(Math.max(1, _lineVp.z), Math.max(1, _lineVp.w));
  };
  // paths: [{ pts: [[x,y,z],...], color: [r,g,b], alpha: (i, n) => 0..1,
  // key: body key (for the highlight) }]
  let pathGeometry = function pathGeometry(paths) {
    const P = [], O = [], S = [], C = [], A = [], D = [], I = [];
    paths.forEach((path, pid) => {
      const pts = path.pts;
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1];
        const fa = path.alpha ? path.alpha(i, pts.length) : 1;
        const fb = path.alpha ? path.alpha(i + 1, pts.length) : 1;
        const base = P.length / 3;
        P.push(a[0], a[1], a[2], a[0], a[1], a[2], b[0], b[1], b[2], b[0], b[1], b[2]);
        O.push(b[0], b[1], b[2], b[0], b[1], b[2], a[0], a[1], a[2], a[0], a[1], a[2]);
        S.push(1, -1, 2, -2);
        for (let k = 0; k < 4; k++) C.push(path.color[0], path.color[1], path.color[2]);
        A.push(fa, fa, fb, fb);
        D.push(pid, pid, pid, pid);
        I.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    });
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(P, 3));
    geo.setAttribute("aOther", new Float32BufferAttribute(O, 3));
    geo.setAttribute("aSide", new Float32BufferAttribute(S, 1));
    geo.setAttribute("aColor", new Float32BufferAttribute(C, 3));
    geo.setAttribute("aAlpha", new Float32BufferAttribute(A, 1));
    geo.setAttribute("aPid", new Float32BufferAttribute(D, 1));
    geo.setIndex(I);
    return geo;
  };
  // cls: the brightness rung in LINES.ladder ("planet", "moon", "small",
  // "craft", "sky"); anything else (comet tails) is not an orbit line and
  // keeps its own opacity.
  let makePathMesh = function makePathMesh(paths, widthPx, opacity, near, cls) {
    let geo = pathGeometry(paths);
    let keys = paths.map((p) => p.key);
    const mat = new ShaderMaterial({
      uniforms: {
        uRes: { value: new Vector2(1, 1) },
        uWidth: { value: widthPx },
        uPx: { value: 1 },
        uNear: { value: new Vector2(near ? near[0] : 0, near ? near[1] : 0) },
        uOpacity: { value: opacity },
        uGain: { value: 1 },
        uHi: { value: -1 },
        logDepthBufFC: { value: 1 }
      },
      vertexShader: PATH_VERT,
      fragmentShader: PATH_FRAG,
      transparent: true,
      depthWrite: false
    });
    if (cls) {
      mat.defines = { LINE_MAX: 1 };
      mat.blending = CustomBlending;
      mat.blendEquation = MaxEquation;
      mat.blendEquationAlpha = MaxEquation;
    }
    materials.push(mat);
    const mesh = new Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.lineClass = cls || null;
    mesh.onBeforeRender = (renderer2) => {
      lineViewport(renderer2, mat.uniforms.uRes.value);
      // At least 2 screen pixels wide, for a steady brightness (thinner
      // lines are drawn fainter instead).
      const pr = renderer2.getPixelRatio();
      mat.uniforms.uWidth.value = Math.max(2, widthPx) * pr;
      mat.uniforms.uPx.value = pr;
      // The brightness ladder, the highlight and the far-from-focus fade.
      let g = LINES.gain(mesh.lineClass) * (mesh.fadeGain ?? 1);
      if (mesh.key && mesh.key === LINES.hiKey) g *= LINES_HI;
      mat.uniforms.uGain.value = g;
      mat.uniforms.uHi.value = LINES.hiKey ? keys.indexOf(LINES.hiKey) : -1;
    };
    // New points for the same line (orbits traced again as time goes on).
    mesh.setPaths = (list) => {
      geo.dispose();
      geo = mesh.geometry = pathGeometry(list);
      keys = list.map((p) => p.key);
    };
    mesh.dispose = () => {
      geo.dispose();
      mat.dispose();
      const i = materials.indexOf(mat);
      if (i >= 0) materials.splice(i, 1);
    };
    if (widthPx < 2) mat.uniforms.uOpacity.value = opacity * widthPx / 2;
    return mesh;
  };
  // A drop-in for the old one-pixel GL orbit lines (THREE.Line): the same
  // soft screen-space quads as every other path. pts: Vector3s (or arrays);
  // .material.opacity and .setPoints(pts) as before.
  let makeOrbitLine = function makeOrbitLine(pts, colorHex, opacity, cls, key) {
    const col = hexRgb(colorHex);
    const toArr = (list) => list.map((p) => Array.isArray(p) ? p : [p.x, p.y, p.z]);
    const mesh = makePathMesh([{ pts: toArr(pts), color: col }], 1.6, opacity, null, cls);
    mesh.key = key || null;
    const u = mesh.material.uniforms.uOpacity;
    // 1.6 px lines start at 0.8 of the given opacity (makePathMesh).
    const k = u.value / Math.max(1e-9, opacity);
    Object.defineProperty(mesh.material, "opacity", { get: () => u.value / k, set: (v) => { u.value = v * k; }, configurable: true });
    mesh.setPoints = (list) => mesh.setPaths([{ pts: toArr(list), color: col }]);
    return mesh;
  };
  let hexRgb = function hexRgb(hex) {
    const c = new Color(hex);
    return [c.r, c.g, c.b];
  };
  // How far either side of today each planet's track on the sky is drawn:
  // long enough to show its loop when it turns retrograde.
  let PATH_SPAN_DAYS = { Mercury: 70, Venus: 150, Mars: 260, Jupiter: 240, Saturn: 240 };
  // How wide one screen pixel is, in radians, for a camera.
  let pixelAngle = (cam) => 2 * Math.tan((cam ? cam.fov : 40) * Math.PI / 360) / Math.max(1, VIEW.h || 1);
  // Planet globes. Maps: Solar System Scope (CC BY 4.0), from NASA mission
  // data. Rotation: IAU WGCCRE 2015 (pole RA/Dec and prime meridian W, the
  // main terms). Shown larger than true (planets are points to the eye):
  // "deg" is the angular radius each is drawn at.
  // (Only with the setting "Make far-off planets look bigger".)
  let PLANET_LOOK = {
    Mercury: { map: "textures/planet-mercury.jpg?v=138", deg: 0.11, ra: [281.0103, -0.0328], dec: [61.4155, -49e-4], w: [329.5988, 6.1385108] },
    Venus: { map: "textures/planet-venus.jpg", deg: 0.15, ra: [272.76, 0], dec: [67.16, 0], w: [160.2, -1.4813688] },
    Mars: { map: "textures/planet-mars.jpg?v=138", deg: 0.13, ra: [317.269202, -0.10927547], dec: [54.432516, -0.05827105], w: [176.049863, 350.891982443297] },
    Jupiter: { map: "textures/planet-jupiter.jpg?v=138", deg: 0.21, ra: [268.056595, -6499e-6], dec: [64.495303, 2413e-6], w: [284.95, 870.536] },
    Pluto: { map: null, deg: 0.03, ra: [132.993, 0], dec: [-6.163, 0], w: [302.695, 56.3625225] },
    Saturn: { map: "textures/planet-saturn.jpg", deg: 0.15, ra: [40.589, -0.036], dec: [83.537, -4e-3], w: [38.9, 810.7939024], ring: "textures/planet-saturn-ring.png" },
    // Not among the sky's planets (too faint to see): drawn only as globes.
    Uranus: { map: null, deg: 0.03, ra: [257.311, 0], dec: [-15.175, 0], w: [203.81, -501.1600928] },
    // Neptune's pole wobbles a little (the N terms): worked out in full.
    Neptune: { map: null, deg: 0.03, ra: [299.36, 0], dec: [43.46, 0], w: [249.978, 541.1397757], fn: (date) => neptuneAxesEqj(date) }
  };
  // Pole and prime-meridian directions (J2000 equatorial) for a planet.
  let planetAxesEqj = function planetAxesEqj(look, date) {
    if (look.fn) return look.fn(date);
    const d = (date.getTime() - Date.UTC(2e3, 0, 1, 12)) / 864e5;
    const T = d / 36525;
    const ra = (look.ra[0] + look.ra[1] * T) * Math.PI / 180;
    const dec = (look.dec[0] + look.dec[1] * T) * Math.PI / 180;
    const W = ((look.w[0] + look.w[1] * d) % 360) * Math.PI / 180;
    const pole = { x: Math.cos(dec) * Math.cos(ra), y: Math.cos(dec) * Math.sin(ra), z: Math.sin(dec) };
    const node = { x: -Math.sin(ra), y: Math.cos(ra), z: 0 };
    const q = { x: pole.y * node.z - pole.z * node.y, y: pole.z * node.x - pole.x * node.z, z: pole.x * node.y - pole.y * node.x };
    const prime = { x: node.x * Math.cos(W) + q.x * Math.sin(W), y: node.y * Math.cos(W) + q.y * Math.sin(W), z: node.z * Math.cos(W) + q.z * Math.sin(W) };
    return { pole, prime };
  };
  let PLANET_VERT = (
    /* glsl */
    `
attribute vec2 latlon;
varying vec2 vUv;
varying vec3 vN;
${LOG_VERT}
void main() {
  vec3 p = vec3(cos(latlon.x) * cos(latlon.y), sin(latlon.x), -cos(latlon.x) * sin(latlon.y));
  vUv = uv;
  vN = normalize(mat3(modelMatrix) * p);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  logVert();
}
`
  );
  let PLANET_FRAG = (
    /* glsl */
    `
uniform sampler2D uMap;
uniform vec3 uSun;
uniform float uReady;
varying vec2 vUv;
varying vec3 vN;
${LOG_FRAG}
void main() {
  vec3 a = pow(texture2D(uMap, vUv).rgb, vec3(2.2));
  a = mix(vec3(0.3), a, uReady);
  float ndl = dot(normalize(vN), uSun);
  // A soft terminator, as the planet's atmosphere or regolith gives.
  float lit = smoothstep(-0.04, 0.12, ndl) * max(ndl, 0.0) * 0.8 + smoothstep(-0.04, 0.12, ndl) * 0.25;
  vec3 c = a * lit * 1.5;
  gl_FragColor = vec4(pow(min(c, vec3(1.0)), vec3(1.0 / 2.2)), 1.0);
  logFrag();
}
`
  );
  let RING_VERT = (
    /* glsl */
    `
varying float vR;
varying vec3 vN;
${LOG_VERT}
void main() {
  vR = uv.x;
  vN = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  logVert();
}
`
  );
  let RING_FRAG = (
    /* glsl */
    `
uniform sampler2D uRing;
uniform vec3 uSun;
uniform vec3 uView;
varying float vR;
varying vec3 vN;
${LOG_FRAG}
void main() {
  vec4 t = texture2D(uRing, vec2(vR, 0.5));
  // Rings seen from their sunlit face are bright; from the dark face only
  // light filtering through shows.
  float s = dot(vN, uSun) * dot(vN, uView) > 0.0 ? 1.0 : 0.35;
  float a = t.a * 0.9;
  if (a < 0.01) discard;
  gl_FragColor = vec4(t.rgb * s, a);
  logFrag();
}
`
  );
  // A flat annulus in the local x-z plane, radii in planet radii; uv.x runs
  // from the inner to the outer edge.
  let ringGeometry = function ringGeometry(r1, r2, seg) {
    const P = [], U = [], I = [];
    for (let i = 0; i <= seg; i++) {
      const t = i / seg * Math.PI * 2;
      const c = Math.cos(t), s = Math.sin(t);
      P.push(c * r1, 0, s * r1, c * r2, 0, s * r2);
      U.push(0, 0.5, 1, 0.5);
      if (i < seg) {
        const k = i * 2;
        I.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(P, 3));
    g.setAttribute("uv", new Float32BufferAttribute(U, 2));
    g.setIndex(I);
    return g;
  };
  // Star colour from its B-V index: about the black-body colour on a screen.
  let BV_RGB = [[-0.4, 0.61, 0.70, 1], [0, 0.79, 0.85, 1], [0.3, 0.92, 0.94, 1], [0.5, 1, 0.97, 0.95], [0.65, 1, 0.95, 0.89], [1, 1, 0.85, 0.70], [1.5, 1, 0.75, 0.52], [2, 1, 0.62, 0.32]];
  let bvToRgb = function bvToRgb(bv) {
    const t = Math.max(-0.4, Math.min(2, Number.isFinite(bv) ? bv : 0.6));
    let i = 1;
    while (i < BV_RGB.length - 1 && BV_RGB[i][0] < t) i++;
    const A = BV_RGB[i - 1], B = BV_RGB[i], u = (t - A[0]) / (B[0] - A[0]);
    return [1, 2, 3].map((k) => A[k] + (B[k] - A[k]) * u);
  };
  let eqj = function eqj(raDeg, decDeg) {
    const ra = raDeg * Math.PI / 180;
    const dec = decDeg * Math.PI / 180;
    const c = Math.cos(dec);
    return { x: c * Math.cos(ra), y: c * Math.sin(ra), z: Math.sin(dec) };
  };
  let toMesh = function toMesh(eqd) {
    return [eqd.x, eqd.z, -eqd.y];
  };
  let Sky = class {
    constructor(parent) {
      this.group = new Group();
      this.group.name = "celestial-sphere";
      parent.add(this.group);
      this.ready = false;
      this.catalog = null;
      this._builtFor = 0;
      this.labels = [];
      this.labelLayer = document.getElementById("labels");
      // Labels are rebuilt every frame and translated as they are made.
      if (this.labelLayer) this.labelLayer.setAttribute("data-noi18n", "");
    }
    async load() {
      const res = await fetch("data/stars.json");
      this.catalog = await res.json();
      this._build(/* @__PURE__ */ new Date(), 6.5);
      this.ready = true;
    }
    _build(date, magLimit) {
      if (!this.catalog) return;
      if (this.points) {
        this.group.remove(this.points);
        this.points.geometry.dispose();
      }
      if (this.lines) this.group.remove(this.lines);
      const rot = Rotation_EQJ_EQD(date);
      const { ra, dec, mag, bv, hip } = this.catalog;
      const pos = [];
      const col = [];
      const mags = [];
      this.indexByHip = /* @__PURE__ */ new Map();
      this.named = [];
      for (let i = 0; i < ra.length; i++) {
        if (mag[i] > magLimit) continue;
        const eqd = RotateVector(rot, eqj(ra[i], dec[i]));
        const p = toMesh(eqd);
        pos.push(p[0] * STAR_RADIUS_KM, p[1] * STAR_RADIUS_KM, p[2] * STAR_RADIUS_KM);
        const rgb = bvToRgb(bv[i]);
        col.push(rgb[0], rgb[1], rgb[2]);
        mags.push(mag[i]);
        this.indexByHip.set(hip[i], pos.length / 3 - 1);
      }
      const geo = new BufferGeometry();
      geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
      geo.setAttribute("aColor", new Float32BufferAttribute(col, 3));
      geo.setAttribute("aMag", new Float32BufferAttribute(mags, 1));
      if (!this.starMat) this.starMat = new ShaderMaterial({
        uniforms: { uPx: { value: 1 } },
        vertexShader: STAR_VERT,
        fragmentShader: STAR_FRAG,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending
      });
      const starMat = this.starMat;
      this.points = new Points(geo, starMat);
      this.points.frustumCulled = false;
      this.points.onBeforeRender = (renderer2) => {
        starMat.uniforms.uPx.value = renderer2.getPixelRatio();
      };
      this.group.add(this.points);
      // Constellation lines as screen-space quads with soft edges. One-pixel
      // GL lines shimmer in brightness as they move across pixels, worst on
      // the supersampled qualities where the frame is scaled down.
      const qPos = [];
      const qOther = [];
      const qSide = [];
      const qIdx = [];
      for (const [a, b] of this.catalog.lines) {
        const ia = this.indexByHip.get(a);
        const ib = this.indexByHip.get(b);
        if (ia === void 0 || ib === void 0) continue;
        const A = [pos[ia * 3], pos[ia * 3 + 1], pos[ia * 3 + 2]];
        const B = [pos[ib * 3], pos[ib * 3 + 1], pos[ib * 3 + 2]];
        const base = qPos.length / 3;
        // At B the direction is reversed, so its sides are mirrored.
        qPos.push(...A, ...A, ...B, ...B);
        qOther.push(...B, ...B, ...A, ...A);
        qSide.push(1, -1, 2, -2);
        qIdx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
      const lg = new BufferGeometry();
      lg.setAttribute("position", new Float32BufferAttribute(qPos, 3));
      lg.setAttribute("aOther", new Float32BufferAttribute(qOther, 3));
      lg.setAttribute("aSide", new Float32BufferAttribute(qSide, 1));
      lg.setIndex(qIdx);
      if (!this.lineMat) {
        this.lineMat = new ShaderMaterial({
          uniforms: {
            uRes: { value: new Vector2(1, 1) },
            uWidth: { value: 2.2 },
            uColor: { value: new Color(10203336) },
            uOpacity: { value: 0.3 },
            uPx: { value: 1 },
            uSunDir: { value: new Vector3(1, 0, 0) },
            uSunCos: { value: new Vector2(1, 1) },
            logDepthBufFC: { value: 1 }
          },
          vertexShader: CON_LINE_VERT,
          fragmentShader: CON_LINE_FRAG,
          transparent: true,
          depthWrite: false
        });
        materials.push(this.lineMat);
      }
      if (this.lines) this.lines.geometry.dispose();
      this.lines = new Mesh(lg, this.lineMat);
      this.lines.frustumCulled = false;
      const lineMat = this.lineMat;
      const px = new Vector2();
      const sky = this;
      this.lines.onBeforeRender = (renderer2, scene2, cam) => {
        // Where the Sun is from the camera, and how wide it and its glow are.
        const sb = sky.sunBody;
        if (sb && sb.pos && cam) {
          const to = sb.pos.clone().sub(cam.position);
          const dist = Math.max(1, to.length());
          const ang = Math.max(0.9 * Math.PI / 180, Math.asin(Math.min(1, SUN_R * 1.35 / dist)));
          lineMat.uniforms.uSunDir.value.copy(to.normalize());
          lineMat.uniforms.uSunCos.value.set(Math.cos(Math.min(Math.PI, ang * 1.5)), Math.cos(ang));
        }
        lineViewport(renderer2, lineMat.uniforms.uRes.value);
        // About 2 screen pixels wide whatever the render scale.
        lineMat.uniforms.uWidth.value = 2.0 * renderer2.getPixelRatio();
        lineMat.uniforms.uPx.value = renderer2.getPixelRatio();
        // Their own brightness setting; by default fainter than they were
        // (0.3), so the sky reads as background behind the orbits.
        lineMat.uniforms.uOpacity.value = 0.22 * LINES.con;
      };
      this.group.add(this.lines);
      this._placeMilk(rot);
      this.named = [];
      for (const [name, id] of Object.entries(this.catalog.names)) {
        const idx = this.indexByHip.get(id);
        if (idx === void 0) continue;
        const starMag = mag[hip.indexOf(id)];
        if (starMag > 2.1 && !["Sirius", "Canopus", "Vega", "Arcturus", "Rigel", "Betelgeuse"].includes(name)) continue;
        if (starMag > 1.6 && name.length > 12) continue;
        this.named.push({
          name,
          mag: starMag,
          x: pos[idx * 3],
          y: pos[idx * 3 + 1],
          z: pos[idx * 3 + 2]
        });
      }
      this.named.sort((a, b) => a.mag - b.mag);
      this.named = this.named.slice(0, 36);
      this.conNames = (this.catalog.constellations || []).map(([name, cra, cdec]) => {
        const p = toMesh(RotateVector(rot, eqj(cra, cdec)));
        return { name, x: p[0] * STAR_RADIUS_KM, y: p[1] * STAR_RADIUS_KM, z: p[2] * STAR_RADIUS_KM };
      });
      this.objects = SKY_OBJECTS.map(([ora, odec, ...names]) => {
        const p = toMesh(RotateVector(rot, eqj(ora, odec)));
        return { names, x: p[0] * STAR_RADIUS_KM, y: p[1] * STAR_RADIUS_KM, z: p[2] * STAR_RADIUS_KM };
      });
      this._pos = pos;
      this._builtFor = date.getTime();
    }
    // The direction from the camera (world frame, now) of a J2000 place.
    j2000Dir(ra, dec) {
      if (!this._builtFor) return null;
      const k = `${ra},${dec},${this._builtFor}`;
      if (this._j2k !== k) {
        this._j2k = k;
        const p = toMesh(RotateVector(Rotation_EQJ_EQD(new Date(this._builtFor)), eqj(ra, dec)));
        this._j2v = new Vector3(p[0], p[1], p[2]).multiplyScalar(STAR_RADIUS_KM);
      }
      return this._j2v.clone().applyAxisAngle(new Vector3(0, 1, 0), skyGast(this));
    }
    // The Milky Way's box, its corners turned from J2000 to the equator of
    // date exactly as the stars are.
    _placeMilk(rot) {
      if (!this.milk) {
        const g = new BufferGeometry();
        const e = [];
        for (let i = 0; i < 8; i++) e.push(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1);
        g.setAttribute("aEqj", new Float32BufferAttribute(e, 3));
        g.setAttribute("position", new Float32BufferAttribute(new Float32Array(24), 3));
        g.setIndex([0, 1, 3, 0, 3, 2, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 3, 7, 1, 7, 5]);
        this.milk = new Mesh(g, new ShaderMaterial({
          uniforms: { uMap: { value: null }, uGain: { value: 0.04 } },
          vertexShader: MILKY_VERT,
          fragmentShader: MILKY_FRAG,
          side: DoubleSide,
          // DoubleSide + transparent would otherwise draw it in two passes.
          forceSinglePass: true,
          transparent: true,
          depthWrite: false,
          blending: AdditiveBlending
        }));
        this.milk.name = "milky-way";
        this.milk.frustumCulled = false;
        // The first see-through layer, before the stars.
        this.milk.renderOrder = -10;
        this.milk.visible = false;
        this.group.add(this.milk);
      }
      const E = this.milk.geometry.attributes.aEqj.array;
      const P = this.milk.geometry.attributes.position;
      for (let i = 0; i < 24; i += 3) {
        const p = toMesh(RotateVector(rot, { x: E[i], y: E[i + 1], z: E[i + 2] }));
        for (let k = 0; k < 3; k++) P.array[i + k] = p[k] * STAR_RADIUS_KM;
      }
      P.needsUpdate = true;
    }
    // Fetched the first time it is wanted. If that fails, nothing is drawn.
    _milkWanted(want) {
      const map = this.milk.material.uniforms.uMap;
      if (want && !this._milkAsked) {
        this._milkAsked = true;
        loadTex("textures/sky/milkyway.jpg", true).then((tex) => {
          if (tex) map.value = tex;
        });
      }
      this.milk.visible = want && !!map.value;
    }
    update(sky2, settings, camera2) {
      if (!this.ready) return;
      const age = Math.abs(sky2.date.getTime() - this._builtFor);
      const limit = [3.8, 5.2, 6, 6.1][settings.quality] ?? 6;
      if (age > 6 * 3600 * 1e3 || this._limit !== limit) {
        this._limit = limit;
        this._build(sky2.date, limit);
      }
      this.group.rotation.y = -sky2.gast;
      // The sky sphere rides with the camera, so stars stay put (as if at
      // infinity) even when the camera is out by the Moon.
      this.group.position.copy(camera2.position);
      this.group.updateMatrixWorld();
      this.lines.visible = settings.showConstellations || settings.learning && settings._learnStars;
      this._milkWanted(!!settings.showMilkyWay && settings.quality > 0);
      camera2.updateMatrixWorld();
      this._sun(sky2, settings, camera2);
      if (this.paths) this.paths.visible = settings.showOrbits !== false;
      this._moonOrbit(sky2, settings);
      this._planetOrbits(sky2, settings);
      this._planets(sky2, camera2, settings);
      this._bodyList = sky2.bodies;
      this._labels(settings, camera2);
    }
    // Each planet's real track across the sky as seen from Earth, a few months
    // either side of today, fading with time. The outer planets show the
    // loop they make when Earth overtakes them (retrograde motion).
    _buildPaths(date, rot) {
      if (this.paths) {
        this.group.remove(this.paths);
        this.paths.dispose();
      }
      const R = STAR_RADIUS_KM * 0.985;
      const t0 = date.getTime();
      const list = [];
      for (const p of PLANETS) {
        const span = PATH_SPAN_DAYS[p.name] || 120;
        const step = span > 100 ? 1 : 0.5;
        const pts = [];
        for (let d = -span; d <= span + 1e-9; d += step) {
          const v = RotateVector(rot, GeoVector(p.body, new Date(t0 + d * 864e5), true));
          const L = Math.hypot(v.x, v.y, v.z);
          const m = toMesh({ x: v.x / L, y: v.y / L, z: v.z / L });
          pts.push([m[0] * R, m[1] * R, m[2] * R]);
        }
        list.push({
          pts,
          color: hexRgb(p.color),
          // Brightest at today, fading out toward both ends.
          alpha: (i, n) => Math.pow(1 - Math.abs(i / (n - 1) * 2 - 1), 0.8)
        });
      }
      this.paths = makePathMesh(list, 1.6, 1, null, "sky");
      this.paths.renderOrder = 1;
      this.group.add(this.paths);
    }
    // The Moon's real orbit for one month around now, in 3D at its true
    // distance. Drawn in the star frame (not spinning with the Earth) and
    // refreshed every hour.
    _moonOrbit(sky2, settings) {
      if (!this.orbitGroup) {
        this.orbitGroup = new Group();
        this.group.parent.add(this.orbitGroup);
      }
      const now = sky2.date.getTime();
      if (!this.moonPath || Math.abs(now - this._moonPathFor) > 36e5) {
        this._moonPathFor = now;
        if (this.moonPath) {
          this.orbitGroup.remove(this.moonPath);
          this.moonPath.dispose();
        }
        const rot = Rotation_EQJ_EQD(sky2.date);
        const pts = [];
        const half = 13.7;
        for (let h = -half * 24; h <= half * 24; h += 1) {
          const v = RotateVector(rot, GeoVector(Body.Moon, new Date(now + h * 36e5), true));
          const m = toMesh({ x: v.x * AU_KM, y: v.y * AU_KM, z: v.z * AU_KM });
          pts.push(m);
        }
        this.moonPath = makePathMesh([{
          pts,
          color: [0.75, 0.8, 0.9],
          alpha: (i, n) => 0.35 + 0.65 * Math.pow(1 - Math.abs(i / (n - 1) * 2 - 1), 1.5),
          key: "moon"
        }], 1.6, 1, null, "moon");
        this.orbitGroup.add(this.moonPath);
      }
      this.orbitGroup.rotation.y = -sky2.gast;
      this.orbitGroup.visible = settings.showOrbits !== false;
    }
    // The planets' real orbits round the Sun, in 3D at true scale (Earth's
    // too), each one full lap starting where the planet is now and brightest
    // there. They replace the looping tracks on the sky, which only made
    // sense from Earth. Rebuilt every 6 hours.
    _planetOrbits(sky2, settings) {
      if (!this.orbitGroup) return;
      const now = sky2.date.getTime();
      if (!this.planetPaths || Math.abs(now - this._planetPathsFor) > 6 * 36e5) {
        this._planetPathsFor = now;
        if (this.planetPaths) {
          this.orbitGroup.remove(this.planetPaths);
          this.planetPaths.dispose();
        }
        const rot = Rotation_EQJ_EQD(sky2.date);
        const sunNow = GeoVector(Body.Sun, sky2.date, true);
        const DAYS = { Mercury: 87.97, Venus: 224.7, Earth: 365.26, Mars: 686.98, Jupiter: 4332.6, Saturn: 10759.2 };
        const list = [...PLANETS.map((p) => ({ name: p.name, body: p.body, color: hexRgb(p.color) })), { name: "Earth", body: null, color: [0.45, 0.65, 1] }];
        const paths = [];
        for (const p of list) {
          const period = DAYS[p.name];
          if (!period) continue;
          const N = 360;
          const pts = [];
          for (let i = 0; i <= N; i++) {
            const t = new Date(now + period * 864e5 * i / N);
            const sun = GeoVector(Body.Sun, t, true);
            // Heliocentric position, put round where the Sun is now.
            const h = p.body ? GeoVector(p.body, t, true) : { x: 0, y: 0, z: 0 };
            const v = RotateVector(rot, { x: h.x - sun.x + sunNow.x, y: h.y - sun.y + sunNow.y, z: h.z - sun.z + sunNow.z });
            pts.push(toMesh({ x: v.x * AU_KM, y: v.y * AU_KM, z: v.z * AU_KM }));
          }
          paths.push({
            pts,
            color: p.color,
            key: p.name.toLowerCase(),
            alpha: (i, n) => {
              const d = Math.min(i, n - 1 - i) / ((n - 1) / 2);
              return 0.35 + 0.65 * (1 - d) * (1 - d);
            }
          });
        }
        this.planetPaths = makePathMesh(paths, 1.6, 1, [4e5, 4e6], "planet");
        this.planetPaths.renderOrder = 1;
        this.orbitGroup.add(this.planetPaths);
      }
      this.planetPaths.visible = settings.showOrbits !== false;
    }
    // The Sun at its true direction and size (0.53 degrees), riding with the
    // stars at "infinity". It depth-tests against the Earth and the Moon, so
    // it sets behind the Earth's limb and is covered in a solar eclipse.
    _sun(sky2, settings, camera2) {
      if (!this.sunGroup) {
        const D = STAR_RADIUS_KM * 0.97;
        this._sunDist = D;
        const discKm = 2 * D * Math.tan(0.2665 * Math.PI / 180);
        const mk = (tex, size, opacity, order) => {
          const s = new Sprite(new SpriteMaterial({
            map: tex,
            transparent: true,
            depthWrite: false,
            blending: AdditiveBlending,
            opacity
          }));
          s.scale.setScalar(size);
          s.renderOrder = order;
          return s;
        };
        this.sunGroup = new Group();
        const deg = (a) => 2 * D * Math.tan(a / 2 * Math.PI / 180);
        // Texture radius 0.16 is the photosphere; the rest is a tight glow.
        this.sunDisc = mk(sunDiscTexture(), discKm / 0.32, 1, 4);
        this._sunDisc0 = discKm / 0.32;
        // The bloom a camera sees around something this bright: a strong
        // warm-white core glow a few degrees across...
        this.sunBloom = mk(sunHaloTexture((r) => 1.1 * Math.exp(-r * 9) + 0.25 * Math.exp(-r * 3), [255, 240, 215]), deg(7), 1, 3);
        // ...and a wide, faint scattered glare that falls off like 1/r^2.
        this.sunGlare = mk(sunHaloTexture((r) => 0.4 / (1 + (r * 12) ** 2), [255, 228, 185]), deg(34), 0.8, 2);
        this.sunGroup.add(this.sunGlare, this.sunBloom, this.sunDisc);
        this.group.add(this.sunGroup);
      }
      // Seen from the camera, not from the Earth: out by Jupiter or Pluto the
      // Sun is somewhere else in the sky, and smaller. (The sky sphere rides
      // with the camera, so the group's position is the camera's.)
      const sunW = new Vector3(sky2.sunDir.x, sky2.sunDir.y, sky2.sunDir.z).multiplyScalar(sky2.sunDistKm || AU_KM).sub(this.group.position);
      const sunKm = Math.max(1, sunW.length());
      const local = sunW.applyAxisAngle(new Vector3(0, 1, 0), -this.group.rotation.y).normalize();
      this.sunGroup.position.copy(local).multiplyScalar(this._sunDist);
      // True size: 0.533 degrees at 1 AU (the disc only; the glow stays).
      // Never smaller than about 1.6 screen pixels: past Saturn the true disc
      // is under a pixel and flickered in and out; the Sun is still by far
      // the brightest point in that sky.
      const kmPx = camera2 ? 2 * this._sunDist * Math.tan(camera2.fov * Math.PI / 360) / Math.max(1, VIEW.h || 1) : 0;
      this.sunDisc.scale.setScalar(Math.max(this._sunDisc0 * Math.min(4, AU_KM / sunKm), 1.6 * kmPx / 0.32));
      // Solar filter: warm yellow-orange and less glare, easier on the eyes.
      const filt = settings.sunFilter !== 0;
      if (this._sunFilt !== filt) {
        this._sunFilt = filt;
        this.sunDisc.material.color.setRGB(1, filt ? 0.76 : 1, filt ? 0.36 : 1);
        this.sunBloom.material.color.setRGB(1, filt ? 0.7 : 1, filt ? 0.3 : 1);
        this.sunGlare.material.color.setRGB(1, filt ? 0.72 : 1, filt ? 0.35 : 1);
      }
      // The 3D Sun takes over the disc once the camera heads out to it. The
      // bloom and glare stay, fading only as the Sun grows from 0.4 to 1.6
      // degrees across (from about 0.6 AU in to 0.15 AU): they used to
      // vanish in one frame at the hand-over, mid-flight.
      const b3d = !!(this.sunBody && this.sunBody.visible);
      const angD = 2 * Math.asin(Math.min(1, SUN_R / sunKm)) * 180 / Math.PI;
      const glow = b3d ? 1 - smooth01((angD - 0.4) / 1.2) : 1;
      this.sunBloom.material.opacity = (filt ? 0.7 : 1) * glow;
      this.sunGlare.material.opacity = (filt ? 0.5 : 0.8) * glow;
      this.sunDisc.visible = !b3d;
      this.sunGroup.visible = settings.showSun !== false && (!b3d || glow > 0.01);
    }
    // True sizes (the default): a far-off world is a point of light, like a
    // star, as bright as it would look from where the camera is; its real
    // globe takes over as it grows past a pixel or two. Nothing is drawn
    // bigger than it is, and nothing blinks out in between.
    _dots(sky2, camera2) {
      const list = [];
      const add = (name, pos, R, color, mag, shown) => list.push({ name, pos, R, color, mag, shown });
      for (const b of sky2.bodies) {
        const pb = this.planetBodies && this.planetBodies[b.name];
        const m = b.name === "Moon" ? this.moonBody : null;
        const pos = new Vector3(b.dir.x, b.dir.y, b.dir.z).multiplyScalar(b.distKm || 1e8);
        add(b.name, pos, pb ? pb.cfg.R : 1737, b.color, b.mag + 5 * Math.log10(Math.max(1e-6, pos.distanceTo(camera2.position) / pos.length())), pb ? pb.visible : m && m.mesh.visible);
        b.viewDir = pos.clone().sub(camera2.position).normalize();
        this._globe(b, sky2, pos, true);
      }
      const au = (p) => Math.max(1e-6, p.distanceTo(camera2.position) / AU_KM);
      add("Earth", new Vector3(), 6378, 0x9fc4ff, -3.9 + 5 * Math.log10(au(new Vector3())), true);
      // (Magnitudes from the Earth: 5.7, 7.8 and 14.4 at 19, 29 and 34 AU.)
      for (const [name, mag, d, color] of [["Uranus", 5.7, 19, 0xbfe6ea], ["Neptune", 7.8, 29, 0x9db8f0], ["Pluto", 14.4, 34, 0xd8c8b4]]) {
        const pb = this.planetBodies && this.planetBodies[name];
        if (pb && pb.placed) add(name, pb.pos, pb.cfg.R, color, mag + 5 * Math.log10(au(pb.pos) / d), pb.visible);
      }
      const D = STAR_RADIUS_KM * 0.98, pxRad = pixelAngle(camera2);
      while (this.planets.children.length < list.length) this.planets.add(new Sprite(new SpriteMaterial({ map: this._disc, color: 16777215, transparent: true, depthWrite: false })));
      this.planets.children.forEach((s, i) => {
        const b = list[i];
        if (!b) return void (s.visible = false);
        const v = b.pos.clone().sub(camera2.position), d = Math.max(1, v.length());
        // The point gives way to the globe as its disc grows from 1 to 4 pixels.
        const fade = b.shown ? 1 - smooth01((b.R / d / pxRad - 1) / 3) : 1;
        s.visible = fade > 0.01;
        if (!s.visible) return;
        s.position.copy(v.divideScalar(d).applyAxisAngle(new Vector3(0, 1, 0), -this.group.rotation.y)).multiplyScalar(D);
        s.material.color.set(b.color);
        s.material.opacity = clamp2(1.05 - 0.09 * Math.max(0, b.mag), 0.25, 0.95) * fade;
        s.scale.setScalar(clamp2(6 - 0.6 * b.mag, 3.5, 9) * pxRad * D);
      });
    }
    _planets(sky2, camera2, settings) {
      if (!this.planets) {
        this.planets = new Group();
        this.group.add(this.planets);
        this._disc = discTexture();
      }
      if (camera2 && !(settings && settings.bigPlanets)) return this._dots(sky2, camera2);
      this.planets.children.forEach((s, i) => i >= sky2.bodies.length && (s.visible = false));
      while (this.planets.children.length < sky2.bodies.length) {
        const mat = new SpriteMaterial({
          map: this._disc,
          color: 16777215,
          transparent: true,
          depthWrite: false
        });
        const s = new Sprite(mat);
        this.planets.add(s);
      }
      sky2.bodies.forEach((b, i) => {
        const s = this.planets.children[i];
        // Its direction from the camera, not from the Earth's centre: out by
        // the Sun, the planets sit where their orbits put them.
        const view = new Vector3(b.dir.x, b.dir.y, b.dir.z);
        if (b.distKm && camera2) view.multiplyScalar(b.distKm).sub(camera2.position).normalize();
        b.viewDir = view;
        const local = view.clone();
        local.applyAxisAngle(new Vector3(0, 1, 0), -this.group.rotation.y);
        s.position.copy(local.normalize()).multiplyScalar(STAR_RADIUS_KM * 0.98);
        s.material.color.set(b.color);
        let sz = b.name === "Moon" ? 9e4 : Math.max(18e3, 42e3 / (1 + Math.max(0, b.mag)));
        s.material.opacity = 0.95;
        // Mercury and Venus drawn for real (in focus, or close): no sky globe.
        const pb = this.planetBodies && this.planetBodies[b.name];
        const real = !!(pb && pb.visible);
        const globe = this._globe(b, sky2, local, real);
        if (globe) {
          // The dot becomes a soft glow around the globe.
          sz = globe.r * 2.9;
          s.material.opacity = 0.3;
        }
        s.scale.setScalar(sz);
        // The 3D Moon replaces the sky-dot Moon when it is shown.
        s.visible = !real && !(b.name === "Moon" && this.moonBody && this.moonBody.mesh.visible);
      });
    }
    // Up close on the Sun: NOAA's numbered active regions where they are now,
    // and the live GOES X-ray level under the disc.
    _sunLabels(sunB, camera2, cam, w, h) {
      const view = cam.clone().sub(sunB.pos);
      const dist = view.length();
      // Only when the Sun fills a good part of the view.
      const angR = Math.asin(Math.min(1, SUN_R / dist)) * 180 / Math.PI;
      if (angR < 3) return;
      const place = (world2, html, cls) => {
        const ndc = world2.clone().project(camera2);
        if (ndc.z > 1 || Math.abs(ndc.x) > 0.97 || Math.abs(ndc.y) > 0.97) return;
        const el = document.createElement("div");
        el.className = cls;
        el.innerHTML = html;
        el.style.left = `${(ndc.x * 0.5 + 0.5) * w}px`;
        el.style.top = `${(-ndc.y * 0.5 + 0.5) * h}px`;
        this.labelLayer.appendChild(el);
      };
      const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
      for (const a of sunB.regionsNow()) {
        const d = sunB.worldDir(a.lat, a.lon);
        // Hidden round the far side of the limb, as seen from the camera.
        if (d.dot(view) < 0.15 * dist) continue;
        const r = a.r;
        const probs = [r.c_flare_probability, r.m_flare_probability, r.x_flare_probability];
        const sub = [r.spot_class, probs.some((p) => p > 0) ? `flare C${probs[0]}% M${probs[1]}% X${probs[2]}%` : ""].filter(Boolean).join(" · ");
        place(sunB.pos.clone().addScaledVector(d, SUN_R * 1.015), `AR ${esc(r.region)}${sub ? `<small>${esc(sub)}</small>` : ""}`, "ar-label");
      }
    }
    // A small lit globe for a planet, at its place on the sky, turned to its
    // real axis and spin and lit from the Sun's true direction (so Venus and
    // Mercury show their phases). local: its direction in the sky frame.
    _globe(b, sky2, local, hide) {
      const look = PLANET_LOOK[b.name];
      if (!look || !b.distKm) return null;
      if (hide) {
        const g = this.globes && this.globes[b.name];
        if (g) g.mesh.visible = false;
        if (g && g.ring) g.ring.visible = false;
        return null;
      }
      if (!this.globes) {
        this.globes = {};
        this.globeGroup = new Group();
        this.group.add(this.globeGroup);
      }
      let g = this.globes[b.name];
      if (!g) {
        const mat = new ShaderMaterial({
          uniforms: { uMap: { value: null }, uSun: { value: new Vector3(1, 0, 0) }, uReady: { value: 0 }, logDepthBufFC: { value: 1 } },
          vertexShader: PLANET_VERT,
          fragmentShader: PLANET_FRAG
        });
        materials.push(mat);
        const mesh = new Mesh(makeSphere(64, 32), mat);
        mesh.matrixAutoUpdate = false;
        mesh.frustumCulled = false;
        this.globeGroup.add(mesh);
        g = this.globes[b.name] = { mesh, mat };
        // (Performance pass) A sky globe is a few pixels across: 256 wide.
        textureFromUrl(look.map, 256).then((t) => {
          if (!t) return;
          mat.uniforms.uMap.value = polishTexture(t, true);
          mat.uniforms.uReady.value = 1;
        });
        if (look.ring) {
          const rmat = new ShaderMaterial({
            uniforms: { uRing: { value: null }, uSun: { value: new Vector3() }, uView: { value: new Vector3() }, logDepthBufFC: { value: 1 } },
            vertexShader: RING_VERT,
            fragmentShader: RING_FRAG,
            transparent: true,
            depthWrite: false,
            side: DoubleSide
          });
          materials.push(rmat);
          // Saturn's rings, C ring to the A ring's edge, in Saturn radii.
          const ring = new Mesh(ringGeometry(1.24, 2.33, 160), rmat);
          ring.matrixAutoUpdate = false;
          ring.frustumCulled = false;
          ring.renderOrder = 1;
          this.globeGroup.add(ring);
          g.ring = ring;
          g.rmat = rmat;
          textureFromUrl(look.ring).then((t) => {
            if (!t) return;
            t.colorSpace = NoColorSpace;
            t.wrapS = ClampToEdgeWrapping;
            t.wrapT = ClampToEdgeWrapping;
            t.needsUpdate = true;
            rmat.uniforms.uRing.value = t;
          });
        }
      }
      // Axes into the sky frame (the same one the stars use).
      const rot = Rotation_EQJ_EQD(sky2.date);
      const { pole, prime } = planetAxesEqj(look, sky2.date);
      const X = new Vector3(...toMesh(RotateVector(rot, prime)));
      const Y = new Vector3(...toMesh(RotateVector(rot, pole)));
      X.addScaledVector(Y, -X.dot(Y)).normalize();
      Y.normalize();
      const Z = new Vector3().crossVectors(X, Y);
      const D = STAR_RADIUS_KM * 0.98;
      const r = D * Math.tan(look.deg * Math.PI / 180);
      const P = local.clone().normalize().multiplyScalar(D);
      const m = new Matrix4().set(
        X.x * r, Y.x * r, Z.x * r, P.x,
        X.y * r, Y.y * r, Z.y * r, P.y,
        X.z * r, Y.z * r, Z.z * r, P.z,
        0, 0, 0, 1
      );
      g.mesh.matrix.copy(m);
      g.mesh.matrixWorldNeedsUpdate = true;
      g.mesh.visible = true;
      // Sunlight at the planet, in the world frame.
      const sunW = new Vector3().copy(sky2.sunDir).multiplyScalar(sky2.sunDistKm).addScaledVector(b.dir, -b.distKm).normalize();
      g.mat.uniforms.uSun.value.copy(sunW);
      if (g.ring) {
        g.ring.visible = true;
        g.ring.matrix.copy(m);
        g.ring.matrixWorldNeedsUpdate = true;
        g.rmat.uniforms.uSun.value.copy(sunW);
        g.rmat.uniforms.uView.value.copy(b.viewDir || b.dir).negate();
      }
      return { r };
    }
    // Body and moon labels: placed in tier order (then by size), each one
    // hidden if its box would overlap one already placed. They keep their
    // element from frame to frame, so a label that has to give way (or comes
    // back) fades over 0.3 s instead of blinking.
    _placeTiered(list, camera2, w, h) {
      const L = this.labelLayer;
      const els = L._els;
      const now = performance.now();
      list.sort((a, b) => a.tier - b.tier || b.pri - a.pri);
      const boxes = [];
      const cam = camera2.position;
      const seen = /* @__PURE__ */ new Set();
      for (const c of list) {
        if (seen.has(c.key)) continue;
        const ndc = cam.clone().add(c.dir).project(camera2);
        if (ndc.z > 1 || Math.abs(ndc.x) > 0.98 || Math.abs(ndc.y) > 0.98) continue;
        seen.add(c.key);
        let x = (ndc.x * 0.5 + 0.5) * w, y = (-ndc.y * 0.5 + 0.5) * h;
        let e = els.get(c.key);
        // Beside its spot, joined to it by a thin line (.lead-l, .lead-r in the
        // style sheet: 46 px across, 30 px down).
        const spotX = x, spotY = y;
        if (c.side) {
          x += c.side * ((e && e.mw || 120) / 2 + 46);
          y -= 30;
        }
        // Boxes with HTML (the Sun's region and flare boxes): measured once
        // when their content changes, and gliding to their point with a
        // critically damped spring (~150 ms), snapped to whole pixels.
        if (c.smooth && e && e.shown !== void 0 && e.sx !== void 0) {
          const dtS = Math.min(0.25, Math.max(0, (now - (e.st || now)) / 1e3));
          const om = 27;
          // Exact step of a critically damped spring (stable for any dt).
          const ex = Math.exp(-om * dtS);
          for (const [p, v, tgt] of [["sx", "vx", x], ["sy", "vy", y]]) {
            const x0 = e[p] - tgt, k = e[v] + om * x0;
            e[p] = tgt + (x0 + k * dtS) * ex;
            e[v] = (e[v] - om * k * dtS) * ex;
            if (!Number.isFinite(e[p])) {
              e[p] = tgt;
              e[v] = 0;
            }
          }
          e.st = now;
          x = Math.round(e.sx);
          y = Math.round(e.sy);
        } else if (c.smooth) {
          x = Math.round(x);
          y = Math.round(y);
        }
        const small = c.cls.indexOf("minor-label") >= 0;
        const bw = c.html ? e && e.mw || 120 : c.text.length * (small ? 6.2 : 6.8) + 6, bh = c.html ? e && e.mh || 36 : small ? 13 : 15;
        const box = c.center ? [x - bw / 2, y - bh / 2, x + bw / 2, y + bh / 2] : [x + 4, y - bh / 2, x + 10 + bw, y + bh / 2];
        // The point itself (a planet or moon dot) also keeps its spot clear.
        const dot = c.side ? [spotX - 4, spotY - 4, spotX + 4, spotY + 4] : [x - 4, y - 4, x + 4, y + 4];
        const hit = (q) => boxes.some((r) => q[0] < r[2] && q[2] > r[0] && q[1] < r[3] && q[3] > r[1]);
        const show = !hit(box) && !(typeof HudRects !== "undefined" && HudRects.hits(box, L));
        if (show) boxes.push(box, dot);
        if (!e) {
          const el = document.createElement("div");
          el.style.transition = "opacity 0.3s linear";
          el.style.opacity = "0";
          L._fade.appendChild(el);
          e = { el, shown: false };
          els.set(c.key, e);
          // Start from transparent, so a new label fades in too.
          void el.offsetWidth;
        }
        const cls = c.side ? c.cls + (c.side < 0 ? " lead-l" : " lead-r") : c.cls;
        if (e.cls !== cls) e.el.className = e.cls = cls;
        if (c.html) {
          if (e.html !== c.html) {
            e.el.innerHTML = e.html = c.html;
            e.mw = e.el.offsetWidth || 120;
            e.mh = e.el.offsetHeight || 36;
          }
          if (e.sx === void 0) {
            e.sx = x;
            e.sy = y;
            e.vx = e.vy = 0;
            e.st = now;
          }
        } else if (e.text !== c.text || e.lang !== I18N.lang) {
          // Names in the chosen language here (js/core/i18n.js): the label
          // layer is data-noi18n, so the page translator never rescans it.
          e.text = c.text;
          e.lang = I18N.lang;
          e.el.textContent = tx(c.text);
        }
        if (e.left !== x) e.el.style.left = `${e.left = x}px`;
        if (e.top !== y) e.el.style.top = `${e.top = y}px`;
        if (show !== e.shown) {
          e.shown = show;
          e.el.style.opacity = show ? "" : "0";
        }
        e.at = now;
      }
      // Gone from view (behind a planet, off screen, out of its tier): fade,
      // then drop the element.
      for (const [k, e] of els) {
        if (e.at === now) continue;
        if (e.shown) {
          e.shown = false;
          e.el.style.opacity = "0";
        }
        if (now - e.at > 500) {
          e.el.remove();
          els.delete(k);
        }
      }
    }
    _labels(settings, camera2) {
      if (!this.labelLayer) return;
      // Everything is rebuilt each frame except the body and moon labels,
      // which live in their own layer so they can fade in and out.
      const L = this.labelLayer;
      if (!L._fade) {
        L._fade = document.createElement("div");
        L._els = /* @__PURE__ */ new Map();
      }
      // (Performance pass) Everything appended to the layer this frame goes
      // into a spare one; commitLabels() swaps it in after the frame only
      // when a label changed by a pixel or more, so an unchanged frame
      // touches no page layout.
      if (!L._next) {
        L._next = document.createElement("div");
        const add = Node.prototype.appendChild;
        add.call(L, L._fade);
        L.appendChild = (el) => (el === L._fade ? el : add.call(L._next, el));
        labelLayers.add(L);
      }
      L._next.textContent = "";
      const tiered = [];
      const w = VIEW.w;
      const h = VIEW.h;
      const cam = camera2.position;
      const moonB = this.moonBody && this.moonBody.mesh.visible ? this.moonBody : null;
      // Bodies that can hide a label: the Earth, and the 3D Moon when shown.
      const blockers = [{ c: new Vector3(), r: 6378 }];
      if (moonB) blockers.push({ c: moonB.pos, r: moonB.radius || MOON_R });
      const sunB = this.sunBody && this.sunBody.visible ? this.sunBody : null;
      if (sunB) blockers.push({ c: sunB.pos, r: SUN_R });
      const realPlanets = {};
      for (const pb of Object.values(this.planetBodies || {})) {
        if (!pb.visible) continue;
        const blk = { c: pb.pos, r: pb.radius };
        blockers.push(blk);
        realPlanets[pb.cfg.name] = blk;
      }
      for (const b of blockers) {
        b.to = b.c.clone().sub(cam);
        b.ang = Math.asin(Math.min(0.999, b.r / Math.max(b.r, b.to.length())));
      }
      const hidden = (dir, edge, skip) => blockers.some((b) => b !== skip && b.to.angleTo(dir) < b.ang + edge);
      const spin = skyGast(this);
      const yAxis = new Vector3(0, 1, 0);
      const put = (dir, text, cls) => {
        const world2 = cam.clone().add(dir);
        const ndc = world2.project(camera2);
        if (ndc.z > 1 || Math.abs(ndc.x) > 0.98 || Math.abs(ndc.y) > 0.98) return false;
        // Never under the clock, the event list or another panel.
        const px = (ndc.x * 0.5 + 0.5) * w, py = (-ndc.y * 0.5 + 0.5) * h;
        if (typeof HudRects !== "undefined" && HudRects.hits([px, py - 8, px + text.length * 7, py + 8], this.labelLayer)) return false;
        const el = document.createElement("div");
        el.className = cls;
        el.textContent = text;
        el.style.left = `${(ndc.x * 0.5 + 0.5) * w}px`;
        el.style.top = `${(-ndc.y * 0.5 + 0.5) * h}px`;
        this.labelLayer.appendChild(el);
        return el;
      };
      // Sky positions are directions at "infinity"; the star group rides with
      // the camera, so an offset from the camera is all a label needs.
      const skyDir = (p) => new Vector3(p.x, p.y, p.z).applyAxisAngle(yAxis, spin);
      if (this.lines.visible && settings.showConstellationNames !== false && this.conNames) {
        const nameOf = conNameFn(this.catalog.constellationNames, settings.constellationLang);
        for (const c of this.conNames) {
          const dir = skyDir(c);
          if (!hidden(dir, 0.03)) put(dir, nameOf(c.name), "con-label");
        }
      }
      // At Webb or Hubble: where the photo in its panel was taken.
      const shot = typeof webbSkyMark === "function" ? webbSkyMark(LINES.hiKey) : null;
      if (shot) {
        const dir = this.j2000Dir(shot.pos[0], shot.pos[1]);
        const el = dir && !hidden(dir, 0) && put(dir, shot.title, "obj-label webb-spot");
        if (el) el.setAttribute("data-noi18n", "");
      }
      if (settings.showSkyLabels !== false) {
        const col = skyLangCol(settings.constellationLang);
        if (this.objects) {
          for (const o of this.objects) {
            const dir = skyDir(o);
            if (!hidden(dir, 0.02)) put(dir, o.names[col] || o.names[0], "obj-label");
          }
        }
        if (this.planets && this._bodyList) {
          this._bodyList.forEach((b, i) => {
            const names = BODY_NAMES[b.name];
            const text = names ? names[col] || names[0] : b.name;
            if (b.name === "Moon" && moonB) {
              // Label the real Moon unless it already fills the view, or sits
              // so close to a far-off Earth (seen from the Sun) that the two
              // are one point: then that point is labelled Earth.
              const blk = blockers[1];
              const nearEarth = blockers[0].ang < 0.04 && blk.to.angleTo(blockers[0].to) < 0.6 * Math.PI / 180;
              if (blk.ang < 0.04 && !nearEarth && !hidden(blk.to, 0.0, blk)) tiered.push({ key: "Moon", dir: blk.to, text, cls: "body-label", tier: 1, pri: 1e9 });
              return;
            }
            const rp = realPlanets[b.name];
            if (rp) {
              // Mercury or Venus drawn for real: named until it fills the view.
              if (rp.ang < 0.04 && !hidden(rp.to, 0.0, rp)) tiered.push({ key: b.name, dir: rp.to, text, cls: "body-label", tier: 1, pri: 2e9 });
              return;
            }
            const s = this.planets.children[i];
            if (!s) return;
            const dir = s.getWorldPosition(new Vector3()).sub(cam);
            if (!hidden(dir, 0.01)) tiered.push({ key: b.name, dir, text, cls: "body-label", tier: 1, pri: 2e9 });
          });
        }
        // Moons, by label tier: tier 1 (the big moons) whenever they are
        // small in the view; tier 2 once in their planet's system; tier 3
        // only close in. Where labels collide, the lower tier gives way.
        const tierShown = (tier, parent, pos) => {
          if (tier <= 1) return true;
          if (!parent) return true;
          const dp = cam.distanceTo(parent.pos);
          if (tier === 2) return dp < 2.5e7;
          return dp < 3.2e5 || (pos && cam.distanceTo(pos) < 2e4);
        };
        for (const pb of Object.values(this.planetBodies || {})) {
          if (!pb.cfg.parent) continue;
          const rp = realPlanets[pb.cfg.name];
          const tier = pb.cfg.tier || 1;
          if (rp && rp.ang < 0.04 && !hidden(rp.to, 0.0, rp) && tierShown(tier, pb.parentBody, pb.pos)) {
            tiered.push({ key: pb.cfg.key, dir: rp.to, text: pb.cfg.name, cls: tier === 1 ? "body-label" : "body-label minor-label", tier, pri: pb.cfg.R });
          }
        }
        // Jupiter's and Saturn's smaller moons, shown as points.
        for (const mm of [this.minorMoons, this.outerMoons, ...(this.outerMoonsMore || [])]) {
          if (!mm || !mm.shown) continue;
          mm.list.forEach((m, i) => {
            const dir = mm.world[i].clone().sub(cam);
            if (!mm.labelOn(m, cam)) return;
            if (!hidden(dir, 0.0)) tiered.push({ key: `${mm.key}:${m.name}`, dir, text: m.name, cls: "body-label minor-label", tier: m.tier || 3, pri: m.size || 1 });
          });
        }
        // The Earth, once it is small in the view (out by the Sun, or far
        // past the Moon): a marker and its name.
        if (blockers[0].ang < 0.04 && !hidden(blockers[0].to, 0.0, blockers[0])) {
          tiered.push({ key: "Earth", dir: blockers[0].to, text: BODY_NAMES.Earth[col] || "Earth", cls: "body-label earth-label", tier: 1, pri: 3e9 });
        }
        if (this.sunGroup && this.sunGroup.visible) {
          const dir = this.sunGroup.getWorldPosition(new Vector3()).sub(cam);
          if (!hidden(dir, 0.01)) tiered.push({ key: "Sun", dir, text: BODY_NAMES.Sun[col] || "Sun", cls: "body-label", tier: 1, pri: 4e9 });
        }
      }
      // Active-region labels and flare boxes, steady (saturn-src/80-sun.js).
      if (sunB && typeof SunX !== "undefined") SunX.labels(sunB, camera2, tiered);
      // Volcano names on the Earth and Io (saturn-src/95-planet-extras.js).
      if (typeof PlanetX !== "undefined" && PlanetX.S && settings.showSkyLabels !== false) PlanetX.labels(this, camera2, tiered);
      // The parts of a magnetic field, while it is shown (js/bodies/magnetic.js).
      if (typeof FieldLabels !== "undefined" && settings.showFields && settings.showSkyLabels !== false) FieldLabels.labels(camera2, tiered, w, h, this.labelLayer);
      this._placeTiered(tiered, camera2, w, h);
      if (!settings.showStarLabels || !this.named) return;
      let shown = 0;
      for (const star of this.named) {
        if (shown >= 18) break;
        const dir = skyDir(star);
        if (hidden(dir, 0.02)) continue;
        if (put(dir, star.name, "star-label")) shown += 1;
      }
    }
  };
  // Notable naked-eye or binocular deep-sky objects: J2000 RA/Dec in degrees,
  // then names in en es fr de pt it zh ja ru.
  let SKY_OBJECTS = [
    [10.68, 41.27, "Andromeda Galaxy", "Galaxia de Andrómeda", "Galaxie d'Andromède", "Andromedagalaxie", "Galáxia de Andrômeda", "Galassia di Andromeda", "仙女座星系", "アンドロメダ銀河", "Галактика Андромеды"],
    [83.82, -5.39, "Orion Nebula", "Nebulosa de Orión", "Nébuleuse d'Orion", "Orionnebel", "Nebulosa de Órion", "Nebulosa di Orione", "猎户座大星云", "オリオン大星雲", "Туманность Ориона"],
    [56.85, 24.12, "Pleiades", "Pléyades", "Pléiades", "Plejaden", "Plêiades", "Pleiadi", "昴星团", "すばる", "Плеяды"],
    [80.89, -69.76, "Large Magellanic Cloud", "Gran Nube de Magallanes", "Grand Nuage de Magellan", "Große Magellansche Wolke", "Grande Nuvem de Magalhães", "Grande Nube di Magellano", "大麦哲伦云", "大マゼラン雲", "Большое Магелланово Облако"],
    [13.19, -72.83, "Small Magellanic Cloud", "Pequeña Nube de Magallanes", "Petit Nuage de Magellan", "Kleine Magellansche Wolke", "Pequena Nuvem de Magalhães", "Piccola Nube di Magellano", "小麦哲伦云", "小マゼラン雲", "Малое Магелланово Облако"],
    [266.42, -29.01, "Galactic Center", "Centro Galáctico", "Centre galactique", "Galaktisches Zentrum", "Centro Galáctico", "Centro galattico", "银河系中心", "銀河系中心", "Центр Галактики"],
    [201.7, -47.48, "Omega Centauri", "Omega Centauri", "Oméga du Centaure", "Omega Centauri", "Omega Centauri", "Omega Centauri", "半人马座ω星团", "オメガ星団", "Омега Центавра"],
    [130.1, 19.67, "Beehive Cluster", "Cúmulo del Pesebre", "Amas de la Ruche", "Praesepe", "Aglomerado do Presépio", "Ammasso del Presepe", "蜂巢星团", "プレセペ星団", "Ясли"],
    [23.46, 30.66, "Triangulum Galaxy", "Galaxia del Triángulo", "Galaxie du Triangle", "Dreiecksgalaxie", "Galáxia do Triângulo", "Galassia del Triangolo", "三角座星系", "さんかく座銀河", "Галактика Треугольника"],
    [250.42, 36.46, "Hercules Cluster", "Cúmulo de Hércules", "Amas d'Hercule", "Herkuleshaufen", "Aglomerado de Hércules", "Ammasso di Ercole", "武仙座球状星团", "ヘルクレス座球状星団", "Скопление в Геркулесе"],
    [161.26, -59.87, "Carina Nebula", "Nebulosa de la Quilla", "Nébuleuse de la Carène", "Carinanebel", "Nebulosa de Carina", "Nebulosa della Carena", "船底座星云", "イータカリーナ星雲", "Туманность Киля"],
    [35.0, 57.13, "Double Cluster", "Cúmulo Doble", "Double amas de Persée", "h und χ Persei", "Duplo Aglomerado", "Doppio Ammasso di Perseo", "英仙座双星团", "ペルセウス座二重星団", "Двойное скопление Персея"]
  ];
  // Moon and planets in the same language order.
  let BODY_NAMES = {
    Sun: ["Sun", "Sol", "Soleil", "Sonne", "Sol", "Sole", "太阳", "太陽", "Солнце"],
    Moon: ["Moon", "Luna", "Lune", "Mond", "Lua", "Luna", "月球", "月", "Луна"],
    Earth: ["Earth", "Tierra", "Terre", "Erde", "Terra", "Terra", "地球", "地球", "Земля"],
    Mercury: ["Mercury", "Mercurio", "Mercure", "Merkur", "Mercúrio", "Mercurio", "水星", "水星", "Меркурий"],
    Venus: ["Venus", "Venus", "Vénus", "Venus", "Vênus", "Venere", "金星", "金星", "Венера"],
    Mars: ["Mars", "Marte", "Mars", "Mars", "Marte", "Marte", "火星", "火星", "Марс"],
    Jupiter: ["Jupiter", "Júpiter", "Jupiter", "Jupiter", "Júpiter", "Giove", "木星", "木星", "Юпитер"],
    Saturn: ["Saturn", "Saturno", "Saturne", "Saturn", "Saturno", "Saturno", "土星", "土星", "Сатурн"]
  };
  // Language column (0 = English) for planet and object names. Latin falls
  // back to English, since these have no Latin form in common use.
  let skyLangCol = function skyLangCol(setting) {
    if (setting >= 2) return setting - 2;
    if (!setting) {
      const sys = String(navigator.language || "").slice(0, 2).toLowerCase();
      const i = CON_LANG_CODES.indexOf(sys);
      return i < 0 ? 0 : i;
    }
    return 0;
  };
  // Constellation name lookup. Setting: 0 automatic, 1 Latin, 2.. index into
  // the table's languages (en es fr de pt it zh ja ru).
  let CON_LANG_CODES = ["en", "es", "fr", "de", "pt", "it", "zh", "ja", "ru"];
  let conNameCache = { key: null, fn: null };
  let conNameFn = function conNameFn(table, setting) {
    let code = null;
    if (setting >= 2) code = CON_LANG_CODES[setting - 2];
    else if (!setting) {
      // Automatic: the system language if we have it, otherwise Latin, which
      // is what English-language star charts use too.
      const sys = String(navigator.language || "").slice(0, 2).toLowerCase();
      if (sys !== "en" && CON_LANG_CODES.includes(sys)) code = sys;
    }
    const key = code || "la";
    if (conNameCache.key === key) return conNameCache.fn;
    const col = table && code ? table.langs.indexOf(code) : -1;
    const fn = col < 0 ? (n) => n : (n) => (table.names[n] && table.names[n][col]) || n;
    conNameCache.key = key;
    conNameCache.fn = fn;
    return fn;
  };
  let skyGast = function skyGast(sky2) {
    return sky2.group.rotation.y;
  };
  // Photosphere with limb darkening (u = 0.6), then a fast-falling inner glow.
  let sunDiscTexture = function sunDiscTexture() {
    const N = 256;
    const c = document.createElement("canvas");
    c.width = N;
    c.height = N;
    const g = c.getContext("2d");
    const img = g.createImageData(N, N);
    const R = 0.16;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const dx = (x + 0.5) / N * 2 - 1;
        const dy = (y + 0.5) / N * 2 - 1;
        const r = Math.hypot(dx, dy);
        let rr, gg, bb, a;
        if (r < R) {
          // Seen from space the disc is near white and blinding; only a
          // slight warm darkening at the very rim survives the glare.
          const mu = Math.sqrt(1 - (r / R) ** 2);
          const limb = 1 - 0.6 * (1 - mu);
          rr = 1;
          gg = 0.99 - 0.08 * (1 - limb);
          bb = 0.96 - 0.22 * (1 - limb);
          a = 1;
          // Antialias the rim.
          a *= Math.min(1, (R - r) * N * 0.5 + 0.5);
        } else {
          const t = (r - R) / (1 - R);
          rr = 1;
          gg = 0.95;
          bb = 0.86;
          a = 0.95 * Math.exp(-t * 7) + 0.25 * Math.exp(-t * 2.5) * (1 - t);
        }
        if (r < R + 1.5 / N && r >= R) a = Math.max(a, 0.5);
        const i = (y * N + x) * 4;
        img.data[i] = rr * 255;
        img.data[i + 1] = gg * 255;
        img.data[i + 2] = bb * 255;
        img.data[i + 3] = Math.max(0, Math.min(1, a)) * 255;
      }
    }
    g.putImageData(img, 0, 0);
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    return tex;
  };
  // A round halo; profile(r) gives the strength at r (0 centre, 1 edge). It
  // fades smoothly to nothing at the edge so no square shows.
  let sunHaloTexture = function sunHaloTexture(profile, rgb) {
    const N = 256;
    const c = document.createElement("canvas");
    c.width = N;
    c.height = N;
    const g = c.getContext("2d");
    const img = g.createImageData(N, N);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const r = Math.hypot((x + 0.5) / N * 2 - 1, (y + 0.5) / N * 2 - 1);
        const edge = r >= 1 ? 0 : (1 - r * r) ** 2;
        const a = Math.max(0, Math.min(1, profile(r) * edge));
        const i = (y * N + x) * 4;
        img.data[i] = rgb[0];
        img.data[i + 1] = rgb[1];
        img.data[i + 2] = rgb[2];
        // Dither so the faint outer glare doesn't band into rings.
        img.data[i + 3] = Math.max(0, Math.min(255, Math.floor(a * 255 + Math.random())));
      }
    }
    g.putImageData(img, 0, 0);
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    return tex;
  };
  let discTexture = function discTexture() {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 64;
    const g = c.getContext("2d");
    const grd = g.createRadialGradient(32, 32, 4, 32, 32, 30);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(0.45, "rgba(255,255,255,0.85)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    const tex = new CanvasTexture(c);
    return tex;
  };
  let hash = function hash(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

