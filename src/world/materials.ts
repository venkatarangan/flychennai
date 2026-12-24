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
vec2 fcWaveGrad(vec2 p, vec2 dir, float len, float speed) {
  float k = 6.2831 / len;
  float ph = dot(p, dir) * k - uTime * speed * k;
  float fade = 1.0 - smoothstep(0.08, 0.3, fwidth(dot(p, dir)) / len);
  return dir * cos(ph) * fade;
}
vec3 fcWater(vec2 p, vec3 camPos, float y, float calm, float shadow) {
  vec3 v = camPos - vec3(p.x, y, p.y);
  float dist = length(v);
  v /= dist;
  vec2 warp = vec2(fcNoise(p * 0.037), fcNoise(p * 0.037 + 31.0)) * 13.0;
  vec2 q = p + warp;
  vec2 g = fcWaveGrad(q, vec2(-0.96, 0.28), 23.0, 4.0) * 0.055
         + fcWaveGrad(q, vec2(-0.80, -0.60), 11.0, 3.0) * 0.045
         + fcWaveGrad(q, vec2(-0.45, 0.89), 6.1, 2.3) * 0.035
         + fcWaveGrad(q, vec2(0.71, 0.70), 3.3, 1.8) * 0.025;
  g *= calm * (0.3 + 0.9 * fcNoiseAA(p * 0.045 + uTime * 0.05));
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  float nv = max(dot(n, v), 0.0);
  float fres = 0.03 + 0.97 * pow(1.0 - nv, 4.0);
  vec3 r = reflect(-v, n);
  vec3 sky = mix(uHorizon, uZenith, pow(clamp(r.y, 0.0, 1.0), 0.45));
  float swell = fcNoiseAA(p * 0.006 + vec2(uTime * 0.008, 0.0));
  float ripple = fcNoiseAA(q * vec2(0.075, 0.055) - vec2(uTime * 0.12, 0.0));
  vec3 body = uWater * (0.86 + 0.2 * swell + 0.09 * ripple);
  vec3 col = mix(body, sky, clamp(fres * 0.85, 0.0, 1.0));
  float rs = max(dot(r, uSunDir), 0.0);
  float rough = smoothstep(300.0, 3000.0, dist);
  col += uSunColor * shadow * (pow(rs, mix(420.0, 90.0, rough)) * mix(1.6, 0.5, rough) + pow(rs, 24.0) * 0.12);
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
        float grain = fcNoiseAA(wp * 0.9) * 0.45 + fcNoiseAA(wp * 0.23) * 0.3 + fcNoiseAA(wp * 0.055 + 7.0) * 0.25;
        diffuseColor.rgb *= 0.82 + 0.36 * grain;`)
      .replace("#include <opaque_fragment>", /* glsl */ `
        vec3 mk = texture2D(uMask, vMapUv).rgb;
        float wet = smoothstep(0.3, 0.7, mk.r);
        // ocean shore proximity from a blurred mip, for surf
        float near = textureLod(uMask, vMapUv, 2.6).b;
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
        // warm spill from doors, windows and compounds, so lanes never go black
        outgoingLight += diffuseColor.rgb * vec3(0.16, 0.09, 0.045) * uNight * (1.0 - wet);
        float lamps = max(mk.g - 0.02, 0.0);
        outgoingLight += vec3(1.0, 0.56, 0.2) * (lamps * 1.5 + lamps * lamps * 1.6) * uNight;
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => "fc-ground";
  return m;
}

