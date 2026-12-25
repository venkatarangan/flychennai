/** All world shaders. One material per kind (ground has one instance per tile for its textures, sharing one program). */
import * as THREE from "three";

/** Uniforms shared by reference between every world material; World updates the values. */
export function makeUniforms() {
  return {
    uTime: { value: 0 },
    uNight: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color() },
    uZenith: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uWater: { value: new THREE.Color() },
    uFoam: { value: new THREE.Color() },
    /** irradiance on flat ground / PI, to light the far land like the Lambert tiles */
    uLandLight: { value: new THREE.Color() },
    /** 1 = the satellite look */
    uPhoto: { value: 0 },
  };
}
export type Uniforms = ReturnType<typeof makeUniforms>;

const NOISE = /* glsl */ `
float fcHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float fcNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fcHash(i), fcHash(i + vec2(1, 0)), f.x), mix(fcHash(i + vec2(0, 1)), fcHash(i + 1.0), f.x), f.y);
}
/* noise that settles to its mean once a cell is smaller than a couple of pixels */
float fcNoiseAA(vec2 p) {
  float fw = max(fwidth(p.x), fwidth(p.y));
  return mix(fcNoise(p), 0.5, smoothstep(0.35, 0.9, fw));
}
`;

const WATER = /* glsl */ `
uniform float uTime;
uniform float uNight;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uWater;
uniform vec3 uFoam;
/* value noise with its gradient, so waves have no preferred direction */
vec2 fcWave(vec2 p, mat2 turn, float len, vec2 drift) {
  vec2 q = turn * p / len + drift * uTime / len;
  vec2 i = floor(q), f = fract(q);
  vec2 u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  float a = fcHash(i), b = fcHash(i + vec2(1, 0)), c = fcHash(i + vec2(0, 1)), d = fcHash(i + 1.0);
  vec2 g = du * vec2(mix(b - a, d - c, u.y), mix(c - a, d - b, u.x));
  vec2 w = fwidth(q);
  return (g * turn) * (1.0 - smoothstep(0.25, 0.8, max(w.x, w.y)));
}
vec3 fcWater(vec2 p, vec3 camPos, float y, float calm, float shadow) {
  vec3 v = camPos - vec3(p.x, y, p.y);
  float dist = length(v);
  v /= dist;
  vec2 g = fcWave(p, mat2(0.80, 0.60, -0.60, 0.80), 31.0, vec2(3.1, 1.3)) * 0.05
         + fcWave(p, mat2(0.29, -0.96, 0.96, 0.29), 13.0, vec2(-1.2, 2.4)) * 0.055
         + fcWave(p, mat2(-0.91, 0.42, -0.42, -0.91), 6.3, vec2(2.0, -0.6)) * 0.055
         + fcWave(p, mat2(-0.17, -0.98, 0.98, -0.17), 2.7, vec2(0.4, 1.5)) * 0.06
         + fcWave(p, mat2(0.62, 0.78, -0.78, 0.62), 1.1, vec2(-0.9, -0.5)) * 0.045;
  g *= calm * (0.55 + 0.7 * fcNoiseAA(p * 0.017 + uTime * 0.03));
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  float nv = max(dot(n, v), 0.0);
  float fres = 0.03 + 0.97 * pow(1.0 - nv, 4.0);
  vec3 r = reflect(-v, n);
  vec3 sky = mix(uHorizon, uZenith, pow(clamp(r.y, 0.0, 1.0), 0.45));
  float swell = fcNoiseAA(p * 0.006 + vec2(uTime * 0.008, 0.0));
  vec3 body = uWater * (0.88 + 0.22 * swell);
  vec3 col = mix(body, sky, clamp(fres * 0.85, 0.0, 1.0));
  float rs = max(dot(r, uSunDir), 0.0);
  float rough = smoothstep(150.0, 2500.0, dist);
  float spark = fcNoiseAA(p * 0.55 + uTime * 0.7) * fcNoiseAA(p * 0.21 - uTime * 0.4);
  col += uSunColor * shadow * (pow(rs, mix(220.0, 60.0, rough)) * mix(0.2 + 2.2 * spark, 0.42, rough) + pow(rs, 18.0) * 0.09);
  return col;
}
`;

