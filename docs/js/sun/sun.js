  // src/scene/sun.js
  // The Sun up close, from live NOAA SWPC data (public domain, CORS *):
  // GOES-19 SUVI ultraviolet images (every 4 min, 1280 px), SDO HMI visible
  // light (sunspots, 512 px), the active-region list and GOES X-ray flux.
  // These are images taken from Earth, so each is projected onto the Sun
  // along the Sun-Earth line: the side facing us looks exactly as observed,
  // and the camera keeps to that side (nobody photographs the far side).
  let SUN_R = 695700;
  let SWPC = "https://services.swpc.noaa.gov";
  // A 360-degree map of the Sun, rebuilt daily from NASA SDO images by the
  // sun-map project (GitHub Actions, published on GitHub Pages with CORS):
  // the far side from the last 27 days, turned forward with the Sun's
  // differential rotation. ?sunmap=<url> points elsewhere, for tests.
  let SUN_MAP = new URLSearchParams(location.search).get("sunmap") || "https://duceowen.github.io/sun-map/";
  // Map product for each imagery layer (SUN_VIEWS layer).
  let SUN_MAP_PRODUCTS = ["HMIIF", "0304", "0171", "0131"];
  // [product, label, kind]
  let SUN_LAYERS = {
    hmi: ["sdo-hmii", "SDO HMI visible light", "hmi"],
    s304: ["suvi-primary-304", "GOES-19 SUVI 304 Å", "suvi"],
    s171: ["suvi-primary-171", "GOES-19 SUVI 171 Å", "suvi"],
    s131: ["suvi-primary-131", "GOES-19 SUVI 131 Å", "suvi"]
  };
  // What each "Sun imagery" choice needs: [disc layer, limb layer, flare layer]
  // The views the Sun button steps through: imagery layer and filter.
  // hv: the Helioviewer source id of the SDO disc view (saturn-src/80-sun.js);
  // mag: the magnetic-field view (HMI magnetogram + PFSS field lines).
  let SUN_VIEWS = [
    { layer: 0, filter: 1, label: "Solar filter" },
    { layer: 0, filter: 0, label: "Visible light", hv: 18 },
    { layer: 1, filter: 0, label: "Ultraviolet 304 Å", hv: 13 },
    { layer: 2, filter: 0, label: "Extreme UV 171 Å", hv: 10 },
    { layer: 3, filter: 0, label: "Extreme UV 131 Å (flares)", hv: 9 },
    { layer: 0, filter: 0, label: "Magnetic field", hv: 19, mag: true }
  ];
  // The tour steps through the first five, as it always has.
  let SUN_TOUR_VIEWS = 5;
  // The plain Sun in visible light, with no SDO disc: how it looks from
  // anywhere but up close at the Sun.
  let SUN_PLAIN = { layer: 0, filter: 0, label: "Visible light" };
  // Within this distance of the Sun the chosen view (solar filter, UV...)
  // applies; farther out, while flying, and while the tour has the camera,
  // the Sun shows as the normal Sun, so it matches the light on the planets.
  // The user's choice itself (settings.sunView) is never changed, so it is
  // back as soon as the camera is at the Sun in their hands.
  let SUN_VIEW_KM = 3e7;
  let sunViewFor = function sunViewFor(settings, rig2, camera2, sunPos) {
    if (rig2 && rig2.guided && rig2.body === "sun" && rig2.tourSun != null) return SUN_VIEWS[rig2.tourSun];
    if (!rig2 || rig2.body !== "sun" || rig2.fly || rig2.guided || rig2.shot || rig2.tourHold && settings.tour) return SUN_PLAIN;
    if (camera2 && sunPos && camera2.position.distanceTo(sunPos) > SUN_VIEW_KM) return SUN_PLAIN;
    return SUN_VIEWS[settings.sunView | 0] || SUN_VIEWS[0];
  };
  let SUN_MODES = [
    ["hmi", "s304", "s131"],
    ["s304", "s304", null],
    ["s171", "s171", null],
    ["s131", "s131", null]
  ];
  let SUN_VERT = (
    /* glsl */
    `
attribute vec2 latlon;
varying vec3 vDir;
varying vec3 vWp;
${LOG_VERT}
void main() {
  vDir = vec3(cos(latlon.x) * cos(latlon.y), sin(latlon.x), -cos(latlon.x) * sin(latlon.y));
  vWp = (modelMatrix * vec4(vDir, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vDir, 1.0);
  logVert();
}
`
  );
  let SUN_COMMON = (
    /* glsl */
    `
uniform sampler2D uA;
uniform sampler2D uB;
uniform sampler2D uC;
uniform vec3 uGA;
uniform vec3 uGB;
uniform vec3 uGC;
uniform float uHasA;
uniform float uHasB;
uniform float uHasC;
uniform float uMode;
uniform float uGain;
uniform float uFilter;
uniform vec3 uE;
uniform vec3 uN;
uniform vec3 uRt;
uniform vec2 uSzA;
uniform vec2 uSzB;
uniform float uDetail;
// 1: the 3D Sun shows; 0: the SDO disc has taken over (saturn-src/80-sun.js).
uniform float uShow;
// Up to three flares: world direction + brightness, and the patch size (rad).
uniform vec4 uFl[3];
uniform vec4 uFlS[3];
// Catmull-Rom (bicubic) sampling in 9 bilinear taps: noticeably sharper than
// plain bilinear when the Sun's images are blown up close.
vec3 texCR(sampler2D tex, vec2 uv, vec2 size) {
  vec2 sp = uv * size;
  vec2 t1 = floor(sp - 0.5) + 0.5;
  vec2 f = sp - t1;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 p0 = (t1 - 1.0) / size;
  vec2 p3 = (t1 + 2.0) / size;
  vec2 p12 = (t1 + w2 / w12) / size;
  vec3 r = texture2D(tex, vec2(p0.x, p0.y)).rgb * w0.x * w0.y
    + texture2D(tex, vec2(p12.x, p0.y)).rgb * w12.x * w0.y
    + texture2D(tex, vec2(p3.x, p0.y)).rgb * w3.x * w0.y
    + texture2D(tex, vec2(p0.x, p12.y)).rgb * w0.x * w12.y
    + texture2D(tex, vec2(p12.x, p12.y)).rgb * w12.x * w12.y
    + texture2D(tex, vec2(p3.x, p12.y)).rgb * w3.x * w12.y
    + texture2D(tex, vec2(p0.x, p3.y)).rgb * w0.x * w3.y
    + texture2D(tex, vec2(p12.x, p3.y)).rgb * w12.x * w3.y
    + texture2D(tex, vec2(p3.x, p3.y)).rgb * w3.x * w3.y;
  return max(r, 0.0);
}
// Granulation: bright cells with dark lanes between (cellular noise).
vec3 h33(vec3 p) { return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5453); }
float granCells(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  float f1 = 8.0, f2 = 8.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 o = vec3(float(x), float(y), float(z));
    vec3 q = o + h33(i + o) - f;
    float d = dot(q, q);
    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
  }
  return smoothstep(0.0, 0.35, sqrt(f2) - sqrt(f1));
}
// Value noise for the photosphere's granulation, where no image reaches.
float sh3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float sn3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(sh3(i), sh3(i + vec3(1, 0, 0)), f.x), mix(sh3(i + vec3(0, 1, 0)), sh3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(sh3(i + vec3(0, 0, 1)), sh3(i + vec3(1, 0, 1)), f.x), mix(sh3(i + vec3(0, 1, 1)), sh3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// Image position of a point (in solar radii from the centre, as seen from
// Earth): x toward solar west (right), y toward solar north (up).
vec2 imgUv(vec2 xy, vec3 g) { return g.xy + xy * g.z; }
// The 360-degree map (see SUN_MAP): Stonyhurst lat/lon at the map's time,
// longitude -180 (left) to 180, positive west. uRotT turns a world direction
// into the Sun's local frame (x toward Earth, y north, z = -west).
uniform sampler2D uMap;
uniform float uHasMap;
uniform float uMapDt;
uniform float uMapQuiet;
uniform vec2 uSzM;
uniform mat3 uRotT;
uniform sampler2D uLut;
uniform float uHasLut;
uniform float uLutMed;
// Brightness relative to the quiet Sun from the map, and w, how far to
// trust it (none without a map, fading out toward the poles, which SDO sees
// only edge-on).
float sunMap(vec3 p, out float w) {
  vec3 l = uRotT * p;
  float lat = asin(clamp(l.y, -1.0, 1.0));
  float lon = atan(-l.z, l.x);
  // Turn back to the map's time with the Sun's differential rotation.
  float s2 = sin(lat);
  s2 *= s2;
  lon -= radians(14.713 - 2.396 * s2 - 1.787 * s2 * s2 - 0.9856) * uMapDt;
  float u = lon / 6.2831853 + 0.5;
  // The map wraps at the back: of two ways of wrapping, use the one that
  // is continuous here, so the texture lookup leaves no seam.
  float u1 = fract(u);
  float u2 = fract(u + 0.5) - 0.5;
  u = fwidth(u1) <= fwidth(u2) + 1e-6 ? u1 : u2;
  w = uHasMap * (1.0 - smoothstep(1.05, 1.31, abs(lat)));
  vec2 uv = vec2(u, lat / 3.14159265 + 0.5);
  float v = texCR(uMap, uv, uSzM).r;
  // The map is the newest image over the front (to about 70-90 degrees from
  // its centre, eased by the limb) and older images behind: where the two
  // meet, the sharp image stops against the softer archive. Feather that
  // edge with a blurred lookup (a few degrees wide).
  float z = cos(lat) * cos(lon);
  float seam = (1.0 - smoothstep(0.0, 0.11, abs(z - 0.16))) * step(0.0, z + 0.1);
  if (seam > 0.0) {
    float b = 0.0;
    for (int i = -2; i <= 2; i++) b += textureLod(uMap, uv + vec2(float(i) * 3.0 / uSzM.x, 0.0), 2.5).r;
    v = mix(v, b / 5.0, 0.8 * seam);
  }
  return v / uMapQuiet;
}
// The map blurred to about the live photo's sharpness.
float sunMapSoft(vec3 p) {
  vec3 l = uRotT * p;
  float lat = asin(clamp(l.y, -1.0, 1.0));
  float s2 = sin(lat);
  s2 *= s2;
  float lon = atan(-l.z, l.x) - radians(14.713 - 2.396 * s2 - 1.787 * s2 * s2 - 0.9856) * uMapDt;
  return textureLod(uMap, vec2(lon / 6.2831853 + 0.5, lat / 3.14159265 + 0.5), 2.0).r / uMapQuiet;
}
`
  );
  let SUN_FRAG = (
    /* glsl */
    `
${SUN_COMMON}
uniform vec4 uSpots[24];
// The time-lapse (js/sun/sunx.js) laid on the globe as the Earth sees it, so
// it turns with the Sun: two frames and their mix, uVF the disc's radius /
// half the picture, uVOn how far it is in, uVEdge where it hands over to the
// 360-degree map (cosine of the angle from the Earth's side). uVKind: 0
// ultraviolet, 1 visible light (a grey photo), 2 the magnetogram.
uniform sampler2D uVA;
uniform sampler2D uVB;
uniform float uVMix;
uniform float uVF;
uniform float uVOn;
uniform vec2 uVEdge;
uniform float uVKind;
// GONG's magnetic map of the whole Sun (Carrington longitude across, from 0),
// uMagL0: the longitude facing the Earth now; uMagQ: the photos' neutral grey.
uniform sampler2D uMag;
uniform float uHasMag;
uniform float uMagL0;
uniform float uMagQ;
varying vec3 vDir;
varying vec3 vWp;
${LOG_FRAG}
// Simulated active regions, for the side no spacecraft sees: each is a
// direction from the Sun's centre and a penumbra radius (radians). spot
// multiplies the brightness (umbra and penumbra); act is 0-1 activity
// around it (faculae in visible light, bright plasma in the ultraviolet).
void fakeActivity(vec3 p, out float spot, out float act, out float act2) {
  spot = 1.0;
  act = 0.0;
  act2 = 0.0;
  for (int i = 0; i < 24; i++) {
    vec4 s = uSpots[i];
    if (s.w <= 0.0) continue;
    float c = dot(p, s.xyz);
    if (c < 0.9) continue;
    float a = acos(min(c, 1.0));
    float w = s.w;
    // Ragged edges and the penumbra's radial filaments.
    float n = 0.25 * sn3(p * 2200.0) + 0.2 * sn3(p * 600.0);
    float pen = 1.0 - smoothstep(w * (0.78 + 0.3 * n), w * (1.0 + 0.3 * n), a);
    float umb = 1.0 - smoothstep(w * 0.3, w * 0.45, a + n * w * 0.12);
    spot *= 1.0 - pen * (0.32 + 0.1 * sn3(p * 3200.0));
    spot *= 1.0 - umb * 0.64;
    act = max(act, 1.0 - smoothstep(w * 2.0, w * 6.5, a));
    // In the ultraviolet an active region's hot loops spread far wider.
    act2 = max(act2, 1.0 - smoothstep(w * 2.0, w * 13.0, a));
  }
}
vec3 filmAt(vec2 xy) {
  vec2 t = 0.5 + vec2(xy.x, -xy.y) * uVF * 0.5;
  vec3 a = texCR(uVA, t, vec2(1024.0));
  return uVMix > 0.0 ? mix(a, texCR(uVB, t, vec2(1024.0)), uVMix) : a;
}
// The film's brightness at the disc centre: four samples 0.2 radii out, so
// one sunspot can't skew it.
float filmMid() {
  float o = 0.1 * uVF;
  return 0.25 * (texture2D(uVA, vec2(0.5 + o, 0.5)).r + texture2D(uVA, vec2(0.5 - o, 0.5)).r + texture2D(uVA, vec2(0.5, 0.5 + o)).r + texture2D(uVA, vec2(0.5, 0.5 - o)).r);
}
void main() {
  vec3 p = normalize(vDir);
  float mu = dot(p, uE);
  vec2 xy = vec2(dot(p, uRt), dot(p, uN));
  vec3 V = normalize(cameraPosition - vWp);
  float muc = max(dot(p, V), 0.0);
  bool img = uHasA > 0.5 && mu > 0.0;
  // How far the real images are used: they show the Earth-facing side,
  // sharpest face-on. Elsewhere the simulated activity takes over.
  float obs = img ? smoothstep(0.3, 0.6, mu) : 0.0;
  float vw = mu > 0.0 ? uVOn * smoothstep(uVEdge.x, uVEdge.y, mu) : 0.0;
  float spot, act, act2;
  fakeActivity(p, spot, act, act2);
  // The real 360-degree map, where there is one, replaces the simulated
  // regions: mapI is its brightness relative to the quiet Sun.
  float mw;
  float mv = sunMap(p, mw);
  spot = mix(spot, 1.0, mw);
  act *= 1.0 - mw;
  act2 *= 1.0 - mw;
  spot = mix(spot, 1.0, obs);
  act *= 1.0 - obs;
  vec3 col;
  if (uMode < 0.5) {
    // Visible light. A sharp photosphere everywhere: limb darkening as seen
    // from the camera, granulation (only a shimmer from afar, cells close
    // up), and faculae, bright toward the limb around active regions.
    float m1 = 1.0 - muc;
    float I = 1.0 - 0.47 * m1 - 0.23 * m1 * m1;
    // Granulation only where its cells are wider than a pixel or two: smaller
    // ones would turn into static.
    float cellPx = 1.0 / max(length(fwidth(p)) * 700.0, 1e-4);
    float gran = smoothstep(1.6, 5.0, cellPx);
    I *= mix(1.0, 0.86 + 0.2 * granCells(p * 700.0) * (0.8 + 0.2 * sn3(p * 90.0)), uDetail * gran);
    float Ig = I;
    I *= spot;
    I *= mix(1.0, clamp(mv, 0.0, 1.35), mw * (1.0 - obs));
    I *= 1.0 + 0.4 * act * m1 * m1 * (0.5 + 0.8 * sn3(p * 180.0));
    if (img) {
      // The photo (HMI, 512 px) only adds what it shows: its sunspots and
      // brightenings, as a ratio to the quiet Sun. Its blur no longer
      // softens the whole disc.
      vec3 a = texCR(uA, imgUv(xy, uGA), uSzA);
      float l = dot(a, vec3(0.3333));
      float ldE = 0.3 + 0.7 * max(mu, 0.05);
      float live = clamp(l * uGain / ldE, 0.0, 1.35);
      // The 360-degree map is made from much larger photos: its fine detail
      // (against its own blur) sharpens the live picture's sunspots.
      live *= mix(1.0, clamp(mv / max(sunMapSoft(p), 0.05), 0.35, 1.25), mw);
      I *= mix(1.0, live, obs);
    }
    if (vw > 0.0 && uVKind > 0.5 && uVKind < 1.5) {
      // The film without its own limb darkening (it has the Earth's view of
      // it), under the darkening seen from here.
      float e1 = 1.0 - mu;
      float film = filmAt(xy).r / max(filmMid(), 0.05) / (1.0 - 0.47 * e1 - 0.23 * e1 * e1);
      I = mix(I, Ig * clamp(film, 0.0, 1.5), vw);
    }
    // Colour: whiter at the centre, deepening to orange at the limb. The
    // solar filter is a warm yellow, deep orange at the edge.
    vec3 cWhite = mix(vec3(1.0, 0.64, 0.34), vec3(1.0, 0.95, 0.86), pow(muc, 0.45)) * 0.88;
    vec3 cFilt = mix(vec3(0.95, 0.27, 0.02), vec3(1.0, 0.86, 0.47), pow(muc, 0.75));
    // Through the filter the limb darkening shows more strongly.
    col = mix(vec3(I), vec3(pow(I, 1.2)), uFilter) * mix(cWhite, cFilt, uFilter);
    if (img && uHasC > 0.5 && uFl[0].w > 0.0) {
      // During a flare: where the hot 131 A plasma is brightest, add a glow.
      vec3 f = texture2D(uC, imgUv(xy, uGC)).rgb;
      float fl = smoothstep(0.78, 0.98, max(f.r, max(f.g, f.b))) * smoothstep(0.3, 0.5, mu);
      col = min(vec3(1.0), col + fl * mix(vec3(1.0, 0.96, 0.9), vec3(1.0, 0.8, 0.45), uFilter) * 0.55);
    }
  } else {
    // Ultraviolet. Where unobserved: the mottled network, dark coronal holes,
    // and the simulated active regions as bright, loop-streaked plasma.
    vec3 base = uMode < 1.5 ? vec3(0.75, 0.22, 0.05) : uMode < 2.5 ? vec3(0.55, 0.42, 0.1) : vec3(0.08, 0.3, 0.32);
    vec3 hot = uMode < 1.5 ? vec3(1.0, 0.6, 0.25) : uMode < 2.5 ? vec3(1.0, 0.88, 0.45) : vec3(0.45, 1.0, 0.95);
    float net = 0.5 + 0.7 * sn3(p * 12.0) * (0.5 + 0.5 * sn3(p * 45.0)) + 0.25 * sn3(p * 140.0);
    // Coronal holes: few, soft-edged, not pitch black.
    float hole = smoothstep(0.7, 0.85, sn3(p * 1.7 + vec3(7.0, 3.0, 1.0))) * (0.7 + 0.3 * sn3(p * 20.0));
    vec3 far = base * net * (1.0 - 0.6 * hole);
    float a2 = act2 * (1.0 - obs);
    float streak = 0.5 + 0.9 * sn3(p * 70.0 + vec3(0.0, sn3(p * 14.0) * 6.0, 0.0));
    far += pow(a2, 1.6) * hot * streak * 1.1 + pow(act, 2.0) * hot * 0.6;
    // The map, coloured like the live image: uLut gives the live image's
    // colour for each brightness, and uLutMed its quiet-Sun brightness.
    // SDO's 304 images have far more contrast than GOES's: compress it.
    float mvc = uMode < 1.5 ? pow(max(mv, 0.0), 0.5) : mv;
    vec3 mc = uHasLut > 0.5 ? texture2D(uLut, vec2(clamp(uLutMed * mvc, 0.002, 0.998), 0.5)).rgb : base * mvc * 1.4;
    far = mix(far, mc, mw);
    // The corona is see-through: it brightens toward the limb (not in 304).
    if (uMode > 1.5) far *= 0.8 + 0.45 * (1.0 - muc);
    col = far;
    if (img) col = mix(far, texCR(uA, imgUv(xy, uGA), uSzA), smoothstep(0.35, 0.65, mu));
    if (vw > 0.0) col = mix(col, filmAt(xy), vw);
  }
  if (uVKind > 1.5) {
    // The magnetic view: the film in front, GONG's map round the back.
    if (uHasMag > 0.5) {
      vec3 l = uRotT * p;
      float u = (atan(-l.z, l.x) + uMagL0) / 6.2831853;
      float g = texture2D(uMag, vec2(u, asin(clamp(l.y, -1.0, 1.0)) / 3.14159265 + 0.5)).r;
      col = mix(col, vec3(uMagQ + (g - 0.5) * 0.9), uVOn);
    }
    if (vw > 0.0) col = mix(col, filmAt(xy), vw);
  }
  // Flares: a bright patch where they are, following the GOES X-ray curve.
  for (int i = 0; i < 3; i++) {
    if (uFl[i].w <= 0.0) continue;
    float a = acos(clamp(dot(p, uFl[i].xyz), -1.0, 1.0));
    float s = uFlS[i].x;
    col += uFl[i].w * (exp(-pow(a / s, 2.0)) * vec3(1.0, 0.96, 0.88) + 0.35 * exp(-pow(a / (s * 2.6), 2.0)) * vec3(1.0, 0.75, 0.45));
  }
  gl_FragColor = vec4(min(col, vec3(1.4)), 1.0);
  logFrag();
}
`
  );
  // The glow just off the limb, on a camera-facing square around the Sun.
  let SUN_HALO_FRAG = (
    /* glsl */
    `
${SUN_COMMON}
uniform vec3 uC0;
varying vec3 vWorld;
${LOG_FRAG}
void main() {
  vec3 d = (vWorld - uC0) / ${SUN_R.toFixed(1)};
  // r: distance from the centre as the camera sees it (the square faces the
  // camera). xy: where that point falls in the Earth-view images.
  float r = length(d);
  // The images' limb wrapped round the limb the camera sees: axes are the
  // Sun's north projected on the view and west to its right. Facing Earth
  // they are exactly the images' axes; turned, the edge keeps its real
  // prominences and glow instead of falling away.
  vec3 V = normalize(cameraPosition - uC0);
  float s = sign(dot(cross(uN, uE), uRt));
  vec3 Np = uN - V * dot(uN, V);
  vec3 Rp;
  if (length(Np) > 0.05) {
    Np = normalize(Np);
    Rp = s * cross(Np, V);
  } else {
    Rp = normalize(uRt - V * dot(uRt, V));
    Np = s * cross(V, Rp);
  }
  vec2 xy = vec2(dot(d, Rp), dot(d, Np));
  if (r < 0.98 || r > 1.6) discard;
  // The SUVI images reach about 1.6 radii, with a caption below that.
  float edge = 1.0 - smoothstep(1.3, 1.45, r);
  vec3 col = vec3(0.0);
  if (uMode < 0.5) {
    // Visible light: what you'd see at a total eclipse. Prominences glow
    // pink-red (hydrogen-alpha), traced here from SUVI 304; and a faint
    // pearly inner corona.
    if (uHasB > 0.5) {
      vec3 b = texCR(uB, imgUv(xy, uGB), uSzB);
      // The picture's faint, even glow is dark red only; the loops and flames
      // themselves show in its green too. So green gives their real shapes
      // and brightness, without the glow between them.
      float g = max(b.g - 0.05, 0.0) / 0.6;
      float pr = pow(min(g, 1.3), 1.25);
      float rim = exp(-(r - 1.0) * 110.0);
      col += pr * mix(vec3(0.95, 0.2, 0.16), vec3(1.0, 0.62, 0.5), min(g, 1.0)) + rim * 0.3 * vec3(1.0, 0.35, 0.3);
    }
  } else if (uHasA > 0.5) {
    col = texCR(uA, imgUv(xy, uGA), uSzA);
  }
  gl_FragColor = vec4(col * edge * uShow, 1.0);
  logFrag();
}
`
  );
  // The Sun's glare and its outer corona: SOHO's LASCO C2 picture (2.2 to 6
  // solar radii; its disc hides the rest, where the innermost brightness it
  // does see is carried on down to the limb), in the pearly white of a total
  // eclipse. uCor: brightness by angle (across) and distance (up, 1 to 6).
  let SUN_CORONA_R = 6;
  let SUN_CORONA_FRAG = (
    /* glsl */
    `
${SUN_COMMON}
uniform vec3 uC0;
uniform sampler2D uCor;
uniform float uHasCor;
varying vec3 vWorld;
${LOG_FRAG}
void main() {
  vec3 d = (vWorld - uC0) / ${SUN_R.toFixed(1)};
  float r = length(d);
  if (r < 0.98 || r > ${SUN_CORONA_R.toFixed(1)}) discard;
  vec3 V = normalize(cameraPosition - uC0);
  float s = sign(dot(cross(uN, uE), uRt));
  vec3 Np = normalize(uN - V * dot(uN, V) + 1e-5);
  vec3 Rp = s * cross(Np, V);
  float a = atan(dot(d, Np), dot(d, Rp)) / 6.2831853;
  float x = r - 1.0;
  float out1 = 1.0 - smoothstep(4.0, 5.9, r);
  vec3 col = mix(vec3(1.0, 0.93, 0.82), vec3(1.0, 0.72, 0.36), uFilter) * (0.13 * exp(-x * 9.0) + 0.028 * exp(-x * 2.2));
  if (uHasCor > 0.5) {
    float u1 = fract(a), u2 = fract(a + 0.5) - 0.5;
    float c = texture2D(uCor, vec2(fwidth(u1) <= fwidth(u2) + 1e-6 ? u1 : u2, x / ${(SUN_CORONA_R - 1).toFixed(1)})).r;
    // Bright streamers are held down, so no single one becomes a beam.
    c = c / (1.0 + 1.6 * c);
    col += vec3(0.95, 0.95, 1.0) * c * (0.16 * exp(-x * 1.1) + 0.07);
  }
  // Half a level of noise, so the long fade shows no steps.
  col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(max(col, 0.0) * out1 * uShow, 1.0);
  logFrag();
}
`
  );
  let SUN_HALO_VERT = (
    /* glsl */
    `
varying vec3 vWorld;
${LOG_VERT}
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  logVert();
}
`
  );
  let xrayClass = function xrayClass(flux) {
    if (!(flux > 0)) return "";
    const L = [["X", 1e-4], ["M", 1e-5], ["C", 1e-6], ["B", 1e-7], ["A", 1e-8]];
    for (const [c, b] of L) if (flux >= b) return c + (flux / b).toFixed(1);
    return "A0.0";
  };
  let SunBody = class {
    constructor(parent) {
      this.pos = new Vector3(1.496e8, 0, 0);
      this.rot = new Matrix3();
      this.E = new Vector3(-1, 0, 0);
      this.pole = new Vector3(0, 1, 0);
      this.layers = {};
      this.regions = [];
      this.xray = null;
      const uniforms = {
        uA: { value: null },
        uB: { value: null },
        uC: { value: null },
        uGA: { value: new Vector3(0.5, 0.5, 0.3) },
        uGB: { value: new Vector3(0.5, 0.5, 0.3) },
        uGC: { value: new Vector3(0.5, 0.5, 0.3) },
        uHasA: { value: 0 },
        uHasB: { value: 0 },
        uHasC: { value: 0 },
        uMode: { value: 0 },
        uGain: { value: 1 },
        uFilter: { value: 1 },
        uE: { value: new Vector3() },
        uN: { value: new Vector3() },
        uRt: { value: new Vector3() },
        uC0: { value: new Vector3() },
        uSzA: { value: new Vector2(512, 512) },
        uSzB: { value: new Vector2(512, 512) },
        uDetail: { value: 0 },
        uSpots: { value: Array.from({ length: 24 }, () => new Vector4(1, 0, 0, 0)) },
        uMap: { value: null },
        uHasMap: { value: 0 },
        uMapDt: { value: 0 },
        uMapQuiet: { value: 0.5 },
        uSzM: { value: new Vector2(4096, 2048) },
        uRotT: { value: new Matrix3() },
        uLut: { value: null },
        uHasLut: { value: 0 },
        uLutMed: { value: 0.4 },
        uShow: { value: 1 },
        uVA: { value: null },
        uVB: { value: null },
        uVMix: { value: 0 },
        uVF: { value: 0.65 },
        uVOn: { value: 0 },
        uVEdge: { value: new Vector2(0, 0.03) },
        uVKind: { value: 0 },
        uMag: { value: null },
        uHasMag: { value: 0 },
        uMagL0: { value: 0 },
        uMagQ: { value: 0.5 },
        uFl: { value: [new Vector4(1, 0, 0, 0), new Vector4(1, 0, 0, 0), new Vector4(1, 0, 0, 0)] },
        uFlS: { value: [new Vector4(0.03, 0, 0, 0), new Vector4(0.03, 0, 0, 0), new Vector4(0.03, 0, 0, 0)] },
        logDepthBufFC: { value: 1 }
      };
      this.uniforms = uniforms;
      this.mat = new ShaderMaterial({ uniforms, vertexShader: SUN_VERT, fragmentShader: SUN_FRAG });
      materials.push(this.mat);
      this.group = new Group();
      this.group.visible = false;
      this.mesh = new Mesh(makeSphere(160, 80), this.mat);
      this.mesh.frustumCulled = false;
      this.mesh.scale.setScalar(SUN_R);
      this.haloMat = new ShaderMaterial({
        uniforms,
        vertexShader: SUN_HALO_VERT,
        fragmentShader: SUN_HALO_FRAG,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending
      });
      materials.push(this.haloMat);
      this.halo = new Mesh(new PlaneGeometry(2 * 1.62 * SUN_R, 2 * 1.62 * SUN_R), this.haloMat);
      this.halo.frustumCulled = false;
      uniforms.uCor = { value: null };
      uniforms.uHasCor = { value: 0 };
      this.coronaMat = new ShaderMaterial({
        uniforms,
        vertexShader: SUN_HALO_VERT,
        fragmentShader: SUN_CORONA_FRAG,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending
      });
      materials.push(this.coronaMat);
      this.corona = new Mesh(new PlaneGeometry(2 * SUN_CORONA_R * SUN_R, 2 * SUN_CORONA_R * SUN_R), this.coronaMat);
      this.corona.frustumCulled = false;
      this.group.add(this.mesh, this.halo, this.corona);
      parent.add(this.group);
      this._next = {};
      this.radius = SUN_R;
    }
    get visible() {
      return this.group.visible;
    }
    update(sky2, settings, camera2, rig2) {
      const sunDist = sky2.sunDistKm;
      this.pos.copy(sky2.sunDir).multiplyScalar(sunDist);
      this.distAU = sunDist / AU_KM;
      // Solar north pole (IAU: RA 286.13, Dec 63.87, J2000) into the world.
      const rotQ = Rotation_EQJ_EQD(sky2.date);
      const a0 = 286.13 * Math.PI / 180, d0 = 63.87 * Math.PI / 180;
      const pe = { x: Math.cos(d0) * Math.cos(a0), y: Math.cos(d0) * Math.sin(a0), z: Math.sin(d0) };
      this.pole.copy(geographicFromEquatorial(RotateVector(rotQ, pe), sky2.gast)).normalize();
      // Sun -> Earth.
      this.E.copy(this.pos).negate().normalize();
      // Stonyhurst frame: X toward Earth (in the solar equator plane), Y the
      // pole, Z = -west (so the shared lat/lon formula gives west = +lon).
      const X = this.E.clone().addScaledVector(this.pole, -this.E.dot(this.pole)).normalize();
      const Y = this.pole;
      const West = new Vector3().crossVectors(Y, X);
      const Z = West.clone().negate();
      this.rot.set(X.x, Y.x, Z.x, X.y, Y.y, Z.y, X.z, Y.z, Z.z);
      // Image axes: north as projected on the sky, and west to its right.
      const u = this.uniforms;
      u.uE.value.copy(this.E);
      u.uN.value.copy(this.pole).addScaledVector(this.E, -this.pole.dot(this.E)).normalize();
      u.uRt.value.crossVectors(u.uN.value, this.E).normalize();
      u.uC0.value.copy(this.pos);
      u.uRotT.value.copy(this.rot).transpose();
      // The simulated far-side active regions, kept on the far side.
      const fake = this._fakeSpots();
      for (let i = 0; i < 24; i++) {
        const s = fake[i];
        if (!s) {
          u.uSpots.value[i].set(1, 0, 0, 0);
          continue;
        }
        const d = this.worldDir(s.lat, s.lon);
        u.uSpots.value[i].set(d.x, d.y, d.z, s.w);
      }
      // The normal Sun (matching the light on the planets) unless the camera
      // is at the Sun and in the user's hands (sunViewFor).
      const v = sunViewFor(settings, rig2, camera2, this.pos);
      settings.sunLayer = v.layer;
      settings.sunFilter = v.filter;
      u.uMode.value = v.layer;
      u.uFilter.value = v.filter;
      this.group.position.copy(this.pos);
      // Shown once the camera has set off toward the Sun; from home the sky
      // Sun (true size, at "infinity") stands in for it.
      const dist = camera2.position.distanceTo(this.pos);
      // From the Roadster, too: the sky Sun is placed as seen from the Earth.
      this.group.visible = settings.showSun !== false && (dist < sunDist * 0.8 || !!(rig2 && rig2.body === "roadster"));
      if (this.group.visible) {
        this.halo.quaternion.copy(camera2.quaternion);
        this.corona.quaternion.copy(camera2.quaternion);
        // In visible light only: the ultraviolet pictures have their own.
        this.corona.visible = v.layer === 0 && !v.mag;
        this._refresh(settings);
        // How far the main image is blown up: its pixel against a screen
        // pixel at the surface. Granulation fades in once it is magnified.
        const L = this.layers[(SUN_MODES[settings.sunLayer | 0] || SUN_MODES[0])[0]];
        if (L) {
          const texelR = 1 / (L.geom.z * L.tex.image.width);
          const pxR = Math.max(1, dist - SUN_R) * 2 * Math.tan(camera2.fov * Math.PI / 360) / Math.max(1, VIEW.h) / SUN_R;
          const k = texelR / pxR;
          u.uDetail.value = Math.min(1, Math.max(0, (k - 1.2) / 2.5));
        }
      }
      // Up at the Sun, and all the while the tour runs.
      const panel = VIEW.touring || (VIEW.panes > 1 ? VIEW.anySun : !!(rig2 && rig2.body === "sun" && !rig2.fly && this.group.visible));
      if (panel && !this.group.visible) this._refreshWeather();
      // SDO disc views, field lines and flares (saturn-src/80-sun.js).
      if (typeof SunX !== "undefined") SunX.sunUpdate(this, sky2, settings, camera2, rig2);
      this._panel(panel);
    }
    // The newest LASCO C2 picture, unrolled into angle and distance.
    async _loadCorona() {
      try {
        const list = await (await fetch(`${SWPC}/products/animations/lasco-c2.json`, { cache: "no-store" })).json();
        const last = list[list.length - 1];
        if (!last || !last.url) throw new Error("Sun: no LASCO C2 image listed");
        const st = /(\d{4})(\d\d)(\d\d)_(\d\d)(\d\d)_c2/.exec(last.url);
        const time = st ? Date.UTC(+st[1], +st[2] - 1, +st[3], +st[4], +st[5]) : Date.now();
        if (this._corUrl === last.url || Date.now() - time > 2 * 864e5) return;
        const res = await fetch(SWPC + last.url);
        if (!res.ok) throw new Error(`Sun: LASCO C2 HTTP ${res.status}`);
        const bmp = await createImageBitmap(await res.blob());
        const c = document.createElement("canvas");
        const W = c.width = bmp.width, H = c.height = bmp.height;
        const g = c.getContext("2d", { willReadFrequently: true });
        g.drawImage(bmp, 0, 0);
        bmp.close();
        const px = g.getImageData(0, 0, W, H).data;
        // 23.8 arcsec per pixel at 512; the Sun's centre as LASCO marks it.
        const k = W / 512, cx = 256 * k, cy = 259.4 * k, R1 = 959.63 / 23.8 / (this.distAU || 1) * k;
        const at = (x, y) => {
          const i = (Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))) * 4;
          return (px[i] + px[i + 1] + px[i + 2]) / 765;
        };
        const NA = 720, NR = 160, IN = 2.45;
        const val = new Float32Array(NA * NR);
        const m = new Array(9);
        for (let j = 0; j < NR; j++) {
          const r = 1 + (SUN_CORONA_R - 1) * j / (NR - 1);
          if (r < IN) continue;
          for (let i = 0; i < NA; i++) {
            const a = i / NA * 2 * Math.PI, x = cx + Math.cos(a) * r * R1, y = cy - Math.sin(a) * r * R1;
            // The middle of nine: takes the stars and cosmic-ray dots out.
            for (let q = 0; q < 9; q++) m[q] = at(x + (q % 3 - 1) * 1.5 * k, y + ((q / 3 | 0) - 1) * 1.5 * k);
            m.sort((p, q) => p - q);
            val[j * NA + i] = m[4];
          }
        }
        // Inside the hidden part: the innermost seen ring, a little smoothed.
        const j0 = Math.ceil((IN - 1) / (SUN_CORONA_R - 1) * (NR - 1));
        const ring = new Float32Array(NA);
        for (let i = 0; i < NA; i++) {
          let s = 0;
          for (let w = -4; w <= 4; w++) for (let q = 0; q < 4; q++) s += val[(j0 + q) * NA + (i + w + NA) % NA];
          ring[i] = s / 36;
        }
        for (let j = 0; j < j0 + 4; j++) {
          const f = Math.max(0, (j - j0) / 4);
          for (let i = 0; i < NA; i++) val[j * NA + i] = val[j * NA + i] * f + ring[i] * (1 - f);
        }
        // Above the dark sky between the streamers.
        const sorted = Array.from(ring).sort((p, q) => p - q);
        const lo = sorted[NA * 0.08 | 0] * 0.8, hi = Math.max(lo + 0.12, sorted[NA * 0.97 | 0]);
        const data = new Uint8Array(NA * NR * 4);
        for (let i = 0; i < val.length; i++) {
          const b = Math.round(clamp2((val[i] - lo) / (hi - lo), 0, 1) * 255);
          data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = b;
          data[i * 4 + 3] = 255;
        }
        const tex = new DataTexture(data, NA, NR, RGBAFormat, UnsignedByteType);
        tex.colorSpace = NoColorSpace;
        tex.wrapS = RepeatWrapping;
        tex.wrapT = ClampToEdgeWrapping;
        tex.minFilter = LinearFilter;
        tex.magFilter = LinearFilter;
        tex.needsUpdate = true;
        const u = this.uniforms;
        if (u.uCor.value) u.uCor.value.dispose();
        u.uCor.value = tex;
        u.uHasCor.value = 1;
        this._corUrl = last.url;
        sources.sun_corona = { label: "SOHO LASCO C2 (the Sun's corona)", detail: "Latest frame", time: new Date(time), license: "Courtesy of SOHO/LASCO consortium. SOHO is a project of international cooperation between ESA and NASA. Via NOAA SWPC" };
      } catch (err) {
        note(err);
      }
    }
    // Fetch what the chosen imagery needs, keeping each fresh.
    _refresh(settings) {
      const now = Date.now();
      if ((settings.sunLayer | 0) === 0 && (this._next.corona || 0) < now) {
        this._next.corona = now + 12 * 60e3;
        this._loadCorona();
      }
      const mode = SUN_MODES[settings.sunLayer | 0] || SUN_MODES[0];
      const u = this.uniforms;
      const slots = [["uA", "uGA", "uHasA"], ["uB", "uGB", "uHasB"], ["uC", "uGC", "uHasC"]];
      mode.forEach((key, i) => {
        const [t, g, h] = slots[i];
        const L = key && this.layers[key];
        u[t].value = L ? L.tex : null;
        if (L) u[g].value.copy(L.geom);
        if (L && i < 2) u[i === 0 ? "uSzA" : "uSzB"].value.set(L.tex.image.width, L.tex.image.height);
        if (i === 0) u.uGain.value = L && L.gain || 1;
        u[h].value = L ? 1 : 0;
        if (key && (this._next[key] || 0) < now) {
          this._next[key] = now + 4 * 60e3;
          this._loadLayer(key);
        }
      });
      // The ultraviolet map is coloured with the live image's palette.
      const LA = this.layers[mode[0]];
      u.uLut.value = LA && LA.lut || null;
      u.uHasLut.value = LA && LA.lut ? 1 : 0;
      if (LA && LA.lut) u.uLutMed.value = LA.lutMed;
      // The 360-degree map for this view, turned to now.
      const product = SUN_MAP_PRODUCTS[settings.sunLayer | 0] || SUN_MAP_PRODUCTS[0];
      // One map per view (each screen may want a different one); one not
      // wanted for ten minutes is let go.
      this.maps = this.maps || {};
      const M = this.maps[product] || null;
      if (M) M.used = now;
      for (const [k, m] of Object.entries(this.maps)) {
        if (now - (m.used || now) > 6e5) {
          m.tex.dispose();
          delete this.maps[k];
          delete this._next["map_" + k];
        }
      }
      this.map = M;
      u.uMap.value = M ? M.tex : null;
      u.uHasMap.value = M ? 1 : 0;
      if (M) {
        u.uMapDt.value = (now - M.time) / 864e5;
        u.uMapQuiet.value = M.quiet;
        const sz = M.tex.userData.size || [M.tex.image.width, M.tex.image.height];
        u.uSzM.value.set(sz[0], sz[1]);
      }
      const nk = "map_" + product;
      if (!this._mapBusy && (this._next[nk] || 0) < now) {
        this._next[nk] = now + 3 * 36e5;
        this._loadMap(product);
      }
      this._refreshWeather();
    }
    // The flare and region data behind the solar weather panel.
    _refreshWeather() {
      const now = Date.now();
      if ((this._next.regions || 0) < now) {
        this._next.regions = now + 30 * 60e3;
        this._loadRegions();
      }
      if ((this._next.xray || 0) < now) {
        this._next.xray = now + 60e3;
        this._loadXray();
      }
    }
    async _loadLayer(key) {
      const [product, label, kind] = SUN_LAYERS[key];
      try {
        const list = await (await fetch(`${SWPC}/products/animations/${product}.json`, { cache: "no-store" })).json();
        const last = list[list.length - 1];
        if (!last || !last.url) throw new Error(`Sun: no ${label} image listed`);
        if (this.layers[key] && this.layers[key].url === last.url) return;
        const res = await fetch(SWPC + last.url);
        if (!res.ok) throw new Error(`Sun: ${label} HTTP ${res.status}`);
        const bmp = await createImageBitmap(await res.blob());
        const c = document.createElement("canvas");
        c.width = bmp.width;
        c.height = bmp.height;
        const g = c.getContext("2d", { willReadFrequently: true });
        g.drawImage(bmp, 0, 0);
        let cx = 0.5, cy = 0.5, r, gain = 1;
        if (kind === "suvi") {
          // SUVI level-2 composites: 2.5 arcsec per pixel, Sun centred. Black
          // out the caption along the bottom.
          r = 959.63 / 2.5 / (this.distAU || 1) / c.width;
          g.fillStyle = "#000";
          g.fillRect(0, Math.round(c.height * 0.93), c.width, c.height);
        } else {
          // HMI browse image: find the limb along the middle row and column.
          const m = this._measureDisc(g, c.width, c.height);
          cx = m.cx;
          cy = m.cy;
          r = m.r;
          // Brightness at disc centre, to scale it to near white.
          const s = 12;
          const px = g.getImageData(Math.round(cx * c.width) - s, Math.round(cy * c.height) - s, 2 * s, 2 * s).data;
          let sum = 0;
          for (let i = 0; i < px.length; i += 4) sum += (px[i] + px[i + 1] + px[i + 2]) / 3;
          gain = clamp2(0.97 * 255 / Math.max(1, sum / (px.length / 4)), 0.8, 3);
        }
        const tex = new CanvasTexture(c);
        tex.colorSpace = NoColorSpace;
        tex.minFilter = LinearMipmapLinearFilter;
        tex.magFilter = LinearFilter;
        tex.anisotropy = maxAniso;
        tex.needsUpdate = true;
        const old = this.layers[key];
        // Texture v runs up from the bottom; image rows run down.
        const geom = new Vector3(cx, 1 - cy, r);
        const lut = kind === "suvi" ? this._lut(g, c.width, c.height, geom) : null;
        this.layers[key] = { tex, url: last.url, geom, label, gain, lut: lut && lut.tex, lutMed: lut ? lut.med : 0.4 };
        if (old) {
          old.tex.dispose();
          if (old.lut) old.lut.dispose();
        }
        const stamp = (last.url.match(/(\d{8})T?_?(\d{4,6})/) || []).slice(1).join(" ");
        sources[`sun_${key}`] = { label, detail: stamp ? `Latest frame ${stamp} UTC` : "Latest frame", time: /* @__PURE__ */ new Date(), license: "Public domain (NOAA SWPC / NASA)" };
      } catch (err) {
        note(err);
      }
    }
    // The 360-degree map for one product, when it is newer than the one held.
    // One map is kept at a time (4096 x 2048); without one, the far side is
    // simulated.
    async _loadMap(product) {
      this._mapBusy = true;
      try {
        const meta = await (await fetch(SUN_MAP + "meta.json", { cache: "no-store" })).json();
        const info = meta.products && meta.products[product];
        if (!info) throw new Error(`Sun map: no ${product} map`);
        const time = Date.parse(info.time);
        // Older than 10 days: the job has stopped; better simulated than stale.
        if (!(Date.now() - time < 10 * 864e5)) throw new Error(`Sun map: ${product} map is out of date`);
        this.maps = this.maps || {};
        const cur = this.maps[product];
        if (cur && cur.time === time) return;
        const res = await fetch(SUN_MAP + info.file);
        if (!res.ok) throw new Error(`Sun map: HTTP ${res.status}`);
        const bmp = await createImageBitmap(await res.blob());
        const c = document.createElement("canvas");
        c.width = bmp.width;
        c.height = bmp.height;
        c.getContext("2d").drawImage(bmp, 0, 0);
        bmp.close();
        const tex = dropCanvasAfterUpload(new CanvasTexture(c));
        tex.colorSpace = NoColorSpace;
        tex.wrapS = RepeatWrapping;
        tex.wrapT = ClampToEdgeWrapping;
        tex.minFilter = LinearMipmapLinearFilter;
        tex.magFilter = LinearFilter;
        tex.anisotropy = maxAniso;
        tex.needsUpdate = true;
        this.maps[product] = { product, time, quiet: info.quiet || 0.5, tex, used: Date.now() };
        if (cur) cur.tex.dispose();
        this._panelKey = null;
        sources.sun_map = {
          label: "NASA SDO 360° Sun map",
          detail: `${info.label || product}; far side from ${info.images || "the last 27 days of"} images since ${String(info.oldest || "").slice(0, 10)}`,
          time: new Date(time),
          license: "Courtesy of NASA/SDO and the AIA and HMI science teams"
        };
      } catch (err) {
        // Not there (yet): keep the simulated far side, try again later.
        this._next["map_" + product] = Date.now() + 30 * 60e3;
        note(err);
      } finally {
        this._mapBusy = false;
      }
    }
    // The live ultraviolet image's palette: its average colour for each
    // brightness on the disc, and the disc's median brightness (the quiet
    // Sun), so the map can be coloured to match.
    _lut(g, w, h, geom) {
      const d = g.getImageData(0, 0, w, h).data;
      const cx = geom.x * w, cy = (1 - geom.y) * h, r = geom.z * w * 0.95;
      const sum = new Float64Array(256 * 3), n = new Float64Array(256);
      for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(h, cy + r); y += 2) {
        for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(w, cx + r); x += 2) {
          if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
          const i = (y * w + x) * 4;
          const l = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
          sum[l * 3] += d[i];
          sum[l * 3 + 1] += d[i + 1];
          sum[l * 3 + 2] += d[i + 2];
          n[l]++;
        }
      }
      let total = 0;
      for (let i = 0; i < 256; i++) total += n[i];
      if (total < 1000) return null;
      let acc = 0, med = 0;
      for (let i = 0; i < 256; i++) {
        acc += n[i];
        if (acc >= total / 2) {
          med = i;
          break;
        }
      }
      // Fill brightnesses the image lacks from their neighbours.
      const known = [];
      for (let i = 0; i < 256; i++) if (n[i] >= 3) known.push(i);
      if (known.length < 8) return null;
      const data = new Uint8Array(256 * 4);
      let k = 0;
      for (let i = 0; i < 256; i++) {
        while (k < known.length - 1 && known[k + 1] <= i) k++;
        const a = known[k], b = known[Math.min(k + 1, known.length - 1)];
        const t = b > a ? clamp2((i - a) / (b - a), 0, 1) : 0;
        for (let ch = 0; ch < 3; ch++) {
          const va = sum[a * 3 + ch] / n[a], vb = sum[b * 3 + ch] / n[b];
          // Past the brightest known level, keep its hue and let it brighten.
          const scale = i > known[known.length - 1] ? i / Math.max(1, known[known.length - 1]) : 1;
          data[i * 4 + ch] = clamp2(Math.round((va + (vb - va) * t) * scale), 0, 255);
        }
        data[i * 4 + 3] = 255;
      }
      const tex = new DataTexture(data, 256, 1, RGBAFormat, UnsignedByteType);
      tex.colorSpace = NoColorSpace;
      tex.minFilter = LinearFilter;
      tex.magFilter = LinearFilter;
      tex.needsUpdate = true;
      return { tex, med: Math.max(med, 8) / 255 };
    }
    _measureDisc(g, w, h) {
      const row = g.getImageData(0, Math.round(h / 2), w, 1).data;
      const col = g.getImageData(Math.round(w / 2), 0, 1, h).data;
      const edge = (d, n) => {
        let max = 0;
        for (let i = 0; i < n; i++) max = Math.max(max, d[i * 4]);
        const th = max * 0.25;
        let a = 0, b = n - 1;
        while (a < n && d[a * 4] < th) a++;
        while (b > 0 && d[b * 4] < th) b--;
        return [a, b];
      };
      const [x0, x1] = edge(row, w);
      const [y0, y1] = edge(col, h);
      const r = ((x1 - x0) + (y1 - y0)) / 4;
      return { cx: (x0 + x1) / 2 / w, cy: (y0 + y1) / 2 / h, r: r / w };
    }
    async _loadRegions() {
      try {
        const all = await (await fetch(`${SWPC}/json/solar_regions.json`, { cache: "no-store" })).json();
        const latest = all.reduce((m, r) => r.observed_date > m ? r.observed_date : m, "");
        this.regions = all.filter((r) => r.observed_date === latest && r.latitude !== null && r.longitude !== null && Math.abs(r.longitude) < 90);
        this.regionsFor = Date.parse(latest + "T00:00:00Z");
      } catch (err) {
        note(err);
      }
    }
    // Solar weather, every minute while the Sun is in view: GOES X-ray flux
    // (1-minute data) and flares, the solar wind at L1, and NOAA alerts.
    async _loadXray() {
      const get = (u) => fetch(SWPC + u, { cache: "no-store" }).then((r) => r.ok ? r.json() : null).catch(() => null);
      try {
        const [flux, flares, latest, wind, mag, alerts] = await Promise.all([
          get("/json/goes/primary/xrays-6-hour.json"),
          get("/json/goes/primary/xray-flares-7-day.json"),
          get("/json/goes/primary/xray-flares-latest.json"),
          get("/products/summary/solar-wind-speed.json"),
          get("/products/summary/solar-wind-mag-field.json"),
          get("/products/alerts.json")
        ]);
        if (!flux) throw new Error("Sun: GOES X-ray flux did not load");
        const series = flux.filter((f) => f.energy === "0.1-0.8nm" && f.flux > 0).map((f) => [Date.parse(f.time_tag), f.flux]);
        const now = series[series.length - 1];
        const ago = series[Math.max(0, series.length - 6)];
        const dayAgo = Date.now() - 864e5;
        const recent = (flares || []).filter((f) => Date.parse(f.max_time) >= dayAgo).sort((a, b) => b.max_xrlong - a.max_xrlong);
        // A flare is under way when the latest one has begun but not ended.
        const cur = latest && latest[latest.length - 1];
        const active = cur && cur.begin_time && !cur.end_time ? cur : null;
        const alertList = (alerts || []).filter((a) => Date.now() - Date.parse(a.issue_datetime.replace(" ", "T") + "Z") < 864e5).map((a) => {
          const m = String(a.message).match(/^(ALERT|WARNING|WATCH|SUMMARY|EXTENDED WARNING)[^\r\n]*/m);
          return m ? { time: a.issue_datetime.slice(11, 16), text: m[0].trim() } : null;
        }).filter(Boolean);
        this.xray = {
          series,
          // The full 7-day list, for placing flares (saturn-src/80-sun.js).
          flares7: flares || [],
          now: now ? xrayClass(now[1]) : "",
          trend: now && ago ? now[1] / ago[1] : 1,
          big: recent[0] || null,
          recent: recent.slice(0, 4),
          active,
          wind: wind && wind[0] ? wind[0].proton_speed : null,
          bt: mag && mag[0] ? mag[0].bt : null,
          bz: mag && mag[0] ? mag[0].bz_gsm : null,
          alerts: alertList.slice(0, 2)
        };
        this._panelKey = null;
      } catch (err) {
        note(err);
      }
    }
    // The solar weather panel (top left, round the clock), shown while on
    // the Sun and on the tour.
    _panel(show) {
      if (!this.panelEl) {
        this.panelEl = document.createElement("div");
        this.panelEl.id = "solar";
        this.panelEl.className = "off";
        (document.getElementById("mainui") || document.body).appendChild(this.panelEl);
      }
      const el = this.panelEl;
      if (show === el.classList.contains("off")) {
        el.classList.toggle("off", !show);
        document.body.classList.toggle("solar-on", !!show);
      }
      const x = this.xray;
      const extra = show && typeof SunX !== "undefined" ? SunX.panelHtml() : "";
      if (!show || !x || this._panelKey === x && this._panelExtra === extra) return;
      this._panelKey = x;
      this._panelExtra = extra;
      const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
      const hhmm = (t) => t ? String(t).slice(11, 16) : "";
      // X-ray flux, last 6 hours, log scale with the flare classes marked.
      const W = 332, H = 76, lo = -8.5, hi = -3.5;
      const t1 = Date.now(), t0 = t1 - 6 * 36e5;
      const X = (t) => (t - t0) / (t1 - t0) * (W - 18);
      const Y = (f) => H - (Math.log10(Math.max(f, 1e-9)) - lo) / (hi - lo) * H;
      let path = "";
      x.series.forEach(([t, f], i) => {
        if (t < t0) return;
        path += `${path ? "L" : "M"}${X(t).toFixed(1)} ${Y(f).toFixed(1)}`;
      });
      let grid = "";
      for (const [c, e] of [["B", -7], ["C", -6], ["M", -5], ["X", -4]]) {
        const y = Y(10 ** e).toFixed(1);
        grid += `<line x1="0" x2="${W - 18}" y1="${y}" y2="${y}" stroke="rgba(255,255,255,.14)" stroke-dasharray="2 3"/><text x="${W - 12}" y="${+y + 4}" fill="rgba(255,255,255,.55)" font-size="10">${c}</text>`;
      }
      const arrow = x.trend > 1.25 ? "↗ rising" : x.trend < 0.8 ? "↘ falling" : "→ steady";
      const act = x.active ? `<div class="alert">Flare in progress: began ${esc(hhmm(x.active.begin_time))} UTC at ${esc(x.active.begin_class)}, now ${esc(x.active.current_class || x.now)}${x.active.max_class ? `, peak so far ${esc(x.active.max_class)}` : ""}</div>` : "";
      const list = x.recent.length ? `<ul>${x.recent.map((f) => `<li><span>${esc(f.max_class)}</span><span class="dim">peak ${esc(hhmm(f.max_time))} UTC</span></li>`).join("")}</ul>` : `<div class="dim">No flares in the last 24 hours</div>`;
      const bz = x.bz == null ? "" : ` · Bz ${x.bz > 0 ? "+" : ""}${esc(x.bz)} nT`;
      const wind = x.wind ? `<div class="row"><span>Solar wind</span><span>${esc(Math.round(x.wind))} km/s${x.bt != null ? ` · Bt ${esc(x.bt)} nT` : ""}${bz}</span></div>` : "";
      const kp = sources.kp ? `<div class="row"><span>Geomagnetic Kp</span><span>${esc(sources.kp.value)}</span></div>` : "";
      const al = x.alerts.length ? x.alerts.map((a) => `<div class="dim">${esc(a.time)} UTC · ${esc(a.text)}</div>`).join("") : "";
      const back = this.map ? "Far side: NASA SDO images from the last 27 days" : "Far side: simulated";
      el.innerHTML = `<h3 title="Drag to move, double-click to put back">Solar weather · live</h3>
        <div class="now">${esc(x.now)}<small>GOES X-ray · ${arrow}</small></div>
        <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${grid}<path d="${path}" fill="none" stroke="rgb(255,190,110)" stroke-width="1.5"/></svg>
        <div class="dim" style="font-size:12px;margin-top:-2px">last 6 hours</div>
        ${act}
        <div style="margin-top:6px">Flares, last 24 h</div>${list}
        <div style="margin-top:6px">${wind}${kp}</div>${al}
        ${extra}<div class="pn-credit">${back}</div>${this.corona && this.corona.visible && this.uniforms.uHasCor.value ? `<div class="pn-credit">Corona: SOHO/LASCO (ESA and NASA)</div>` : ""}`;
    }
    // Active regions where they are now: the list is for 00 UTC, and the Sun
    // turns about 13.2 degrees a day as we see it (faster at the equator).
    // Made-up active regions for the far side, which no spacecraft sees now:
    // as many as the near side has (from NOAA's list), in the sunspot belts
    // (8-30 degrees north or south), each a leader spot and a few trailing
    // followers. A new set each week. Stonyhurst lat/lon, w in radians.
    _fakeSpots() {
      const week = Math.floor(Date.now() / (7 * 864e5));
      const count = clamp2(Math.round((this.regions.length || 6) * 0.8), 3, 8);
      const key = week * 100 + count;
      if (this._fakeKey === key) return this._fake;
      let seed = week * 2654435761 >>> 0;
      const rnd = () => {
        seed = seed + 1831565813 >>> 0;
        let t = seed;
        t = Math.imul(t ^ t >>> 15, t | 1);
        t ^= t + Math.imul(t ^ t >>> 7, t | 61);
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
      };
      const out = [];
      for (let r = 0; r < count && out.length < 24; r++) {
        const lat = (rnd() < 0.5 ? -1 : 1) * (8 + 22 * rnd());
        // Far side: more than 100 degrees from the Earth-facing centre.
        const lon = 105 + 150 * rnd();
        const lead = 0.006 + 0.016 * rnd();
        const n = 1 + Math.floor(rnd() * 4);
        for (let j = 0; j < n && out.length < 24; j++) {
          // Followers trail behind the leader (eastward), a little poleward.
          const back = j === 0 ? 0 : (2 + 4 * rnd()) * j * 0.6;
          out.push({
            lat: lat + (j === 0 ? 0 : (rnd() - 0.3) * 2.5 * Math.sign(lat)),
            lon: lon - back,
            w: j === 0 ? lead : lead * (0.3 + 0.5 * rnd())
          });
        }
      }
      this._fakeKey = key;
      this._fake = out;
      return out;
    }
    regionsNow() {
      if (!this.regions.length) return [];
      const days = (Date.now() - (this.regionsFor || Date.now())) / 864e5;
      return this.regions.map((r) => {
        const s = Math.sin(r.latitude * Math.PI / 180);
        const rate = 14.38 - 2.77 * s * s - 0.986;
        // SWPC's longitude is positive to the east (N17E24 -> 24); ours is
        // positive to the west, the way the Sun turns.
        return { r, lat: r.latitude, lon: -r.longitude + rate * days };
      }).filter((x) => Math.abs(x.lon) < 88);
    }
    localDir(lat, lon) {
      const a = lat * Math.PI / 180;
      const o = lon * Math.PI / 180;
      return new Vector3(Math.cos(a) * Math.cos(o), Math.sin(a), -Math.cos(a) * Math.sin(o));
    }
    worldDir(lat, lon) {
      return this.localDir(lat, lon).applyMatrix3(this.rot);
    }
    northAt(lat, lon) {
      const a = lat * Math.PI / 180;
      const o = lon * Math.PI / 180;
      return new Vector3(-Math.sin(a) * Math.cos(o), Math.cos(a), Math.sin(a) * Math.sin(o)).applyMatrix3(this.rot);
    }
    latLonOfDir(dir) {
      const l = dir.clone().applyMatrix3(this.rot.clone().transpose()).normalize();
      return { lat: Math.asin(clamp2(l.y, -1, 1)) * 180 / Math.PI, lon: Math.atan2(-l.z, l.x) * 180 / Math.PI };
    }
    // The centre of the disc as seen from Earth (latitude = the B0 tilt).
    subEarth() {
      return this.latLonOfDir(this.E);
    }
  };

  // The places to look at. The focus values (0 Earth, 1 Moon, 2 Sun) came
  // first, then the planets and moons in the order they were added.
  let FOCUS_PLANETS = { 3: "mercury", 4: "venus", 5: "mars", 6: "jupiter", 7: "io", 8: "europa", 9: "ganymede", 10: "callisto", 11: "phobos", 12: "deimos", 13: "pluto", 14: "charon", 15: "roadster", 16: "saturn", 17: "mimas", 18: "enceladus", 19: "tethys", 20: "dione", 21: "rhea", 22: "titan", 23: "hyperion", 24: "iapetus", 25: "phoebe", 26: "uranus", 27: "miranda", 28: "ariel", 29: "umbriel", 30: "titania", 31: "oberon", 32: "neptune", 33: "proteus", 34: "triton", 35: "nereid" };
  let FOCUS_LABELS = ["Earth", "Moon", "Sun", "Mercury", "Venus", "Mars", "Jupiter", "Io", "Europa", "Ganymede", "Callisto", "Phobos", "Deimos", "Pluto", "Charon", "Roadster", "Saturn", "Mimas", "Enceladus", "Tethys", "Dione", "Rhea", "Titan", "Hyperion", "Iapetus", "Phoebe", "Uranus", "Miranda", "Ariel", "Umbriel", "Titania", "Oberon", "Neptune", "Proteus", "Triton", "Nereid"];
  // Moons, shown indented under their planet in the picker.
  let FOCUS_SUB = { 1: true, 7: true, 8: true, 9: true, 10: true, 11: true, 12: true, 14: true, 17: true, 18: true, 19: true, 20: true, 21: true, 22: true, 23: true, 24: true, 25: true, 27: true, 28: true, 29: true, 30: true, 31: true, 33: true, 34: true, 35: true };
  // Spacecraft (data/spacecraft.json): focus numbers 36 and up (saturn-src/50-spacecraft.js).
  if (typeof spacecraftFocusInit === "function") spacecraftFocusInit(FOCUS_PLANETS, FOCUS_LABELS, FOCUS_SUB);
  // The body picker's list, in order from the Sun outward, without any
  // that are switched off.
  // withCraft: the body picker also lists the spacecraft (the tour calls it without).
  let focusChoices = function focusChoices(settings, withCraft) {
    const list = [];
    const planets = settings.showPlanets3d !== false;
    if (settings.showSun !== false) list.push(2);
    if (planets) list.push(3, 4);
    list.push(0);
    if (settings.showMoon3d !== false) list.push(1);
    if (planets) {
      list.push(5, 11, 12, 6, 7, 8, 9, 10);
      // Saturn and the moons that loaded from data/saturn_moons.json.
      const have = typeof planetBodies !== "undefined" ? planetBodies : null;
      // Then Uranus and Neptune with theirs.
      for (let f = 16; f <= 35; f++) if (!have || have[FOCUS_PLANETS[f]]) list.push(f);
      list.push(13, 14, 15);
      // Then the dwarf planets and small worlds (data/dwarf_planets.json), and the spacecraft.
      if (withCraft && typeof spacecraftFocusList === "function") list.push(...spacecraftFocusList("sb"), ...spacecraftFocusList());
    }
    return list;
  };