export function buildingMaterial(u: Uniforms) {
  const m = new THREE.MeshLambertMaterial({ flatShading: true });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uNight: u.uNight });
    sh.vertexShader = /* glsl */ `
      attribute float aH;
      attribute vec4 aInfo;
      varying vec3 vLoc;
      varying vec4 vB;   // height above ground, total height, seed, kind
      varying float vRoof;
      flat varying vec2 vOrigin;
    ` + sh.vertexShader
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = vec3(0.0, 1.0, 0.0);")
      .replace("#include <begin_vertex>", /* glsl */ `#include <begin_vertex>
        vLoc = position * 0.05;
        vOrigin = vLoc.xz;
        vRoof = step(127.5, aInfo.y);
        vB = vec4(aH * 0.05, (aInfo.z * 256.0 + aInfo.w) * 0.1, aInfo.x, aInfo.y - 128.0 * vRoof);`);
    sh.fragmentShader = /* glsl */ `
      uniform float uNight;
      varying vec3 vLoc;
      varying vec4 vB;
      varying float vRoof;
      flat varying vec2 vOrigin;
    ` + NOISE + /* glsl */ `
      vec3 fcLin(float r, float g, float b) { return pow(vec3(r, g, b) / 255.0, vec3(2.2)); }
      vec3 fcPaint(float t) {
        if (t < 0.17) return fcLin(246., 242., 232.);
        if (t < 0.31) return fcLin(243., 229., 194.);
        if (t < 0.42) return fcLin(240., 213., 138.);
        if (t < 0.51) return fcLin(242., 192., 160.);
        if (t < 0.60) return fcLin(182., 220., 192.);
        if (t < 0.69) return fcLin(174., 208., 232.);
        if (t < 0.76) return fcLin(214., 134., 102.);
        if (t < 0.83) return fcLin(232., 178., 188.);
        if (t < 0.92) return fcLin(204., 198., 188.);
        return fcLin(232., 222., 205.);
      }
      vec3 fcTerrace(float t) {
        if (t < 0.28) return fcLin(196., 190., 178.);
        if (t < 0.50) return fcLin(226., 222., 210.);
        if (t < 0.64) return fcLin(190., 134., 108.);
        if (t < 0.80) return fcLin(168., 164., 154.);
        if (t < 0.92) return fcLin(214., 198., 172.);
        return fcLin(160., 184., 178.);
      }
      float fcBox(float x, float a, float b, float fw) {
        return clamp((x - a) / fw + 0.5, 0.0, 1.0) * clamp((b - x) / fw + 0.5, 0.0, 1.0);
      }
    ` + sh.fragmentShader
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n totalEmissiveRadiance += fcGlow;")
      .replace("#include <color_fragment>", /* glsl */ `#include <color_fragment>
        vec3 fcGlow = vec3(0.0);
        {
          float h = vB.x, top = vB.y;
          float seed = floor(vB.z + 0.5), kind = floor(vB.w + 0.5);
          float r1 = fcHash(vec2(seed, 1.7)), r2 = fcHash(vec2(seed, 9.2)), r3 = fcHash(vec2(seed, 23.4));
          vec3 wall = fcPaint(r1);
          if (kind == 2.0) wall = r2 < 0.35 ? fcLin(150., 176., 196.) : r2 < 0.6 ? fcLin(198., 208., 214.) : wall;
          else if (kind == 3.0) wall = mix(fcLin(200., 196., 186.), wall, 0.25);
          else if (kind == 4.0) wall = r2 < 0.4 ? fcLin(248., 236., 208.) : r2 < 0.6 ? fcLin(232., 164., 104.) : fcLin(246., 246., 240.);
          else if (kind == 5.0) wall = r2 < 0.4 ? fcLin(196., 106., 82.) : fcLin(236., 214., 176.);
          else if (kind == 6.0) wall = fcLin(212., 196., 166.);
          vec3 col = wall;
          if (vRoof > 0.999) {
            col = fcTerrace(r3);
            if (kind == 3.0) col = (r2 < 0.55 ? fcLin(146., 160., 172.) : fcLin(178., 126., 100.)) * (0.88 + 0.24 * step(0.5, fract((vLoc.x + vLoc.z) * 0.35)) * (1.0 - smoothstep(0.2, 0.5, fwidth(vLoc.x * 0.35))));
            else if (kind == 6.0) col = r2 < 0.45 ? fcLin(166., 134., 88.) : r2 < 0.65 ? fcLin(100., 140., 188.) : fcLin(180., 98., 68.);
            else if (kind == 4.0) col = r2 < 0.5 ? fcLin(214., 160., 96.) : fcLin(232., 226., 212.);
            float grime = fcNoiseAA(vLoc.xz * 0.28 + seed) * 0.6 + fcNoiseAA(vLoc.xz * 1.3) * 0.4;
            col *= 0.8 + 0.34 * grime;
          } else {
            col *= 0.8 + 0.2 * smoothstep(0.0, 5.0, h);
            float aw = max(fwidth(h), 0.02);
            // slab edge at the roof line, and the parapet coping above it
            col = mix(col, mix(col, vec3(0.86, 0.84, 0.78), 0.65), max(fcBox(h, top - 0.22, top + 0.04, aw), fcBox(h, top + 0.66, top + 2.0, aw)));
            if (top > 2.6 && kind != 4.0 && kind != 6.0) {
              float u = length(vLoc.xz - vOrigin); // metres along the wall from its corner
              float bay = kind == 2.0 ? 1.7 : 2.3 + r2 * 1.1;
              vec2 g = vec2(u / bay, h / 3.1);
              vec2 fw = max(fwidth(g), vec2(1e-3));
              vec2 f = fract(g);
              float floors = max(1.0, floor((top - 0.2) / 3.1));
              float below = clamp((floors - g.y) / fw.y + 0.5, 0.0, 1.0);
              vec4 box = kind == 2.0 ? vec4(0.06, 0.94, 0.3, 0.82) : kind == 3.0 ? vec4(0.3, 0.7, 0.55, 0.78) : vec4(0.24, 0.76, 0.3, 0.74);
              float cover = (box.y - box.x) * (box.w - box.z);
              float win = fcBox(f.x, box.x, box.y, fw.x) * fcBox(f.y, box.z, box.w, fw.y);
              float fade = smoothstep(0.2, 0.55, max(fw.x, fw.y));
              float w = mix(win, cover, fade) * below;
              vec3 glass = kind == 2.0 ? fcLin(74., 112., 140.) : fcLin(78., 88., 100.);
              // sunshade over each window, and a floor band
              float shade = fcBox(f.y, box.w, box.w + 0.1, fw.y) * fcBox(f.x, box.x - 0.09, box.y + 0.09, fw.x) * below * (1.0 - fade);
              float band = kind == 2.0 || r3 < 0.35 ? fcBox(f.y, 0.92, 1.1, fw.y) * below * (1.0 - fade) : 0.0;
              col = mix(col, vec3(0.82, 0.8, 0.74), band * 0.6);
              col = mix(col, glass, w * 0.78);
              col = mix(col, vec3(0.9, 0.87, 0.8), shade);
              // ground floor shop fronts
              if ((kind == 2.0 || r3 > 0.86) && h < 2.9) {
                float shop = floor(g.x * 0.7);
                float hs = fcHash(vec2(shop, seed + 3.0));
                vec3 sc = hs < 0.25 ? fcLin(200., 74., 62.) : hs < 0.5 ? fcLin(58., 110., 170.) : hs < 0.7 ? fcLin(236., 186., 64.) : hs < 0.85 ? fcLin(70., 140., 96.) : fcLin(120., 112., 104.);
                float sf = smoothstep(0.2, 0.5, fw.x * 0.7);
                col = mix(col, mix(sc, fcLin(150., 130., 110.), sf), fcBox(h, 2.1, 2.9, aw));
                col = mix(col, glass, fcBox(h, 0.0, 2.1, aw) * 0.55);
              }
              vec2 cell = floor(g);
              float rl = fcHash(cell + vec2(seed * 7.1, seed * 3.3));
              float frac = 0.12 + 0.5 * r2 * r2;
              float lit = step(rl, frac);
              float tone = fcHash(cell.yx + seed);
              vec3 lc = tone < 0.68 ? vec3(1.0, 0.62, 0.26) : tone < 0.92 ? vec3(0.9, 0.93, 1.0) : vec3(0.35, 0.65, 1.0);
              vec3 avg = vec3(0.95, 0.68, 0.4);
              fcGlow = mix(lc * lit * win, avg * frac * cover, fade) * below * uNight * 1.25;
              if ((kind == 2.0 || r3 > 0.86) && h < 2.1) fcGlow += vec3(1.0, 0.75, 0.45) * uNight * 0.45;
              // street light spilling onto the base of walls
              fcGlow += wall * vec3(1.0, 0.55, 0.22) * uNight * 0.16 * (1.0 - smoothstep(0.0, 9.0, h));
            }
            if (kind == 4.0) {
              // tiered bands of temple, church and mosque walls
              float fw = max(fwidth(h / 1.6), 1e-3);
              col = mix(col, fcLin(186., 92., 70.), fcBox(fract(h / 1.6), 0.0, 0.18, fw) * (1.0 - smoothstep(0.2, 0.5, fw)) * 0.8);
              fcGlow += vec3(1.0, 0.7, 0.35) * col * uNight * 0.45;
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
        s = mix(s, vec3(0.776, 0.737, 0.651), 0.42 * (1.0 - 0.7 * green));
        vec3 alb = pow(s, vec3(2.2));
        float a = fcNoiseAA(wp / 17.0), b = fcNoiseAA(wp / 61.0 + 5.0), c = fcNoiseAA(wp / 9.0 + 11.0);
        alb *= 0.72 + 0.34 * a + 0.22 * b;
        alb = mix(alb, vec3(0.62, 0.55, 0.45), smoothstep(0.66, 0.9, c) * (1.0 - green) * 0.6);
        vec3 land = alb * uLandLight;
        float dots = smoothstep(0.7, 0.95, fcNoise(wp / 13.0));
        float aa = smoothstep(0.3, 0.9, fwidth(wp.x / 13.0) + fwidth(wp.y / 13.0));
        float town = (0.35 + fcNoiseAA(wp / 700.0)) * (1.0 - green * 0.85);
        land += vec3(1.0, 0.55, 0.2) * uNight * town * mix(dots * 0.75, 0.085, aa);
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