const worldVarying = (shader: { vertexShader: string; fragmentShader: string }) => {
  shader.vertexShader = "varying vec3 vFcWorld;\n" + shader.vertexShader.replace(
    "#include <project_vertex>",
    "#include <project_vertex>\n vFcWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;",
  );
  shader.fragmentShader = "varying vec3 vFcWorld;\n" + shader.fragmentShader;
};

export function groundMaterial(u: Uniforms, map: THREE.Texture, mask: { value: THREE.Texture }) {
  const m = new THREE.MeshLambertMaterial({ map });
  m.userData.mask = mask;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uMask: mask });
    worldVarying(sh);
    sh.fragmentShader = "uniform sampler2D uMask;\n" + NOISE + WATER + sh.fragmentShader
      .replace("#include <map_fragment>", /* glsl */ `#include <map_fragment>
        vec2 wp = vFcWorld.xz;
        {
          // what lies here, judged from the painted colour: growth, warm bare ground, or grey paving and road
          vec3 c = diffuseColor.rgb;
          float green = smoothstep(0.004, 0.05, c.g - max(c.r, c.b));
          // pale sand is left smooth: it has its own tracks and tones
          float earth = smoothstep(0.015, 0.09, c.r - c.b) * (1.0 - green) * (1.0 - 0.75 * smoothstep(0.38, 0.55, c.g));
          // each scale turned differently, so no lattice shows
          float pebble = fcNoiseAA(mat2(4.3, 1.9, -1.9, 4.3) * wp) - 0.5;
          float clod = fcNoiseAA(mat2(0.71, -0.62, 0.62, 0.71) * wp) - 0.5;
          float yard = fcNoiseAA(mat2(0.11, 0.21, -0.21, 0.11) * wp + 17.0) - 0.5;
          float broad = fcNoiseAA(mat2(0.052, -0.031, 0.031, 0.052) * wp + 41.0) - 0.5;
          float rough = 0.35 + 0.65 * max(earth, green);
          float shade = (clod * 0.2 + pebble * 0.36) * rough + pebble * 0.1 + yard * 0.14 + broad * 0.12;
          // clumps of leaves, stones and litter
          shade += green * (clod * 0.3 + yard * 0.2);
          c *= 1.0 + shade;
          // dry grass and reddish soil in drifts
          c = mix(c, c * vec3(0.93, 1.02, 0.68), earth * clamp(yard * 2.0 - broad, 0.0, 0.65));
          c = mix(c, c * vec3(1.06, 0.93, 0.82), earth * clamp(broad * 1.8 + clod, 0.0, 0.55));
          diffuseColor.rgb = c;
        }`)
      .replace("#include <opaque_fragment>", /* glsl */ `
        vec3 mk = texture2D(uMask, vMapUv).rgb;
        float wet = smoothstep(0.3, 0.7, mk.r);
        // ocean shore proximity from a blurred mip, for surf
        float near = textureLod(uMask, clamp(vMapUv, 0.007, 0.993), 2.6).b;
        float ocean = smoothstep(0.3, 0.7, mk.b);
        if (wet > 0.001) {
          float shadow = 1.0;
          #ifdef USE_SHADOWMAP
          #if NUM_DIR_LIGHT_SHADOWS > 0
          shadow = getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, directionalLightShadows[0].shadowIntensity,
            directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0]);
          #endif
          #endif
          vec3 wc = fcWater(wp, cameraPosition, vFcWorld.y, mix(0.45, 1.0, ocean), shadow);
          wc *= mix(0.8, 1.0, shadow);
          if (ocean > 0.001) {
            float surf = smoothstep(0.99, 0.6, near);
            float roll = 0.55 + 0.45 * sin(near * 34.0 + uTime * 1.5 + fcNoise(wp * 0.05) * 6.0);
            float foam = surf * smoothstep(0.45, 0.9, roll * (0.5 + fcNoiseAA(wp * 0.35 + uTime * 0.25)));
            wc = mix(wc, mix(wc, vec3(0.16, 0.42, 0.40) * uFoam * 1.6, 0.5), smoothstep(1.0, 0.55, near));
            wc = mix(wc, uFoam, foam * ocean);
          }
          outgoingLight = mix(outgoingLight, wc, wet);
        }
        // a little spill from doors and compounds, so lanes never go black
        outgoingLight += diffuseColor.rgb * vec3(0.045, 0.032, 0.028) * uNight * (1.0 - wet);
        // lamps come up late: faint at dusk, full at night
        float lampOn = pow(uNight, 2.6);
        float lamps = max(mk.g - 0.02, 0.0);
        outgoingLight += vec3(1.0, 0.40, 0.07) * lamps * 0.85 * lampOn;
        float tail = smoothstep(0.05, 0.09, mk.b) * (1.0 - smoothstep(0.15, 0.19, mk.b));
        float head = smoothstep(0.16, 0.22, mk.b) * (1.0 - smoothstep(0.27, 0.3, mk.b));
        // (the ocean's soft edge passes through the same values, so require the faint base light of a main road)
        outgoingLight += (vec3(0.75, 0.035, 0.02) * tail + vec3(1.0, 0.92, 0.75) * head) * lampOn * (1.0 - wet) * step(0.022, mk.g);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => "fc-ground";
  return m;
}

export function buildingMaterial(u: Uniforms) {
  const m = new THREE.MeshLambertMaterial({ flatShading: true });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uNight: u.uNight, uZenith: u.uZenith, uHorizon: u.uHorizon, uPhoto: u.uPhoto });
    sh.vertexShader = /* glsl */ `
      attribute float aH;
      attribute vec4 aInfo;
      varying vec3 vLoc;
      varying vec3 vB;   // height above ground, seed, kind (+32 main road, +64 sober)
      varying float vRoof;
      flat varying vec2 vOrigin;
      flat varying vec3 vPack; // last two info bytes of the provoking vertex, and its roof flag
    ` + sh.vertexShader
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = vec3(0.0, 1.0, 0.0);")
      .replace("#include <begin_vertex>", /* glsl */ `#include <begin_vertex>
        vLoc = position * 0.05;
        vOrigin = vLoc.xz;
        vRoof = step(127.5, aInfo.y);
        vB = vec3(aH * 0.05, aInfo.x, aInfo.y - 128.0 * vRoof);
        vPack = vec3(aInfo.zw, vRoof);`);
    sh.fragmentShader = /* glsl */ `
      uniform float uNight;
      uniform float uPhoto;
      uniform vec3 uZenith, uHorizon;
      varying vec3 vLoc;
      varying vec3 vB;
      varying float vRoof;
      flat varying vec2 vOrigin;
      flat varying vec3 vPack;
    ` + NOISE + /* glsl */ `
      vec3 fcLin(float r, float g, float b) { return pow(vec3(r, g, b) / 255.0, vec3(2.2)); }
      // mostly whites, creams and weathered greys; a quarter pastel; a few stronger colours
      vec3 fcPaint(float t) {
        if (t < 0.17) return fcLin(238., 236., 229.);
        if (t < 0.32) return fcLin(232., 224., 203.);
        if (t < 0.43) return fcLin(224., 220., 211.);
        if (t < 0.50) return fcLin(192., 186., 174.);
        if (t < 0.57) return fcLin(212., 228., 234.);  // blue lime wash
        if (t < 0.61) return fcLin(206., 204., 198.);
        if (t < 0.69) return fcLin(230., 204., 138.);  // ochre lime wash
        if (t < 0.76) return fcLin(226., 186., 158.);
        if (t < 0.82) return fcLin(178., 207., 184.);
        if (t < 0.87) return fcLin(172., 197., 218.);
        if (t < 0.92) return fcLin(208., 172., 174.);
        if (t < 0.96) return fcLin(184., 134., 112.);
        return fcLin(144., 168., 190.);
      }
      // large and tall blocks
      vec3 fcSober(float t) {
        if (t < 0.25) return fcLin(234., 233., 228.);
        if (t < 0.45) return fcLin(224., 214., 192.);
        if (t < 0.62) return fcLin(230., 224., 208.);
        if (t < 0.76) return fcLin(188., 184., 175.);
        if (t < 0.88) return fcLin(170., 172., 174.);
        return fcLin(146., 170., 188.);
      }
      vec3 fcTerrace(float t) {
        if (t < 0.30) return fcLin(198., 195., 188.);
        if (t < 0.60) return fcLin(220., 215., 203.);
        if (t < 0.77) return fcLin(172., 169., 162.);
        if (t < 0.85) return fcLin(204., 194., 174.);
        return fcLin(178., 130., 108.);
      }
      float fcBox(float x, float a, float b, float fw) {
        return clamp((x - a) / fw + 0.5, 0.0, 1.0) * clamp((b - x) / fw + 0.5, 0.0, 1.0);
      }
    ` + sh.fragmentShader
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n totalEmissiveRadiance += fcGlow;")
      .replace("#include <color_fragment>", /* glsl */ `#include <color_fragment>
        vec3 fcGlow = vec3(0.0);
        {
          float h = vB.x;
          float seed = floor(vB.y + 0.5), kind = floor(vB.z + 0.5);
          float big = step(63.5, kind);
          kind -= 64.0 * big;
          float main = step(31.5, kind);
          kind -= 32.0 * main;
          float word = floor(vPack.x + 0.5) * 256.0 + floor(vPack.y + 0.5);
          // walls end their triangles on a wall vertex, whose word is the building's height
          float top = word * 0.1;
          float r1 = fcHash(vec2(seed, 1.7)), r2 = fcHash(vec2(seed, 9.2)), r3 = fcHash(vec2(seed, 23.4));
          vec3 wall = fcPaint(r1);
          if (kind == 2.0) wall = r2 < 0.35 ? fcLin(150., 176., 196.) : r2 < 0.6 ? fcLin(198., 208., 214.) : wall;
          else if (kind == 3.0) wall = mix(fcLin(200., 196., 186.), wall, 0.25);
          else if (kind == 4.0) wall = r2 < 0.4 ? fcLin(248., 236., 208.) : r2 < 0.6 ? fcLin(232., 164., 104.) : fcLin(246., 246., 240.);
          else if (kind == 5.0) wall = r2 < 0.4 ? fcLin(196., 106., 82.) : fcLin(236., 214., 176.);
          else if (kind == 6.0) wall = fcLin(212., 196., 166.);
          if (big > 0.5 && kind != 4.0) wall = fcSober(r1);
          vec3 col = wall;
          if (vRoof > 0.999) {
            col = fcTerrace(big > 0.5 ? r3 * 0.84 : r3);
            if (kind == 3.0) col = (r2 < 0.8 || big > 0.5 ? fcLin(156., 164., 170.) : fcLin(168., 132., 112.)) * (0.88 + 0.24 * step(0.5, fract((vLoc.x + vLoc.z) * 0.35)) * (1.0 - smoothstep(0.2, 0.5, fwidth(vLoc.x * 0.35))));
            else if (kind == 6.0) col = r2 < 0.45 ? fcLin(166., 134., 88.) : r2 < 0.65 ? fcLin(100., 140., 188.) : fcLin(180., 98., 68.);
            else if (kind == 4.0) col = r2 < 0.5 ? fcLin(214., 160., 96.) : fcLin(232., 226., 212.);
            if (vPack.z > 0.5 && word > 0.5) {
              // the colour the satellite saw here: red 5, green 5, blue 4 bits, weight 2
              vec3 sat = vec3(floor(word / 2048.0) / 31.0, mod(floor(word / 64.0), 32.0) / 31.0, mod(floor(word / 4.0), 16.0) / 15.0);
              // build.ts squeezed the brightness into the roofs' own range: the satellite look opens it again
              float light = dot(sat, vec3(0.3, 0.59, 0.11));
              vec3 real = clamp(sat - light + 0.55 + (light - 0.69) * 1.35, 0.1, 1.0);
              col = mix(col, pow(mix(sat, real, uPhoto), vec3(2.2)), mix(0.32 + 0.14 * mod(word, 4.0), 0.86, uPhoto));
            }
            float grime = fcNoiseAA(vLoc.xz * 0.28 + seed) * 0.6 + fcNoiseAA(vLoc.xz * 1.3) * 0.4;
            col *= 0.8 + 0.34 * grime;
            // repaired patches and damp stains on big terraces
            float patchy = fcNoiseAA(mat2(0.09, 0.05, -0.05, 0.09) * vLoc.xz + seed * 3.1);
            col *= 1.0 - 0.15 * smoothstep(0.6, 0.78, patchy) * (kind == 3.0 ? 0.4 : 1.0);
            col *= 1.0 + 0.08 * smoothstep(0.38, 0.22, patchy);
          } else {
            col *= 0.8 + 0.2 * smoothstep(0.0, 5.0, h);
            float aw = max(fwidth(h), 0.02);
            float u = length(vLoc.xz - vOrigin); // metres along the wall from its corner
            float au = max(fwidth(u), 0.02);
            float plain = step(top, 2.6) + step(3.5, kind) * step(kind, 4.5) + step(5.5, kind);
            // tall offices are glazed; flats of a few floors have balconies
            float glazed = kind == 2.0 && top > 15.0 && r2 < 0.75 ? 1.0 : big > 0.5 && top > 26.0 && kind != 4.0 && r2 < 0.3 ? 1.0 : 0.0;
            float flats = (kind == 1.0 || kind == 0.0) && top > 5.8 && top < 34.0 && r3 < (kind == 1.0 ? 0.75 : 0.45) ? 1.0 - glazed : 0.0;
            // uneven lime wash, and black streaks running down from under the coping
            col *= 0.93 + 0.14 * fcNoiseAA(vec2(u * 0.45 + seed, h * 0.6));
            float streak = fcNoiseAA(vec2(u * 2.3 + seed * 1.7, h * 0.22));
            float run = (1.0 - smoothstep(0.1, 1.2 + 2.2 * r3, top - h)) * step(h, top) * (1.0 - glazed);
            col *= 1.0 - run * (0.12 + 0.34 * smoothstep(0.45, 0.85, streak)) * vec3(0.85, 0.95, 1.1);
            col *= 1.0 - 0.22 * (1.0 - smoothstep(0.15, 1.3, h + streak - 0.5)) * (1.0 - glazed);
            // slab edge at the roof line, and the parapet coping above it
            col = mix(col, mix(col, vec3(0.86, 0.84, 0.78), 0.65), max(fcBox(h, top - 0.22, top + 0.04, aw), fcBox(h, top + 0.66, top + 2.0, aw)));
            if (plain < 0.5) {
              float bay = glazed > 0.5 ? 1.5 : kind == 2.0 ? 1.7 : flats > 0.5 ? 2.5 + r2 * 0.9 : 2.3 + r2 * 1.1;
              vec2 g = vec2(u / bay, h / 3.1);
              vec2 fw = max(fwidth(g), vec2(1e-3));
              vec2 f = fract(g);
              vec2 cell = floor(g);
              float floors = max(1.0, floor((top - 0.2) / 3.1));
              float below = clamp((floors - g.y) / fw.y + 0.5, 0.0, 1.0);
              vec4 box = glazed > 0.5 ? vec4(0.04, 0.96, 0.22, 0.97) : kind == 2.0 ? vec4(0.06, 0.94, 0.3, 0.82) : kind == 3.0 ? vec4(0.3, 0.7, 0.55, 0.78) : vec4(0.24, 0.76, 0.3, 0.74);
              float cover = (box.y - box.x) * (box.w - box.z);
              float win = fcBox(f.x, box.x, box.y, fw.x) * fcBox(f.y, box.z, box.w, fw.y);
              float fade = smoothstep(0.2, 0.55, max(fw.x, fw.y));
              float sharp = below * (1.0 - fade);
              float w = mix(win, cover, fade) * below;
              vec3 glass = kind == 2.0 ? fcLin(74., 112., 140.) : fcLin(78., 88., 100.);
              if (glazed > 0.5) {
                // curtain wall: tinted panes mirroring the sky, pale frames, floor spandrels
                glass = r1 < 0.45 ? fcLin(70., 118., 138.) : r1 < 0.75 ? fcLin(66., 96., 134.) : fcLin(96., 112., 108.);
                float pane = fcHash(cell + seed);
                vec3 sky = mix(uHorizon, uZenith, 0.25 + 0.5 * clamp(h / max(top, 1.0), 0.0, 1.0));
                glass = mix(glass, sky, (0.22 + 0.22 * mix(pane, 0.5, fade)) * (1.0 - 0.6 * uNight));
                col = mix(mix(fcLin(186., 192., 196.), fcLin(108., 122., 134.), step(0.5, r3)), glass, w * 0.96);
              } else {
                float band = kind == 2.0 || r3 < 0.35 ? fcBox(f.y, 0.92, 1.1, fw.y) * sharp : 0.0;
                col = mix(col, vec3(0.82, 0.8, 0.74), band * 0.6);
                col = mix(col, glass, w * 0.78);
                // frame and grille, the sunshade above each window and the shadow it throws
                col = mix(col, vec3(0.75, 0.73, 0.68), win * sharp * 0.5 * (fcBox(f.x, 0.485, 0.515, fw.x) + fcBox(f.y, 0.5, 0.53, fw.y)));
                float shade = fcBox(f.y, box.w, box.w + 0.09, fw.y) * fcBox(f.x, box.x - 0.09, box.y + 0.09, fw.x) * sharp;
                col *= 1.0 - 0.42 * fcBox(f.y, box.w - 0.11, box.w, fw.y) * fcBox(f.x, box.x - 0.05, box.y + 0.13, fw.x) * sharp;
                col = mix(col, vec3(0.9, 0.87, 0.8), shade);
              }
              // balconies: stacked in every other bay, above the ground floor
              if (flats > 0.5 && mod(cell.x + floor(r1 * 7.0), 2.0) < 0.5) {
                float up = step(1.0, cell.y) * sharp;
                float across = fcBox(f.x, 0.05, 0.95, fw.x) * up;
                // the door behind, in the shade of the balcony above
                col = mix(col, glass * 0.7, fcBox(f.x, 0.3, 0.7, fw.x) * fcBox(f.y, 0.08, 0.74, fw.y) * up);
                col *= 1.0 - 0.4 * fcBox(f.y, 0.7, 1.0, fw.y) * across;
                // railing: bars, or a solid parapet wall in the house colour
                float bars = mix(step(0.45, fract(u * 5.0)), 0.55, smoothstep(0.15, 0.4, au * 5.0));
                vec3 rail = r2 < 0.45 ? fcLin(62., 60., 62.) : r2 < 0.65 ? fcLin(226., 222., 212.) : wall * 0.92;
                float solid = r2 < 0.65 ? bars : 1.0;
                col = mix(col, rail, fcBox(f.y, 0.08, 0.36, fw.y) * across * solid);
                col = mix(col, rail * 1.15, fcBox(f.y, 0.35, 0.39, fw.y) * across);
                // slab, and the shadow it throws on the floor below
                col = mix(col, vec3(0.83, 0.8, 0.73), fcBox(f.y, 0.0, 0.08, fw.y) * across);
              }
              if (flats > 0.5 && mod(cell.x + floor(r1 * 7.0), 2.0) < 0.5) col *= 1.0 - 0.38 * fcBox(f.y, 0.86, 1.02, fw.y) * fcBox(f.x, 0.08, 1.0, fw.x) * step(cell.y + 1.5, floors) * sharp;

              // ground floor shop fronts
              float shops = max(kind == 2.0 || r3 > 0.86 ? 1.0 : 0.0, main);
              float shopGlow = 0.0;
              if (shops > 0.5 && kind != 3.0 && h < 3.25) {
                float x = u / 3.3 + r1;
                float fx = fract(x), sw = au / 3.3;
                float hs = fcHash(vec2(floor(x), seed + 3.0)), ht = fcHash(vec2(floor(x) + 7.0, seed));
                float detail = 1.0 - smoothstep(0.08, 0.3, sw);
                vec3 sign = hs < 0.2 ? fcLin(178., 62., 50.) : hs < 0.4 ? fcLin(40., 92., 156.) : hs < 0.55 ? fcLin(224., 170., 44.) : hs < 0.7 ? fcLin(44., 128., 90.) : hs < 0.85 ? fcLin(232., 228., 216.) : fcLin(122., 52., 112.);
                // behind: an open shop, or a rolled steel shutter
                float open = step(0.38, ht);
                float ribs = mix(step(0.55, fract(h * 7.0)), 0.45, smoothstep(0.15, 0.45, aw * 7.0));
                vec3 steel = ht < 0.12 ? fcLin(92., 112., 132.) : ht < 0.24 ? fcLin(88., 118., 96.) : fcLin(150., 148., 142.);
                vec3 goods = mix(fcLin(54., 44., 38.), sign * 0.7, step(0.62, fcNoiseAA(vec2(u * 3.0, h * 3.5) + seed)) * 0.75);
                vec3 front = mix(steel * (0.82 + 0.3 * ribs), goods, open);
                front = mix(front, col, fcBox(fx, -0.1, 0.05, sw) + fcBox(fx, 0.95, 1.1, sw));
                col = mix(col, mix(sign * 0.45 + 0.08, front, detail), fcBox(h, -1.0, 2.3, aw));
                // awning with stripes, its shadow, and the painted board above with blocks standing for letters
                col *= 1.0 - 0.45 * fcBox(h, 1.78, 2.14, aw) * detail;
                float stripe = mix(step(0.5, fract(u * 1.6)), 0.5, smoothstep(0.15, 0.4, au * 1.6));
                col = mix(col, mix(sign, vec3(0.8, 0.77, 0.7), stripe * step(ht, 0.7)), fcBox(h, 2.12, 2.42, aw) * step(0.25, fcHash(vec2(floor(x), seed + 9.0))));
                float board = fcBox(h, 2.46, 3.12, aw) * fcBox(fx, 0.04, 0.96, sw);
                vec3 ink = hs > 0.7 && hs < 0.85 ? fcLin(150., 40., 40.) : fcLin(240., 236., 220.);
                float words = fcBox(h, 2.66, 2.93, aw) * fcBox(fx, 0.16, 0.84, sw) * mix(step(0.35, fcHash(vec2(floor(u * 4.5), seed))), 0.6, smoothstep(0.12, 0.35, au * 4.5));
                col = mix(col, mix(sign, ink, words), board);
                shopGlow = open * fcBox(h, 0.0, 2.1, aw) * fcBox(fx, 0.08, 0.92, sw);
                shopGlow = mix(0.4 * fcBox(h, 0.0, 2.1, aw), shopGlow, detail) + 0.25 * board;
              }

              // about a third of windows lit, more in tall blocks. Far away each cell keeps its own
              // light; only when cells shrink below a pixel does a wall settle to its average glow.
              float rl = fcHash(cell + vec2(seed * 7.1, seed * 3.3));
              float frac = 0.16 + 0.38 * r2 + 0.12 * smoothstep(12.0, 30.0, top);
              float lit = step(rl, frac);
              float tone = fcHash(cell.yx + seed);
              vec3 lc = tone < 0.42 ? vec3(1.0, 0.76, 0.46) : tone < 0.82 ? vec3(1.0, 0.54, 0.14) : vec3(0.66, 0.84, 1.0);
              float gone = smoothstep(0.45, 1.1, max(fw.x, fw.y));
              vec3 near = lc * lit * mix(win * 1.15, cover * 1.6, fade);
              vec3 avg = vec3(0.95, 0.66, 0.36) * frac * cover * 1.5;
              fcGlow = mix(near, avg, gone) * below * uNight * (glazed > 0.5 ? 0.6 : kind == 2.0 || big > 0.5 ? 0.7 : 1.0);
              if (shops > 0.5 && kind != 3.0 && h < 3.25) {
                fcGlow = fcGlow * step(3.1, h) + (col * 1.6 + vec3(0.25, 0.17, 0.08)) * shopGlow * uNight;
              }
              // street light spilling onto the base of walls
              fcGlow += wall * vec3(1.0, 0.45, 0.14) * uNight * 0.07 * (1.0 - smoothstep(0.0, 8.0, h));
            }
            if (kind == 4.0) {
              // tiered bands of temple, church and mosque walls
              float fw = max(fwidth(h / 1.6), 1e-3);
              col = mix(col, fcLin(186., 92., 70.), fcBox(fract(h / 1.6), 0.0, 0.18, fw) * (1.0 - smoothstep(0.2, 0.5, fw)) * 0.8);
              fcGlow += vec3(1.0, 0.65, 0.3) * col * uNight * 0.28;
            }
          }
          diffuseColor.rgb = col;
        }`);
  };
  m.customProgramCacheKey = () => "fc-building";
  return m;
}

/** Trees, rooftop furniture and decks: plain flat-shaded Lambert with vertex colours. */
export function plainMaterial(side: THREE.Side = THREE.FrontSide) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side });
  return m;
}

/** Sea and far land in one plane, drawn before everything without depth writes, so nothing can z-fight with it. */
export function backdropMaterial(u: Uniforms, wide: { value: THREE.Texture }, ocean: { value: THREE.Texture }, info: { value: THREE.Vector3 }) {
  return new THREE.ShaderMaterial({
    fog: true,
    depthWrite: false,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...u, uWide: wide, uOcean: ocean, uInfo: info },
    vertexShader: /* glsl */ `
      varying vec3 vFcWorld;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vFcWorld = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uWide;
      uniform sampler2D uOcean;
      uniform vec3 uInfo;   // x0, z0, size
      uniform vec3 uLandLight;
      uniform float uPhoto;
      varying vec3 vFcWorld;
      #include <fog_pars_fragment>
      ` + NOISE + WATER + /* glsl */ `
      void main() {
        vec2 wp = vFcWorld.xz;
        vec2 uv = (wp - uInfo.xy) / uInfo.z;
        vec2 cuv = clamp(uv, 0.001, 0.999);
        float sea = smoothstep(0.35, 0.65, texture2D(uOcean, cuv).r);
        vec3 s = texture2D(uWide, cuv).rgb;
        // same warming as the near ground (paint.ts), then a speckle of roofs and trees
        float green = clamp((s.g - max(s.r, s.b)) / 0.055, 0.0, 1.0);
        s = mix(s, vec3(0.737, 0.706, 0.643), mix(0.6, 0.12, uPhoto) * (1.0 - 0.75 * green));
        float lit = dot(s, vec3(0.3, 0.59, 0.11));
        s = mix(s, mix(vec3(lit), s, 0.72 + 0.28 * green) + 0.1 * (1.0 - lit) * (1.0 - lit), uPhoto);
        vec3 alb = pow(s, vec3(2.2));
        float a = fcNoiseAA(wp / 17.0), b = fcNoiseAA(wp / 61.0 + 5.0), c = fcNoiseAA(wp / 9.0 + 11.0);
        alb *= mix(0.8 + 0.28 * a + 0.12 * b, 1.0, uPhoto * 0.7);
        alb = mix(alb, vec3(0.62, 0.55, 0.45), smoothstep(0.66, 0.9, c) * (1.0 - green) * 0.6 * (1.0 - uPhoto));
        vec3 land = alb * uLandLight;
        float dots = smoothstep(0.7, 0.95, fcNoise(wp / 13.0));
        float aa = smoothstep(0.3, 0.9, fwidth(wp.x / 13.0) + fwidth(wp.y / 13.0));
        float town = (0.35 + fcNoiseAA(wp / 700.0)) * (1.0 - green * 0.85);
        land += vec3(1.0, 0.46, 0.12) * pow(uNight, 2.6) * town * mix(dots * 0.5, 0.055, aa);
        vec3 col = land;
        if (sea > 0.001) col = mix(land, fcWater(wp, cameraPosition, 0.0, 1.0, 1.0), sea);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

export function skyMaterial(u: Uniforms) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: { ...u },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uNight;
      uniform vec3 uSunDir, uSunColor, uZenith, uHorizon;
      varying vec3 vDir;
      ` + NOISE + /* glsl */ `
      void main() {
        vec3 d = normalize(vDir);
        float y = max(d.y, 0.0);
        // the horizon band is exactly the fog colour, so distant ground melts into the sky
        float t = smoothstep(0.0, 0.55, y);
        vec3 col = mix(uHorizon, uZenith, pow(t, 0.7));
        float lift = smoothstep(0.0, 0.07, y);
        float sd = max(dot(d, uSunDir), 0.0);
        col += uSunColor * (pow(sd, 6.0) * 0.16 + pow(sd, 90.0) * 0.3) * lift * (1.0 - uNight * 0.7);
        // fair weather cloud
        if (d.y > 0.01) {
          vec2 p = d.xz / (d.y + 0.12) * 1.6 + vec2(uTime * 0.004, 0.0);
          float n = fcNoise(p) * 0.52 + fcNoise(p * 2.3 + 4.0) * 0.27 + fcNoise(p * 5.1 + 9.0) * 0.14 + fcNoise(p * 11.0) * 0.07;
          float cl = smoothstep(0.54, 0.82, n) * smoothstep(0.02, 0.2, d.y);
          vec3 cc = mix(uHorizon * 1.08 + 0.04, uSunColor, 0.18 + 0.4 * pow(sd, 3.0));
          cc = mix(cc, uHorizon * 1.35, uNight);
          col = mix(col, cc, cl * (0.7 - 0.35 * uNight));
        }
        // sun or moon disc
        float disc = smoothstep(0.99972, 0.99984, sd);
        col = mix(col, mix(uSunColor * 1.1 + 0.25, vec3(0.9, 0.92, 0.95) * (0.85 + 0.15 * fcNoise(d.xy * 300.0)), uNight), disc);
        if (uNight > 0.01) {
          vec3 c = floor(d * 210.0);
          float h = fcHash(c.xy + c.z * 17.0);
          float star = step(0.9965, h) * smoothstep(0.5, 0.1, length(fract(d * 210.0) - 0.5));
          col += vec3(0.8, 0.85, 1.0) * star * smoothstep(0.08, 0.3, y) * smoothstep(0.6, 1.0, uNight);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
