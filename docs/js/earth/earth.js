  // src/scene/earth.js
  let maxAniso = 8;
  let setGpuLimits = function setGpuLimits(renderer2) {
    maxAniso = renderer2.capabilities.getMaxAnisotropy() || 8;
    renderer2.outputColorSpace = SRGBColorSpace;
  };
  // A map drawn once on a canvas: once it is on the GPU the canvas is only
  // a second copy in memory (32 MB at 4096 x 2048), so it is shrunk away.
  // The part of the window being drawn: the whole of it, or one screen's
  // pane when the view is split across screens.
  let VIEW = { w: window.innerWidth, h: window.innerHeight, panes: 1, anySun: false };
  // The canvas is shrunk to 1 x 1 once on the GPU: keep its real size in
  // userData (texSize), for shaders that need it (texCR).
  let dropCanvasAfterUpload = function dropCanvasAfterUpload(tex) {
    if (tex.image) tex.userData.size = [tex.image.width, tex.image.height];
    tex.onUpdate = () => {
      const c = tex.image;
      if (c && c.getContext) {
        c.width = 1;
        c.height = 1;
      }
      tex.onUpdate = null;
    };
    return tex;
  };
  let polishTexture = function polishTexture(tex, color) {
    if (!tex) return tex;
    tex.wrapS = RepeatWrapping;
    tex.wrapT = ClampToEdgeWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = LinearMipmapLinearFilter;
    tex.magFilter = LinearFilter;
    tex.anisotropy = maxAniso;
    tex.colorSpace = NoColorSpace;
    tex.userData.srgb = !!color;
    tex.needsUpdate = true;
    return tex;
  };
  let QUALITY = [
    { seg: [96, 48], bump: 0, spec: 0 },
    { seg: [144, 72], bump: 1, spec: 1 },
    { seg: [192, 96], bump: 1, spec: 1 },
    { seg: [256, 128], bump: 1, spec: 1 }
  ];
  // Shared by the ground, clouds and air. Light is worked out so that a white
  // surface under the overhead Sun is 1. Everything up to 0.6 is shown as it
  // is; brighter light is rolled off softly, so snow, cloud and glint keep
  // their detail instead of clipping to flat white.
  let EARTH_TONE = (
    /* glsl */
    `
// Sunlit ground and cloud are exposed as a camera would, a little up.
const float EXPOSURE = 1.35;
vec3 earthTone(vec3 c) {
  vec3 x = max(c - 0.6, vec3(0.0));
  return pow(max(min(c, vec3(0.6)) + 0.4 * (1.0 - exp(-x / 0.4)), vec3(0.0)), vec3(1.0 / 2.2));
}
`
  );
  // How far the cloud image has drifted since it was taken. The clouds and
  // their shadows on the ground both use it, so they stay together.
  let CLOUD_DRIFT = (
    /* glsl */
    `
uniform sampler2D uFlow;
uniform sampler2D uWind;
uniform sampler2D uModel;
uniform float uAge;
uniform float uAdvect;
// The weather-model grid: 15 degree cells, rows from 75 S to 75 N, columns
// from 180 W, one texel per sample point.
vec2 gridUv() {
  float lo = degrees(vLon);
  float la = degrees(vLat);
  return vec2((lo + 180.0) / 360.0 + 0.5 / 24.0, ((la + 75.0) / 15.0 + 0.5) / 11.0);
}
vec2 cloudDrift(float mask) {
  vec2 wind = (texture2D(uWind, gridUv()).rg - 0.5) * 0.04;
  vec2 matched = (texture2D(uFlow, vUv).rg - 0.5) * 0.04;
  return mix(wind, matched, mask) * min(uAge, 2.0) * uAdvect;
}
// Kilometres east and north, as a step on an equirectangular map.
vec2 kmToUv(vec2 km) {
  return km / vec2(40030.0 * max(0.08, cos(vLat)), 20015.0);
}
`
  );
  let SURF = (
    /* glsl */
    `
precision highp float;
uniform sampler2D uDay;
uniform sampler2D uNight;
uniform sampler2D uSpec;
uniform sampler2D uNormal;
uniform sampler2D uCloud;
uniform float uLights;
uniform float uBump;
uniform float uSpecOn;
uniform float uMoonBright;
uniform float uTideVis;
uniform float uCloudShadow;
uniform sampler2D uDetail;
uniform vec4 uDetailBox;
uniform float uDetailOn;
uniform float uDetailNight;
uniform float uSharpen;
uniform sampler2D uSnow;
uniform float uSnowOn;
uniform sampler2D uRelief;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform float uMoonAmp;
uniform float uSunAmp;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vLat;
varying float vLon;
${LOG_FRAG}
${MOON_ECLIPSE}
${EARTH_TONE}
${CLOUD_DRIFT}
vec3 toLinear(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }
vec3 sharpened(sampler2D tex, vec2 uv, vec3 center) {
  vec2 t = vec2(dFdx(uv.x), dFdy(uv.y));
  vec3 blur = (
    texture2D(tex, uv + vec2(t.x, 0.0)).rgb +
    texture2D(tex, uv - vec2(t.x, 0.0)).rgb +
    texture2D(tex, uv + vec2(0.0, t.y)).rgb +
    texture2D(tex, uv - vec2(0.0, t.y)).rgb
  ) * 0.25;
  return clamp(center + (center - blur) * uSharpen, 0.0, 1.0);
}
void main() {
  vec3 Ng = normalize(vNormal);
  vec3 L = normalize(uSunDir);
  float muGeo = dot(Ng, L);
  vec3 N = Ng;
  // East and north on the ground, worked out rather than from screen-space
  // derivatives: those change per 2x2 pixel block and per triangle, which
  // showed as faceted stitching.
  vec3 Tr = cross(vec3(0.0, 1.0, 0.0), Ng);
  float tl = length(Tr);
  vec3 T = tl > 1e-4 ? Tr / tl : vec3(0.0, 0.0, -1.0);
  vec3 B = cross(Ng, T);
  float water = texture2D(uSpec, vUv).r;
  // earth-relief.jpg. x, on land: how much of a snow cover shows (little under
  // dark forest); on water: how shallow the sea looks. y: ridge or valley.
  vec2 relief = texture2D(uRelief, vUv).rg;
  if (uBump > 0.5) {
    vec2 nXY = texture2D(uNormal, vUv).xy * 2.0 - 1.0;
    vec3 mapN = vec3(nXY, sqrt(max(0.0, 1.0 - dot(nXY, nXY))));
    // Grazing sun picks up the ridges; overhead sun stays gentle.
    mapN.xy *= mix(1.7, 1.15, smoothstep(0.02, 0.5, max(muGeo, 0.0)));
    // The map's relief carries on over the sea floor; the sea itself is flat.
    mapN.xy *= 1.0 - water;
    N = normalize(mat3(T, B, Ng) * normalize(mapN));
  }
  float mu = dot(N, L);
  // The day/night edge follows the smooth ellipsoid, not the bump map, so
  // terrain noise cannot fray the terminator. fwidth keeps it antialiased.
  float aa = fwidth(muGeo);
  float horizon = smoothstep(-0.012 - aa, 0.02 + aa, muGeo);
  float day = smoothstep(-0.05, 0.06, muGeo);
  // Low sun passes through more air: dimmer and warmer near the terminator.
  vec3 ext = vec3(0.010, 0.024, 0.058);
  vec3 trans = exp(-ext / (max(muGeo, 0.0) + 0.035)) / exp(-ext / 1.035);
  float diffuse = pow(clamp(mu, 0.0, 1.0), 0.78) * horizon;
  float skyAmb = 0.08 * smoothstep(-0.08, 0.30, muGeo);
  // Twilight: the ground beyond the terminator is lit faintly by the sky,
  // warm at first and fading to blue-grey by about 6 degrees below.
  float twil = smoothstep(-0.105, 0.0, muGeo) * (1.0 - smoothstep(0.0, 0.08, muGeo));
  vec3 twCol = mix(vec3(0.014, 0.022, 0.050), vec3(0.050, 0.037, 0.043), smoothstep(-0.05, 0.0, muGeo));
  // Clouds' shadows: look from the ground toward the Sun, at the height of
  // low cloud and (thick, cold tops only) of high cloud.
  float shadow = 0.0;
  if (uCloudShadow > 0.5 && muGeo > 0.0) {
    vec2 cuv = vUv - cloudDrift(texture2D(uCloud, vUv).g);
    vec2 slant = vec2(dot(L, T), dot(L, B)) / max(muGeo, 0.09);
    float lowC = texture2D(uCloud, cuv + kmToUv(slant * 3.0)).r;
    float highC = texture2D(uCloud, cuv + kmToUv(slant * 11.0)).r;
    shadow = max(1.0 - exp(-lowC * 1.8), smoothstep(0.35, 0.9, highC));
    shadow *= smoothstep(0.0, 0.10, muGeo);
  }
  diffuse *= 1.0 - 0.62 * shadow;
  vec3 lightCol = trans * diffuse + vec3(0.86, 0.93, 1.05) * skyAmb + twCol * twil * 1.5;
  // A solar eclipse: the Moon's shadow dims the sunlight and the sky with it.
  float ecl = moonEclipse(vWorld, L);
  lightCol *= ecl;
  // Valleys see less of the sky and lie in their own ridges' shade; ridges
  // catch the light. Without it broad mountain ranges looked painted on.
  float ridge = (relief.y - 0.5) * 2.0 * (1.0 - water);
  lightCol *= 1.0 + ridge * (ridge > 0.0 ? 0.30 : 0.50) * uBump;
  vec3 dayRaw = texture2D(uDay, vUv).rgb;
  if (uSharpen > 0.001) dayRaw = sharpened(uDay, vUv, dayRaw);
  vec3 dayC = toLinear(dayRaw);
  vec3 nightRaw = texture2D(uNight, vUv).rgb;
  if (uDetailOn > 0.5 && vLon >= uDetailBox.x && vLon <= uDetailBox.z && vLat >= uDetailBox.y && vLat <= uDetailBox.w) {
    vec2 duv = vec2(
      (vLon - uDetailBox.x) / max(1e-4, uDetailBox.z - uDetailBox.x),
      (vLat - uDetailBox.y) / max(1e-4, uDetailBox.w - uDetailBox.y)
    );
    vec3 det = texture2D(uDetail, duv).rgb;
    float edge = smoothstep(0.0, 0.05, duv.x) * smoothstep(0.0, 0.05, duv.y);
    edge *= smoothstep(0.0, 0.05, 1.0 - duv.x) * smoothstep(0.0, 0.05, 1.0 - duv.y);
    if (det.r + det.g + det.b > 0.04) {
      if (uDetailNight > 0.5) nightRaw = mix(nightRaw, det, edge);
      else dayC = mix(dayC, toLinear(det), edge);
    }
  }
  // The month maps hold one flat navy for all open sea. Clear deep water is a
  // strong blue; over shelves and banks the sea floor shows through, greener.
  vec3 seaC = mix(vec3(0.0025, 0.0110, 0.050), vec3(0.008, 0.050, 0.100), relief.x * relief.x);
  // (Coasts, reefs and river mouths are real detail in the map: kept.)
  dayC = mix(dayC, max(dayC, seaC), water);
  // Today's snow (IMS, R) and sea ice (IMS north, Sea Ice Index south, G) on
  // the snow-free monthly ground. Lit like the ground under it, so it keeps
  // the terrain's shading; snow over dark forest stays a little greyer.
  float iceA = 0.0;
  if (uSnowOn > 0.5) {
    vec2 si = texture2D(uSnow, vUv).rg;
    float snowA = smoothstep(0.08, 0.7, si.r);
    float groundL = dot(dayC, vec3(0.2126, 0.7152, 0.0722));
    // IMS says only snow or no snow. How white that looks from space depends
    // on the ground: open steppe turns white, forest stays dark over it. The
    // ground's own pattern shows faintly, and lasting ice keeps its detail.
    vec3 snowC = vec3(0.80, 0.84, 0.90) * mix(0.72, 1.0, smoothstep(0.02, 0.16, groundL));
    snowC = max(snowC, dayC);
    dayC = mix(dayC, snowC, snowA * relief.x * 0.92 * (1.0 - water));
    // Concentration 15 % and up, fading in toward full cover.
    iceA = smoothstep(0.15, 0.80, si.g);
    dayC = mix(dayC, vec3(0.56, 0.64, 0.75), iceA * 0.92);
  }
  vec3 lit = dayC * lightCol;
  // The lights map has violet ice and ground baked in; only the lights (warm,
  // or bright) are wanted, as moonlight is worked out here.
  float lamp = max(smoothstep(-0.01, 0.06, nightRaw.r - nightRaw.b), smoothstep(0.35, 0.60, nightRaw.r));
  vec3 nightC = toLinear(nightRaw) * mix(0.12, 1.0, lamp);
  nightC *= 0.55 + nightC * 3.2;
  // City lights come on through dusk instead of switching at a hard line.
  float night = (1.0 - smoothstep(-0.07, 0.05, muGeo)) * uLights;
  vec3 moon = vec3(0.016, 0.027, 0.040) * uMoonBright * max(dot(N, normalize(uMoonDir)), 0.0) * (1.0 - day);
  vec3 color = lit * EXPOSURE + nightC * night + dayC * moon;
  if (uSpecOn > 0.5) {
    float ocean = water * (1.0 - iceA);
    vec3 V = normalize(cameraPosition - vWorld);
    vec3 H = normalize(V + L);
    // Sun glint (Cox and Munk 1954): each patch of sea is countless small
    // facets, tilted more the harder the wind blows. The wind is the model's
    // real 10 m wind; until it has loaded, the world's average, 7 m/s.
    float w10 = texture2D(uModel, gridUv()).g * 25.0;
    if (w10 < 0.05) w10 = 7.0;
    float s2 = 0.003 + 0.00512 * w10;
    float cb = max(dot(Ng, H), 0.05);
    float cb2 = cb * cb;
    float muV = max(dot(Ng, V), 0.0);
    float fres = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
    float glint = fres * exp(-(1.0 - cb2) / cb2 / (s2 * 0.36)) / (4.0 * s2 * cb2 * cb2 * max(muV, 0.12));
    color += vec3(1.0, 0.93, 0.80) * trans * min(glint * 2.6, 1.8) * horizon * (1.0 - 0.85 * shadow) * ocean * ecl;
    // The sky mirrored in the sea, stronger at a glancing angle.
    float skyF = 0.02 + 0.98 * pow(1.0 - muV, 5.0);
    color += vec3(0.16, 0.27, 0.46) * min(skyF, 0.35) * smoothstep(-0.05, 0.35, muGeo) * ocean * ecl;
    if (uTideVis > 0.5) {
      float pm = dot(normalize(vNormal), normalize(uMoonDir));
      float ps = dot(normalize(vNormal), normalize(uSunDir));
      float eta = uMoonAmp * (1.5 * pm * pm - 0.5) + uSunAmp * (1.5 * ps * ps - 0.5);
      float meters = eta * 6378137.0 * (0.7 / 0.6);
      float t = clamp(meters / 0.55, -1.0, 1.0);
      vec3 tideCol = mix(vec3(0.20, 0.45, 0.85), vec3(0.85, 0.38, 0.22), t * 0.5 + 0.5);
      color = mix(color, tideCol, ocean * 0.32);
    }
  }
  gl_FragColor = vec4(earthTone(color), 1.0);
  logFrag();
}
`
  );
  // The air, as single scattering worked out along each line of sight
  // (Rayleigh, haze and ozone, at their real densities and heights): the blue
  // veil over the ground, the thin bright limb fading into space, and the
  // orange-to-blue band at the terminator all come from the same sum.
  let ATMO_VERT = (
    /* glsl */
    `
attribute vec2 latlon;
varying vec3 vP;
varying vec3 vCam;
${DEFORM}
${LOG_VERT}
void main() {
  vec3 p = earthSurface(latlon.x, latlon.y);
  vP = p;
  vCam = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  logVert();
}
`
  );
  let ATMO = (
    /* glsl */
    `
precision highp float;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform float uExag;
uniform float uMoonAmp;
uniform float uSunAmp;
uniform float uGain;
varying vec3 vP;
varying vec3 vCam;
${LOG_FRAG}
${MOON_ECLIPSE}
${EARTH_TONE}
const float RG = 6378.137;
const float RT = 6478.137;
const vec3 BR = vec3(5.8e-3, 13.5e-3, 33.1e-3); // Rayleigh, per km at sea level
const vec3 BO = vec3(0.65e-3, 1.88e-3, 0.085e-3); // ozone, at its peak
const float BM = 3.0e-3; // haze
// Air between a point and space along a slanted line, in scale heights
// (Schueler's fit to the Chapman function); x is the radius in scale heights.
float airMass(float x, float mu) {
  float c = sqrt(1.5708 * x);
  float a = c / ((c - 1.0) * abs(mu) + 1.0);
  if (mu >= 0.0) return a;
  float x0 = x * sqrt(max(0.0, 1.0 - mu * mu));
  return 2.0 * sqrt(1.5708 * x0) * exp(min(x - x0, 60.0)) - a;
}
vec3 sunAt(float r, float mu, float dR, float dM) {
  float s = r * sqrt(max(0.0, 1.0 - mu * mu)) / (RG + 25.0);
  vec3 tau = BR * 8.0 * dR * airMass(r / 8.0, mu)
           + BM * 1.1 * 1.2 * dM * airMass(r / 1.2, mu)
           + BO * 15.0 / sqrt(max(0.004, 1.0 - s * s));
  return exp(-min(tau, vec3(80.0)));
}
void main() {
  // The ellipsoid (and any exaggerated tide) scaled to a sphere: its 21 km of
  // flattening is more than the air is deep.
  vec3 k = vec3(1.0, 1.00336409, 1.0);
  if (uExag > 1.5) {
    vec3 n = normalize(vP);
    float pm = dot(n, normalize(uMoonDir)), ps = dot(n, normalize(uSunDir));
    k /= 1.0 + uExag * (uMoonAmp * (1.5 * pm * pm - 0.5) + uSunAmp * (1.5 * ps * ps - 0.5));
  }
  vec3 q = vP * k;
  vec3 d = normalize(q - vCam * k);
  vec3 S = normalize(uSunDir * k);
  // m: where the line of sight passes closest to the centre.
  vec3 m = q - d * dot(q, d);
  float rm = length(m);
  float px = max(fwidth(rm), 0.01);
  if (rm >= RT) discard;
  float hx = sqrt((RT - rm) * (RT + rm));
  float hg = rm < RG ? sqrt((RG - rm) * (RG + rm)) : 0.0;
  float cs = dot(d, S);
  float phR = 0.0596831 * (1.0 + cs * cs);
  float phM = 0.0795775 * 0.4224 / pow(1.5776 - 1.52 * cs, 1.5);
  vec3 sum = vec3(0.0);
  float odR = 0.0, odM = 0.0;
  float far = smoothstep(-px, px, rm - RG);
  // Down to the ground (or the closest point), then out the other side where
  // the ground is not in the way. Steps bunch up where the air is thick.
  for (int j = 0; j < 2; j++) {
    if (j == 1 && far <= 0.0) break;
    float w = j == 0 ? 1.0 : far;
    float h0 = j == 0 ? hg : 0.0;
    for (int i = 0; i < STEPS; i++) {
      float u = (float(i) + 0.5) / float(STEPS);
      if (j == 0) u = 1.0 - u;
      float t = h0 + (hx - h0) * u * u;
      float dt = 2.0 * u * (hx - h0) / float(STEPS);
      float r = sqrt(rm * rm + t * t);
      float h = max(0.0, r - RG);
      float dR = exp(-h / 8.0), dM = exp(-h / 1.2);
      vec3 p = m + d * (j == 0 ? -t : t);
      odR += dR * dt * 0.5;
      odM += dM * dt * 0.5;
      vec3 view = exp(-(BR * odR + BM * 1.1 * odM));
      odR += dR * dt * 0.5;
      odM += dM * dt * 0.5;
      sum += w * dt * view * sunAt(r, dot(p, S) / r, dR, dM) * (BR * dR * phR + BM * dM * phM);
    }
  }
  // Looking straight down the ground map already holds some of the sea's and
  // air's blue, and layers are mixed after gamma, which overstates a thin
  // veil: less of it there, all of it toward the edge of the disc.
  float down = hg / RG;
  vec3 col = sum * 3.14159265 * uGain * mix(1.35, 0.20, smoothstep(0.0, 0.75, down));
  col *= moonEclipse(vP, normalize(uSunDir));
  if (max(col.r, max(col.g, col.b)) < 2e-5) discard;
  col = earthTone(col);
  // A grain finer than one grey level, so the long fade does not band.
  float g = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  gl_FragColor = vec4(max(col + g / 255.0, vec3(0.0)), 1.0);
  logFrag();
}
`
  );
  let loadTex = function loadTex(url, color) {
    return new Promise((resolve) => {
      const loader = new TextureLoader();
      loader.load(url, (tex) => resolve(polishTexture(tex, color)), void 0, () => resolve(null));
    });
  };
  let hdPromise;
  let hdMap = function hdMap() {
    if (!hdPromise) {
      hdPromise = fetch("textures/hd.json").then((res) => res.ok ? res.json() : {}).catch(() => ({}));
    }
    return hdPromise;
  };
  let loadFirst = async function loadFirst(stem, color, quality) {
    const hd = await hdMap();
    const names = [];
    if ((quality | 0) >= 3 && hd[`${stem}-16k`]) names.push(`textures/${hd[`${stem}-16k`]}`);
    // (An 8K map takes about 170 MB of graphics memory: Ultra only.)
    if ((quality | 0) >= 3 && !state.performanceMode && hd[`${stem}-8k`]) names.push(`textures/${hd[`${stem}-8k`]}`);
    names.push(`textures/${stem}.jpg`);
    for (const url of names) {
      const tex = await loadTex(url, color);
      if (tex && tex.image && tex.image.width > 2) return tex;
    }
    return null;
  };
  let Earth = class extends Body2 {
    constructor(parent) {
      super("earth", parent);
      this.quality = -1;
      this.dayTex = null;
      this.nightTex = null;
      this.specTex = null;
      this.normalTex = null;
      this.cloudTex = placeholder(0, 0, 0, 0);
      this.group.name = "Earth";
      this._texTier = -1;
      this.setQuality(state.quality | 0);
      this._loadBase();
    }
    async _loadBase() {
      const q = this.quality | 0;
      const [day, night, spec, normal] = await Promise.all([
        loadFirst("earth-day", true, q),
        loadFirst("earth-night", true, q),
        loadFirst("earth-specular", false, 1),
        loadFirst("earth-normal", false, q)
      ]);
      if (!this.reliefTex) {
        const relief = await loadTex("textures/earth-relief.jpg", false);
        if (relief) {
          relief.format = RGFormat;
          this.reliefTex = relief;
          this.surf.uniforms.uRelief.value = relief;
        }
      }
      this._texTier = q >= 3 ? 3 : q >= 2 ? 2 : 1;
      if (day) {
        this.dayTex = day;
        this.surf.uniforms.uDay.value = day;
      }
      if (night) {
        this.nightTex = night;
        this.surf.uniforms.uNight.value = night;
      }
      // (Performance pass) Single-channel maps stored as such: the specular
      // mask is read as .r only (R8); the normal map's z is rebuilt from x
      // and y (RG8). A quarter and a half of the GPU memory, same picture.
      if (spec) spec.format = RedFormat;
      if (normal) normal.format = RGFormat;
      if (spec) {
        this.specTex = spec;
        this.surf.uniforms.uSpec.value = spec;
      }
      if (normal) {
        this.normalTex = normal;
        this.surf.uniforms.uNormal.value = normal;
      }
      this._reportMemory();
    }
    _reportMemory() {
      const textures = [this.dayTex, this.nightTex, this.specTex, this.normalTex, this.cloudTex];
      let bytes = 0;
      const info = [];
      for (const tex of textures) {
        const img = tex && tex.image, size = tex && tex.userData.size;
        const w = size ? size[0] : img && (img.width || img.image && img.image.width) || 0;
        const h = size ? size[1] : img && (img.height || img.image && img.image.height) || 0;
        if (!w || !h) continue;
        const n = Math.round(w * h * 4 * 4 / 3);
        bytes += n;
        info.push({ w, h, bytes: n });
      }
      if (window.__earth) {
        window.__earth.textures = info;
        window.__earth.vramBytes = bytes;
      }
    }
    setQuality(level) {
      const q = QUALITY[Math.max(0, Math.min(3, level | 0))];
      if (this.quality === level && this.surf) {
        this.surf.uniforms.uBump.value = q.bump;
        this.surf.uniforms.uSpecOn.value = q.spec;
        this.surf.uniforms.uSharpen.value = level > 0 ? 0.2 : 0;
        return;
      }
      const prev = this.quality;
      this.quality = level;
      const tierOf = (n) => n >= 3 ? 3 : n >= 2 ? 2 : 1;
      if (prev !== -1 && tierOf(level) !== tierOf(prev)) this._loadBase();
      const geo = makeSphere(q.seg[0], q.seg[1]);
      const prevDay = this.dayTex || (this.surf ? this.surf.uniforms.uDay.value : placeholder(12, 28, 64, 255));
      const prevNight = this.nightTex || (this.surf ? this.surf.uniforms.uNight.value : placeholder(0, 0, 0, 255));
      if (this.surface) this.group.remove(this.surface);
      if (this.atmoMesh) this.group.remove(this.atmoMesh);
      this.surf = new ShaderMaterial({
        uniforms: {
          uDay: { value: prevDay },
          uNight: { value: prevNight },
          uSpec: { value: this.specTex || placeholder(255, 255, 255, 255) },
          uNormal: { value: this.normalTex || placeholder(128, 128, 255, 255) },
          uCloud: { value: this.cloudTex },
          uLights: { value: 1 },
          uBump: { value: q.bump },
          uSpecOn: { value: q.spec },
          uMoonBright: { value: 0 },
          uTideVis: { value: 0 },
          uCloudShadow: { value: 1 },
          // (Filled in by Clouds.update, js/earth/clouds-aurora-lightning.js.)
          uFlow: { value: placeholder(128, 128, 0, 255) },
          uWind: { value: placeholder(128, 128, 0, 255) },
          uModel: { value: placeholder(0, 0, 0, 255) },
          uAge: { value: 0 },
          uAdvect: { value: 0 },
          uDetail: { value: placeholder(0, 0, 0, 0) },
          uDetailBox: { value: new Vector4() },
          uDetailOn: { value: 0 },
          uDetailNight: { value: 0 },
          uSharpen: { value: level > 0 ? 0.2 : 0 },
          uSnow: { value: this.snowTex || placeholder(0, 0, 0, 0) },
          uSnowOn: { value: this.snowTex ? 1 : 0 },
          uRelief: { value: this.reliefTex || placeholder(255, 128, 128, 255) },
          uSunDir: { value: new Vector3() },
          uMoonDir: { value: new Vector3() },
          uMoonAmp: { value: 0 },
          uSunAmp: { value: 0 },
          uShell: { value: 0 },
          logDepthBufFC: { value: 1 }
        },
        vertexShader: VERT,
        fragmentShader: SURF
      });
      bindDeform(this.surf, 0);
      this.surf.uniforms.uSunDir = deform.uSunDir;
      this.surf.uniforms.uMoonDir = deform.uMoonDir;
      this.surf.uniforms.uMoonAmp = deform.uMoonAmp;
      this.surf.uniforms.uSunAmp = deform.uSunAmp;
      this.surface = new Mesh(geo, this.surf);
      this.surface.frustumCulled = false;
      this.surface.renderOrder = 0;
      this.group.add(this.surface);
      this.currentGeo = geo;
      this.atmo = new ShaderMaterial({
        defines: { STEPS: [6, 7, 10, 14][Math.max(0, Math.min(3, level | 0))] },
        uniforms: {
          uGain: { value: 1 },
          uSunDir: deform.uSunDir,
          uShell: { value: 0 },
          logDepthBufFC: { value: 1 },
          uExag: deform.uExag,
          uMoonAmp: deform.uMoonAmp,
          uSunAmp: deform.uSunAmp,
          uMoonDir: deform.uMoonDir,
          uRadiusKm: deform.uRadiusKm
        },
        vertexShader: ATMO_VERT,
        fragmentShader: ATMO,
        transparent: true,
        depthWrite: false,
        // Screen: the air's light is added, but never past white.
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcColorFactor,
        side: FrontSide
      });
      bindDeform(this.atmo, 101);
      this.atmo.uniforms.uSunDir = deform.uSunDir;
      this.atmoMesh = new Mesh(geo, this.atmo);
      this.atmoMesh.frustumCulled = false;
      this.atmoMesh.renderOrder = 4;
      this.group.add(this.atmoMesh);
      this._geo = geo;
    }
    setDayTexture(tex) {
      polishTexture(tex, true);
      this.dayTex = tex;
      this.surf.uniforms.uDay.value = tex;
      this._reportMemory();
    }
    setSnowTexture(tex) {
      if (this.snowTex && this.snowTex !== tex) this.snowTex.dispose();
      this.snowTex = tex;
      this.surf.uniforms.uSnow.value = tex || placeholder(0, 0, 0, 0);
      this.surf.uniforms.uSnowOn.value = tex ? 1 : 0;
    }
    setCloudTexture(tex) {
      polishTexture(tex, false);
      this.cloudTex = tex;
      this.surf.uniforms.uCloud.value = tex;
      this._reportMemory();
    }
    update(sky2, settings) {
      deform.uExag.value = bulgeExaggeration();
      deform.uMoonAmp.value = sky2.moonAmp;
      deform.uSunAmp.value = sky2.sunAmp;
      deform.uMoonDir.value.copy(sky2.moonDir);
      deform.uSunDir.value.copy(sky2.sunDir);
      if (sky2.moonDistKm) deform.uMoonPos.value.copy(sky2.moonDir).multiplyScalar(sky2.moonDistKm);
      if (sky2.sunDistKm) deform.uSunAng.value = 696e3 / sky2.sunDistKm;
      this.surf.uniforms.uLights.value = settings.showLights ? 1 : 0;
      this.surf.uniforms.uMoonBright.value = sky2.moonBright;
      this.surf.uniforms.uTideVis.value = settings.showTide ? 1 : 0;
      this.surf.uniforms.uCloudShadow.value = settings.showClouds && settings.cloudSource !== 2 ? 1 : 0;
      this.atmoMesh.visible = settings.quality > 0;
      const ex = bulgeExaggeration();
      if (!this.moonLine) {
        this.moonLine = new Line(
          new BufferGeometry(),
          new LineBasicMaterial({ color: 11056324, transparent: true, opacity: 0.45 })
        );
        this.group.add(this.moonLine);
      }
      this.moonLine.visible = ex > 20;
      if (ex > 20) {
        const tip = sky2.moonDir.clone().multiplyScalar(12e3);
        this.moonLine.geometry.setFromPoints([new Vector3(0, 0, 0), tip]);
      }
    }
  };
  let placeholder = function placeholder(r, g, b, a) {
    const c = document.createElement("canvas");
    c.width = 2;
    c.height = 2;
    const g2 = c.getContext("2d");
    g2.fillStyle = `rgba(${r},${g},${b},${a / 255})`;
    g2.fillRect(0, 0, 2, 2);
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    return tex;
  };

