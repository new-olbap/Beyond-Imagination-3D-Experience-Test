import * as THREE from 'three';
import { cast, compile, pass, run, target } from '../core/fsq.js';
import { DAZZLE } from './shared.js';

// Camera and print. Linear HDR + depth in, dithered sRGB out. Blur radii are in half-resolution pixels unless noted.
const LEVELS = 6, TILE = 8, CELL = 4;
const MAX_COC = .075; // largest blur radius, fraction of the frame height

const common = `${DAZZLE}const float PI = 3.14159265;
uniform sampler2D tColor, tDepth, tZ, tAO, tExpo;
uniform vec2 full, zk;      // render size; view distance = zk.x / (depth + zk.y)
uniform vec3 lens;          // signed CoC radius = lens.x * (1 - lens.y / z), limited to lens.z; negative in front of the focus plane
uniform float ev, autoK;
uniform bool aoOn, dofOn;
float luma(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
float viewZ(float d) { return min(zk.x / min(d + zk.y, -1e-9), 6e4); } // finite, and within half floats, up to an infinite far plane
float coc(float z) { return clamp(lens.x * (1. - lens.y / z), -lens.z, lens.z); }
float density(float r) { return 1. / max(r * r + .083, .333); } // what a texel is worth inside its own blur disc
// The part of a surface that goes to the front layer: before the focus plane, and among the nearest things around (reach = largest near blur nearby).
float front(float r, float reach) { return smoothstep(.5, 1.5, -r) * smoothstep(.2, .4, -r / max(reach, .5)); }
float expo() { return autoK > 0. ? ev * exp2(autoK * texelFetch(tExpo, ivec2(0), 0).r) : ev; }
vec3 clean(vec3 c) { return clamp(c, 0., 3e4); }
vec3 shot(vec2 uv) { return clean(undim(textureLod(tColor, uv, 0.).rgb)); }
// Averages are taken in a compressed range: exact where the light is even, and the faintest trace of a blinding speck cannot outweigh everything else.
vec3 squeeze(vec3 c, float e) { return c / (1. + luma(c) * e); }
vec3 open(vec3 c, float e) { return c / max(1. - luma(c) * e, 1e-4); }
// Cat's eye: the barrel clips the pupil towards the corners. Direction = radial, length = clipped fraction of the radius.
vec2 cat(vec2 uv) { vec2 a = vec2(full.x / full.y, 1.), f = (uv * 2. - 1.) * a / length(a); return f * length(f) * .28; }
// Ambient visibility to colour: interreflection tinted by the surface, nothing on lights and highlights.
vec3 occlude(vec3 c, float v) {
  float m = max(c.r, max(c.g, c.b));
  vec3 t = c / max(m, 1e-5) * .8, k = max(vec3(v), ((v * (2.0404 * t - .3324) + .6417 - 4.7951 * t) * v + 2.7552 * t + .6903) * v);
  return c * mix(k, vec3(1), smoothstep(1.2, 4., m * expo()));
}
`;

const shaders = {
  // Nearest and farthest view distance of each 2x2 block.
  z: `void main() {
    vec4 d;
    for (int i = 0; i < 4; i++) d[i] = textureLod(tDepth, vUv + (vec2(i & 1, i >> 1) - .5) / full, 0.).r;
    o = vec4(viewZ(min(min(d.x, d.y), min(d.z, d.w))), viewZ(max(max(d.x, d.y), max(d.z, d.w))), 0, 1);
  }`,

  // Horizon-based visibility (GTAO). The 4x4 noise tile is exactly what the next pass averages, so nothing shimmers.
  ao: `uniform vec4 ray; uniform vec2 px, aoSize; uniform ivec2 aoN;
  vec3 at(vec2 uv) { return vec3(uv * ray.xy + ray.zw, -1.) * textureLod(tZ, uv, 0.).x; }
  void main() {
    vec3 P = at(vUv), V = normalize(-P);
    float R = min(aoSize.y / -P.z, .2 / px.y);
    o = vec4(1, -P.z, 0, 1);
    if (R < 1.) return;
    vec3 r = at(vUv + vec2(px.x, 0)) - P, l = P - at(vUv - vec2(px.x, 0)), t = at(vUv + vec2(0, px.y)) - P, b = P - at(vUv - vec2(0, px.y));
    vec3 N = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
    if (max(min(abs(r.z), abs(l.z)), min(abs(t.z), abs(b.z))) > aoSize.x * .4) N = V; // lone texel on a silhouette: no usable normal
    ivec2 q = ivec2(gl_FragCoord.xy);
    float turn = float((((q.x + q.y) & 3) << 2) + (q.x & 3)) / 16., shift = (float((q.y - q.x) & 3) + .5) / 4., sum = 0.;
    for (int s = 0; s < aoN.x; s++) {
      float a = (float(s) + turn) * PI / float(aoN.x);
      vec2 w = vec2(cos(a), sin(a));
      vec3 D = vec3(w, 0), T = D - dot(D, V) * V, A = normalize(cross(D, V)), M = N - A * dot(N, A);
      float m = max(length(M), 1e-4), c = clamp(dot(M, V) / m, -1., 1.), n = sign(dot(T, M)) * acos(c);
      vec2 low = cos(n + vec2(PI, -PI) * .5), h = low;
      for (int j = 0; j < aoN.y; j++) {
        float x = (float(j) + shift) / float(aoN.y);
        vec2 d = round(w * max(x * x * R, float(j) + 1.)) * px;
        vec3 u = at(vUv + d) - P, v = at(vUv - d) - P;
        vec2 e = vec2(length(u), length(v)), k = clamp((1. - e / aoSize.x) / .6, 0., 1.);
        h = max(h, mix(low, vec2(dot(u, V), dot(v, V)) / e, k));
      }
      h = vec2(1, -1) * acos(clamp(h, -1., 1.));
      sum += m * .25 * dot(vec2(1), c + 2. * h * sin(n) - cos(2. * h - n));
    }
    o.r = clamp(sum / float(aoN.x), 0., 1.);
  }`,

  aoBlur: `uniform sampler2D tRaw; uniform float aoPower;
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy), m = textureSize(tRaw, 0) - 1;
    vec2 c = texelFetch(tRaw, p, 0).rg, s = vec2(0);
    float slope = min(abs(texelFetch(tRaw, min(p + ivec2(1, 0), m), 0).g - c.g), abs(texelFetch(tRaw, max(p - ivec2(1, 0), 0), 0).g - c.g))
                + min(abs(texelFetch(tRaw, min(p + ivec2(0, 1), m), 0).g - c.g), abs(texelFetch(tRaw, max(p - ivec2(0, 1), 0), 0).g - c.g));
    for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
      vec2 t = texelFetch(tRaw, clamp(p + ivec2(x, y), ivec2(0), m), 0).rg;
      s += vec2(t.r, 1) * clamp(2. - abs(t.g - c.g) / (slope * 2. + c.g * .002), 0., 1.);
    }
    o = vec4(pow(s.x / s.y, aoPower), c.g, 0, 1);
  }`,

  // Largest near blur per tile, then spread to every tile it can reach. A few specks do not count, they are drawn as discs: a blur is
  // believed, within a factor of two, once it covers a fifth of the tile.
  tile: `void main() {
    ivec2 b = ivec2(gl_FragCoord.xy) * ${TILE}, m = textureSize(tZ, 0) - 1; float top = 0.; int count[8] = int[](0, 0, 0, 0, 0, 0, 0, 0);
    for (int i = 0; i < ${TILE * TILE}; i++) {
      float r = -coc(texelFetch(tZ, min(b + ivec2(i % ${TILE}, i / ${TILE}), m), 0).x); top = max(top, r);
      if (r > .5) count[min(int(log2(r * 2.)), 7)]++;
    }
    o = vec4(0);
    for (int k = 7, n = 0; k >= 0; k--) if ((n += count[k]) > ${TILE * TILE / 5 | 0}) { o.r = min(top, exp2(float(k))); break; }
  }`,
  spread: `uniform sampler2D tTile;
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy), m = textureSize(tTile, 0) - 1; int n = int(ceil(lens.z / ${TILE}.)) + 1; o = vec4(0);
    for (int y = -n; y <= n; y++) for (int x = -n; x <= n; x++) {
      float r = texelFetch(tTile, clamp(p + ivec2(x, y), ivec2(0), m), 0).r;
      if (r > (length(vec2(x, y)) - 1.5) * ${TILE}.) o.r = max(o.r, r);
    }
  }`,

  // Splits the picture into what lies in front, all that is behind it, and isolated specks that will be drawn as real discs. Both layers are
  // weighted by density, so a mip texel holding several depths still spreads the right light.
  // oBlur: density² of either layer (how far a mixed texel may reach), speck luminance, mean far radius.
  split: `const vec2 SIDE[4] = vec2[](vec2(1, 0), vec2(-1, 0), vec2(0, 1), vec2(0, -1));
  uniform sampler2D tReach;
  layout(location = 0) out vec4 oBack; layout(location = 1) out vec4 oNear; layout(location = 2) out vec4 oBlur;
  void main() {
    float v = aoOn ? textureLod(tAO, vUv, 0.).r : 1., e = expo() / 4.;
    oBack = oNear = oBlur = vec4(0);
    vec3 sum = vec3(0); float peak = 0., reach = textureLod(tReach, gl_FragCoord.xy / ${TILE}. / vec2(textureSize(tReach, 0)), 0.).r, first = textureLod(tZ, vUv, 0.).x;
    for (int i = 0; i < 4; i++) first = min(first, textureLod(tZ, vUv + SIDE[i] * 2. / full, 0.).x);
    first = coc(first);
    for (int i = 0; i < 4; i++) {
      vec2 uv = vUv + (vec2(i & 1, i >> 1) - .5) / full;
      vec3 c = shot(uv);
      if (aoOn) c = occlude(c, v);
      float r = coc(viewZ(textureLod(tDepth, uv, 0.).r)), n = front(r, reach), d = density(r); vec2 w = vec2(smoothstep(.2, .5, abs(r)) * (1. - n), n);
      w.x *= smoothstep(.3, .6, 1. - (r - first) / (abs(r) + .5)); // beside something much nearer, antialiasing has mixed its colour in: leave it out
      w *= d * step(.02, w); // half floats cannot hold less
      vec4 k = vec4(squeeze(c, e), 1) * lens.z; oBack += min(k * w.x, 6e4); oNear += min(k * w.y, 6e4); oBlur += vec4(w * d * 5e3, 0, max(r, 0.) / lens.z);
      sum += c; peak = max(peak, abs(r));
    }
    // A speck stands out from a ring around it (minus its two brightest samples: neighbours and thin lines do not hide it) and is bright
    // enough for its disc to show. The verdict is the core's: its faint antialiased rim, which has the depth of what is behind, leaves with it.
    sum *= .25; vec4 side; float l = luma(sum) + 1e-6, core = l;
    for (int i = 0; i < 4; i++) { side[i] = luma(shot(vUv + SIDE[i] * 2.5 / full)); core = max(core, side[i]); }
    if (core * expo() > 1.) {
      vec3 ring = vec3(0), c1 = ring, c2 = ring; float wide = dot(side, vec4(1)), rest = 1e9;
      for (int i = 0; i < 4; i++) {
        peak = max(peak, abs(coc(viewZ(textureLod(tDepth, vUv + SIDE[i] * 2.5 / full, 0.).r))));
        wide += luma(shot(vUv + vec2(SIDE[i].x + SIDE[i].y, SIDE[i].y - SIDE[i].x) * 4. / full));
      }
      for (int i = 0; i < 8; i++) {
        float a = float(i) * PI / 4., r; vec2 uv = vUv + vec2(cos(a), sin(a)) * full.y * .016 / full; vec3 c = shot(uv);
        r = coc(textureLod(tZ, uv, 0.).y); if (abs(r) < abs(rest)) rest = r;
        ring += c; if (luma(c) > luma(c1)) { c2 = c1; c1 = c; } else if (luma(c) > luma(c2)) c2 = c;
      }
      ring = (ring - c1 - c2) / 6.; wide = smoothstep(1.5, 3., wide / core); // out of 8 samples, the same count at the heart of a highlight and at its rim
      float r = luma(ring), size = peak * 720. / full.y, s = smoothstep(0., .1, (l - r) / (r + .02 / expo())) * clamp(1.5 - 3. * r / core, 0., 1.)
        * smoothstep(1., 2., core * expo() / max(1., .002 * size * size))
        * smoothstep(mix(.2, 5., wide), mix(.5, 10., wide), peak); // highlights as wide as a cell are only split up once their blur hides it
      oBlur.b = max(l - r, 0.) * s;
      float n = front(rest, reach), d = density(rest); vec2 w = vec2(smoothstep(.2, .5, abs(rest)) * (1. - n), n); w *= 4. * d * step(.02, w); // painted over with what surrounds it
      vec4 k = vec4(squeeze(ring, e), 1) * lens.z; oBack = mix(oBack, min(k * w.x, 6e4), s); oNear = mix(oNear, min(k * w.y, 6e4), s);
      oBlur.rg = mix(oBlur.rg, w * d * 5e3, s);
    }
    oBack *= .25; oNear *= .25; oBlur *= vec4(.25, .25, 1, .25);
  }`,

  // Energy, centroid, extent and blur of the specks in each cell. The centroid keeps discs gliding instead of hopping.
  cells: `uniform sampler2D tBlur; layout(location = 0) out vec4 oE; layout(location = 1) out vec4 oP;
  void main() {
    ivec2 b = ivec2(gl_FragCoord.xy) * ${CELL}, m = textureSize(tBlur, 0) - 1, at = b; oP = vec4(0); float w = 1e-9, top = 0.;
    for (int y = -1; y <= ${CELL}; y++) for (int x = -1; x <= ${CELL}; x++) {
      ivec2 k = ivec2(x, y), q = clamp(b + k, ivec2(0), m); float l = texelFetch(tBlur, q, 0).b; vec2 e = vec2(k) + .5;
      if (l > top) { top = l; at = q; } // colour and depth come from the core: the antialiased rim has the depth behind it
      if (min(x, y) < 0 || max(x, y) == ${CELL}) continue;
      oP += l * vec4(e, dot(e, e), 0); w += l;
    }
    oP /= w; oP.z = sqrt(max(oP.z - dot(oP.xy, oP.xy), 0.) * 6.); // width of the even patch with the same variance
    vec3 c = shot((vec2(at) + .5) / vec2(m + 1));
    oE = vec4(c / (luma(c) + 1e-6) * w, coc(texelFetch(tZ, at, 0).x));
  }`,

  // Golden-angle gather of both layers. Every texel is worth its area times its density, as far as its own disc reaches, so blurs of
  // different sizes meet without a seam. Rings are denser inside, and each tap reads the mip level that covers its share: no gaps, no noise.
  gather: `uniform sampler2D tBack, tNear, tBlur, tReach; uniform float taps; layout(location = 0) out vec4 oBack; layout(location = 1) out vec4 oNear;
  const mat2 G = mat2(-.7373688, .6754903, -.6754903, -.7373688);
  void main() {
    vec2 px = 1. / vec2(textureSize(tBack, 0)), s = cat(vUv), d = normalize(s + 1e-5), a = vec2(1, 0), hole = textureLod(tBlur, vUv, 1.).gb;
    float own = coc(texelFetch(tZ, ivec2(gl_FragCoord.xy), 0).y), reach = textureLod(tReach, gl_FragCoord.xy / ${TILE}. / vec2(textureSize(tReach, 0)), 0.).r;
    float e = expo() / 4.; oBack = oNear = vec4(0); own = abs(own);
    if (own > .5 && textureLod(tBack, vUv, log2(own) + 1.).a > 0.) { // wherever the front layer is not alone: both add up to the whole picture
      float n = floor(min(12. + own * own, taps)), size = own + .5, u = density(own); vec4 sum = vec4(0);
      for (float i = .5; i < n; i++) {
        float t = i / n * size, area = 2. * size * t / n, lod = max(0., .5 * log2(area * PI)); vec2 v = a * t; v -= s * dot(v, d); a = G * a; v = vUv + v * px;
        vec4 c = textureLod(tBack, v, lod); float a1 = c.a / lens.z, r2 = 1. / u;
        if (abs(a1 - u) > u * .005) { // another depth, or two under one tap: solved for the sharper one, which must not leak past its own disc
          float a2 = textureLod(tBlur, v, lod).r / 5e3; r2 = a1 > u ? min((a1 - u) / max(a2 - a1 * u, 1e-9), r2) : a1 / max(a2, 1e-9);
        }
        sum += c * area * clamp(sqrt(r2) - t + .5, 0., 1.) * max(1., r2 * u); // what is farther fills this disc entirely
      }
      oBack = vec4(open(sum.rgb / max(sum.a, 1e-6), e), step(1e-6, sum.a));
    }
    bool fill = hole.x + hole.y > 0. && oBack.a == 0.; // hidden by something in front: guessed from what surrounds it
    if (fill) reach = max(reach, .012 * full.y);
    if (reach > .5) { // true coverage, over whatever is behind
      float n = floor(min(12. + reach * reach, taps)), size = reach + .5; vec4 sum = vec4(0), around = vec4(0);
      for (float i = .5; i < n; i++) {
        float t = i / n * size, area = 2. * size * t / n, lod = max(0., .5 * log2(area * PI)); vec2 v = a * t; v -= s * dot(v, d); a = G * a; v = vUv + v * px;
        vec4 c = textureLod(tNear, v, lod); sum += c * area * clamp(sqrt(c.a / lens.z / max(textureLod(tBlur, v, lod).g / 5e3, 1e-9)) - t + .5, 0., 1.);
        if (!fill) continue;
        c = textureLod(tBack, v, lod); float k = min(c.a * 100., 1.);
        if (k < .5) { hole = textureLod(tBlur, v, 1.).gb; c = vec4(squeeze(shot(v), e), 1); k = hole.x + hole.y > 0. ? 0. : 1.; } // something sharp
        around += vec4(c.rgb / max(c.a, 1e-6), 1) * k / (t * t); // the closest count most
      }
      vec4 near = vec4(open(sum.rgb / max(sum.a, 1e-6), e), 1); oNear = near * min(sum.a / lens.z, 1.);
      if (fill) oBack = around.a > 0. ? vec4(open(around.rgb / around.a, e), 1) : near;
    }
  }`,

  resolve: `uniform sampler2D tBack, tNear, tBlur;
  const ivec2 AROUND[9] = ivec2[](ivec2(0), ivec2(1, 0), ivec2(-1, 0), ivec2(0, 1), ivec2(0, -1), ivec2(1, 1), ivec2(-1, 1), ivec2(1, -1), ivec2(-1, -1));
  float visibility(float z) {
    vec2 p = vUv * vec2(textureSize(tAO, 0)) - .5, f = fract(p), s = vec2(0); ivec2 b = ivec2(floor(p)), m = textureSize(tAO, 0) - 1;
    for (int i = 0; i < 4; i++) {
      ivec2 k = ivec2(i & 1, i >> 1); vec2 t = texelFetch(tAO, clamp(b + k, ivec2(0), m), 0).rg, g = mix(1. - f, f, vec2(k));
      s += vec2(t.r, 1) * (g.x * g.y + 1e-3) / (1e-3 + abs(t.g - z) / z);
    }
    return s.x / s.y;
  }
  // Bilinear, still squeezed: the rim of a blinding disc is not swallowed by its light.
  vec4 soft(sampler2D t, float e) {
    vec2 p = vUv * vec2(textureSize(t, 0)) - .5, f = fract(p); ivec2 b = ivec2(floor(p)), m = textureSize(t, 0) - 1; vec4 s = vec4(0);
    for (int i = 0; i < 4; i++) {
      ivec2 k = ivec2(i & 1, i >> 1); vec2 g = mix(1. - f, f, vec2(k)); vec4 c = texelFetch(t, clamp(b + k, ivec2(0), m), 0);
      s += vec4(squeeze(c.rgb, e), c.a) * g.x * g.y;
    }
    return s;
  }
  void main() {
    vec3 c = shot(vUv);
    if (aoOn) c = occlude(c, visibility(viewZ(textureLod(tDepth, vUv, 0.).r)));
    if (dofOn) {
      float e = expo(); vec4 b = soft(tBack, e), n = soft(tNear, e);
      // Averaging the mask keeps the antialiasing of sharp silhouettes; growing it around near things removes the rim that antialiasing left behind.
      float blurred = 0., near = 0.; vec2 hole = textureLod(tBlur, vUv, 1.).gb; int count = hole.x + hole.y > 0. ? 9 : 5;
      for (int i = 0; i < count; i++) {
        float r = coc(viewZ(textureLod(tDepth, vUv + vec2(AROUND[i]) / full, 0.).r));
        if (i < 5) blurred += smoothstep(.5, 1.5, abs(r)) * .2;
        near = max(near, smoothstep(.5, 1.5, -r));
      }
      if (b.a > 0.) c = mix(c, open(b.rgb / b.a, e), max(blurred, near));
      c = c * (1. - n.a) + open(n.rgb, e);
    }
    o = vec4(c, 1);
  }`,

  // Camera motion only: where was this point one shutter ago. Run twice, the second time within one tap spacing: 64 even samples, no noise.
  // What the camera follows travels with it: around the focus plane everything stays sharp, and does not bleed into what rushes by behind it.
  motion: `uniform sampler2D tScene; uniform mat4 toPrev; uniform float shutter, stride;
  float still(vec2 uv) { return smoothstep(1.5, 2.6, viewZ(textureLod(tDepth, uv, 0.).r) / lens.y); }
  void main() {
    vec4 q = toPrev * vec4(vec3(vUv, textureLod(tDepth, vUv, 0.).r) * 2. - 1., 1.);
    vec2 v = (vUv - (q.xy / q.w * .5 + .5)) * shutter * still(vUv); v *= min(1., .04 / max(length(v), 1e-6));
    vec4 sum = vec4(textureLod(tScene, vUv, 0.).rgb, 1) * 1e-3;
    for (float i = -3.5; i < 4.; i++) { vec2 at = vUv + v * stride * i / 8.; sum += vec4(textureLod(tScene, at, 0.).rgb, 1) * still(at); }
    o = vec4(sum.rgb / sum.a, 1);
  }`,

  // 13-tap downsample; the first level weighs each 2x2 group by brightness so single hot pixels cannot flash.
  down: `uniform sampler2D tSrc; uniform bool first;
  vec4 S(float x, float y) { return vec4(clean(textureLod(tSrc, vUv + vec2(x, y) / vec2(textureSize(tSrc, 0)), 0.).rgb), 1); }
  vec4 K(vec4 a, vec4 b, vec4 c, vec4 d, float w) { a = (a + b + c + d) * .25; return a * (first ? w / (1. + luma(a.rgb) * expo()) : w); }
  void main() {
    vec4 a = S(-2., -2.), b = S(0., -2.), c = S(2., -2.), d = S(-2., 0.), e = S(0., 0.), f = S(2., 0.), g = S(-2., 2.), h = S(0., 2.), i = S(2., 2.);
    vec4 s = K(S(-1., -1.), S(1., -1.), S(-1., 1.), S(1., 1.), .5) + K(a, b, d, e, .125) + K(b, c, e, f, .125) + K(d, e, g, h, .125) + K(e, f, h, i, .125);
    o = vec4(s.rgb / s.a, 1);
  }`,
  up: `uniform sampler2D tSrc; uniform float widen;
  void main() {
    vec2 t = 1. / vec2(textureSize(tSrc, 0)); vec3 s = vec3(0);
    for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) s += textureLod(tSrc, vUv + vec2(x, y) * t, 0.).rgb * float((2 - abs(x)) * (2 - abs(y)));
    o = vec4(s / 16., widen);
  }`,

  // Eye adaptation, in EV. x: opening up in the dark, y: stopping down in the light.
  adapt: `uniform sampler2D tSrc, tPrev; uniform vec2 rate;
  void main() {
    float s = 0., w = 0.;
    for (int i = 0; i < 64; i++) {
      vec2 p = (vec2(i & 7, i >> 3) + .5) / 8., c = p - .5; float k = .3 + exp(-6. * dot(c, c));
      s += k * log2(luma(textureLod(tSrc, p, 0.).rgb) + 1e-4); w += k;
    }
    float t = clamp(log2(.18) - s / w, -3., 3.), e = texelFetch(tPrev, ivec2(0), 0).r;
    o = vec4(e + (t - e) * (t > e ? rate.x : rate.y));
  }`,

  final: `uniform sampler2D tScene, tBloom;
  uniform vec2 size; uniform vec3 lift, gamma, gain; uniform uint seed;
  uniform float bloom, sharpen, vignette, grain, aberration, bars, whiteFade, blackFade, saturation, contrast;
  const vec3 PAPER = vec3(243, 241, 236) / 255., PAPER_LIGHT = vec3(1, .982, .936); // film(PAPER_LIGHT) = PAPER
  vec3 noise(uvec3 v) { // pcg3d
    v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return vec3(v >> 8u) / 16777216.;
  }
  vec3 tex(vec2 uv) { return textureLod(tScene, uv, 0.).rgb; }
  float E;
  float tone(vec2 d) { float l = luma(tex(vUv + d / full)) * E; return sqrt(l / (1. + l)); }
  // Contrast-adaptive sharpening, on luminance only.
  vec3 sharp(vec3 c) {
    float e = tone(vec2(0)), a = tone(vec2(0, -1)), b = tone(vec2(-1, 0)), d = tone(vec2(1, 0)), f = tone(vec2(0, 1));
    float lo = min(e, min(min(a, b), min(d, f))), hi = max(e, max(max(a, b), max(d, f)));
    float k = -sharpen * .2 * sqrt(clamp(min(lo, 1. - hi) / max(hi, 1e-4), 0., 1.));
    float t = clamp((e + k * (a + b + d + f)) / (1. + 4. * k), 0., .999);
    return c * t * t / (1. - t * t) / max(e * e / (1. - e * e), 1e-6);
  }
  // Upscaling: a Lanczos-like kernel over 12 texels, stretched along the local edge, kept inside the range of the 4 nearest.
  vec3 enlarge() {
    vec2 q = vUv * full - .5, f = fract(q), g = 1. - f; ivec2 b = ivec2(floor(q)), m = ivec2(full) - 1;
    vec3 c[16]; float l[16];
    for (int i = 0; i < 16; i++) {
      ivec2 k = ivec2(i & 3, i >> 2) - 1; if (abs(k.x * 2 - 1) + abs(k.y * 2 - 1) == 6) continue; // corners
      vec3 t = texelFetch(tScene, clamp(b + k, ivec2(0), m), 0).rgb * E; c[i] = t / (1. + luma(t)); l[i] = sqrt(luma(c[i]));
    }
    vec3 J = vec3(0);
    for (int i = 0; i < 4; i++) {
      int k = 5 + (i & 1) + (i >> 1) * 4; vec2 d = vec2(l[k + 1] - l[k - 1], l[k + 4] - l[k - 4]);
      J += vec3(d * d, d.x * d.y) * ((i & 1) == 1 ? f.x : g.x) * (i > 1 ? f.y : g.y);
    }
    float r = length(vec2(J.x - J.y, 2. * J.z)), edge = clamp(sqrt(J.x + J.y) * 4., 0., 1.) * r / (J.x + J.y + 1e-5);
    vec2 n = r > 1e-6 ? normalize(vec2(J.x - J.y + r + 1e-6, 2. * J.z)) : vec2(1, 0);
    vec4 s = vec4(0);
    for (int i = 0; i < 16; i++) {
      ivec2 k = ivec2(i & 3, i >> 2) - 1; if (abs(k.x * 2 - 1) + abs(k.y * 2 - 1) == 6) continue;
      vec2 d = vec2(k) - f; d = vec2(dot(d, n), dot(d, vec2(-n.y, n.x)) * mix(1., .55, edge));
      float x = min(dot(d, d), 4.), w = 1. - x * .25; w = (1. - x) * w * w * w * w;
      s += vec4(c[i], 1) * (w < 0. ? w * (.5 + sharpen) : w);
    }
    vec3 o = clamp(s.rgb / s.a, min(min(c[5], c[6]), min(c[9], c[10])), max(max(c[5], c[6]), max(c[9], c[10])));
    return o / (1. - luma(o)) / E;
  }
  // Linear to .79, then a rational shoulder through (1, .896) = sRGB 243. Past that the colour ratio is raised to a falling
  // power: gold walks e0a83e, ffd27a, fff0c4, white, and cobalt pales without turning violet or cyan.
  vec3 film(vec3 c) {
    c = mix(c, vec3(luma(c)), .01);
    float p = max(max(c.r, max(c.g, c.b)), 1e-6), x = max(p - .7, 0.), y = p * p / (p + .004);
    y = y < .792 ? y : 1. - .043264 / (y - .584);
    return y * pow(c / p, vec3(1. / (1. + .42 * x * x / (x + .5))));
  }
  void main() {
    E = expo();
    vec2 q = vUv - .5; float r2 = dot(q * vec2(size.x / size.y, 1.), q * vec2(size.x / size.y, 1.)) / (.25 + .25 * size.x * size.x / size.y / size.y);
    vec3 raw = tex(vUv), c = full.x < size.x ? enlarge() : sharpen > 0. ? sharp(raw) : raw;
    vec2 ca = q * r2 * r2 * aberration * .006;
    if (dot(ca * full, ca * full) > .04) c.rb = vec2(tex(vUv + ca).r, tex(vUv - ca).b) * clamp(c.rb / max(raw.rb, 1e-5), .5, 2.);
    if (bloom > 0.) { // energy conserving; the light that spills into darker surroundings comes back warm from the film base
      vec3 g = textureLod(tBloom, vUv, 0.).rgb - c;
      c = max(c + mix(bloom, .6, whiteFade) * mix(g, g * vec3(1.12, .97, .8), step(0., g)), 0.);
    }
    float v = 1. + r2 * vignette * .6 * (1. - whiteFade);
    c = film(mix(c * E * (1. + 10. * whiteFade) / (v * v), PAPER_LIGHT, whiteFade * whiteFade)); // white is a flood of light: highlights burn first, then the veil
    c = mix(12.92 * c, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
    c -= contrast * c * (1. - c) * max(1. - 2. * c, 0.); // the lower half of an S curve: the night gets its black back, and nothing above mid-grey moves
    c = pow(max(c * gain + lift * (1. - c), 0.), 1. / gamma);
    c = max(mix(vec3(luma(c)), c, saturation), 0.);
    uvec2 id = uvec2(gl_FragCoord.xy);
    vec3 n = noise(uvec3(id, seed)), m = noise(uvec3(id, seed + 7919u));
    float l = luma(c);
    c += (n.x + n.y - 1.) * grain * .05 * sqrt(l) * (1. - .85 * l);
    float open = clamp((.5 - abs(q.y) - bars) * size.y + .5, 0., 1.);
    c = (c + (vec3(n.z, m.xy) + vec3(m.z, n.xy) - 1.) / 255.) * mix(open, 1., whiteFade);
    c = mix(c, PAPER, smoothstep(.8, 1., whiteFade)) * (1. - blackFade); // both ends are exact: no grain, no dither
    o = vec4(c, 1);
  }`,
};

// One quad per cell, pulled from the cell textures: additive discs with the exact pupil shape.
const discs = {
  glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, transparent: true,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
  vertexShader: `precision highp float; precision highp int; precision highp sampler2D;${common}
  in vec3 position; uniform sampler2D tCellE, tCellP; flat out vec4 disc; flat out vec3 shape; out vec2 p; out vec2 vUv;
  void main() {
    ivec2 n = textureSize(tCellE, 0), c = ivec2(gl_InstanceID % n.x, gl_InstanceID / n.x);
    vec4 e = texelFetch(tCellE, c, 0); float r = abs(e.a);
    gl_Position = vec4(2, 2, 2, 1);
    if (luma(e.rgb) < 1e-6 || r < .5) return;
    vec4 k = texelFetch(tCellP, c, 0); vec2 h = vec2(textureSize(tZ, 0)), q = vec2(c) * ${CELL}. + k.xy;
    shape = vec3(cat(q / h), 1. + k.z); // edge ramp: the disc convolved with the speck itself
    disc = vec4(e.rgb / (PI * (r * r + .05 * shape.z * shape.z)), e.a);
    p = position.xy * (1. + .5 * shape.z / r); vUv = (q + p * r) / h;
    gl_Position = vec4(vUv * 2. - 1., 0, 1);
  }`,
  fragmentShader: `precision highp float; precision highp int; precision highp sampler2D;${common}
  uniform sampler2D tBlur; flat in vec4 disc; flat in vec3 shape; in vec2 p; in vec2 vUv;
  layout(location = 0) out vec4 oBack; layout(location = 1) out vec4 oNear;
  void main() {
    float r = abs(disc.a), a = smoothstep(-.5, .5, (1. - max(length(p - shape.xy), length(p + shape.xy))) * r / shape.z);
    if (a <= 0.) discard;
    a /= 1. + luma(disc.rgb) * expo() * (1. - a); // antialiased as displayed: a tenth of a blinding disc is still white
    a *= 1. + sign(disc.a) * .2 * (dot(p, p) - .5); // a trace of spherical aberration: rims a little brighter behind, softer in front
    vec4 c = vec4(disc.rgb * a, 0); oBack = oNear = vec4(0);
    if (disc.a < 0.) oNear = c;
    else if (abs(coc(texelFetch(tZ, ivec2(gl_FragCoord.xy), 0).y)) > .5) // hidden by anything nearer than the speck
      oBack = c * smoothstep(.45, .9, textureLod(tBlur, vUv, log2(r * .5)).a * lens.z / r);
  }`,
};

const nearest = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }, rg = { format: THREE.RGFormat };

const u = {
  full: new THREE.Vector2(), zk: new THREE.Vector2(), lens: new THREE.Vector3(), ev: 1, autoK: 0, aoOn: false, dofOn: false,
  ray: new THREE.Vector4(), px: new THREE.Vector2(), aoSize: new THREE.Vector2(), aoN: new THREE.Vector2(), aoPower: 1, taps: 0,
  toPrev: new THREE.Matrix4(), shutter: 0, stride: 1, first: false, widen: 0, rate: new THREE.Vector2(), size: new THREE.Vector2(), seed: 0,
  bloom: 0, sharpen: 0, vignette: 0, grain: 0, aberration: 0, bars: 0, whiteFade: 0, blackFade: 0, saturation: 1, contrast: 0, lift: null, gamma: null, gain: null,
};

export class Post {
  quality = { ao: 2, dof: 2, bloom: 1, motion: 1, sharpen: .4 };
  params = {
    focus: 1, fstop: 5.6, focalLength: 100, aoRadius: .1, aoStrength: 1, bloom: .06, exposure: 0, autoExposure: 0, adaptSpeed: 1,
    vignette: .35, grain: .4, aberration: .15, letterbox: 0, whiteFade: 0, blackFade: 0,
    lift: new THREE.Vector3(), gamma: new THREE.Vector3(1, 1, 1), gain: new THREE.Vector3(1, 1, 1), saturation: 1, contrast: 0, motionBlur: 0,
  };
  targets = null;
  #uniforms = {}; #passes = {}; #sizes = null; #time = 0; #fresh = true; #vp = new THREE.Matrix4(); #before = new THREE.Matrix4();
  #eye = [0, 1].map(() => target(1, 1, { ...nearest, format: THREE.RedFormat, type: THREE.FloatType }));

  constructor(renderer) {
    this.renderer = renderer;
    // One uniform table for every pass: a name means the same thing everywhere.
    for (const k in u) this.#uniforms[k] = { value: u[k]?.clone?.() ?? u[k] };
    for (const src of [common, ...Object.values(shaders), discs.vertexShader, discs.fragmentShader])
      for (const [, names] of src.matchAll(/uniform sampler2D ([^;]+);/g)) for (const n of names.split(',')) this.#uniforms[n.trim()] ??= { value: null };
    for (const k in shaders) this.#passes[k] = pass(common + shaders[k], this.#uniforms, k === 'up' ? { transparent: true } : {});
    this.#passes.discs = new THREE.RawShaderMaterial({ ...discs, uniforms: this.#uniforms });
    const quad = new THREE.PlaneGeometry(2, 2), mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry(), this.#passes.discs);
    mesh.geometry.setAttribute('position', quad.getAttribute('position')).setIndex(quad.index); mesh.frustumCulled = false;
    this.discs = new THREE.Scene().add(mesh);
  }

  /** Render size, then canvas (drawing buffer) size, in pixels. */
  resize(w, h, outW, outH) {
    this.#free(); this.#sizes = [w, h, outW, outH];
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2), over = n => [Math.ceil(hw / n), Math.ceil(hh / n)];
    this.targets = { // three allocates a target on first use: disabled effects cost no memory
      z: target(hw, hh, { ...nearest, ...rg, type: THREE.FloatType }), aoRaw: target(hw, hh, rg), ao: target(hw, hh, rg),
      split: target(hw, hh, { count: 3, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }),
      tile: target(...over(TILE), { format: THREE.RedFormat }), reach: target(...over(TILE), { format: THREE.RedFormat }),
      cells: target(...over(CELL), { ...nearest, count: 2 }), layers: target(hw, hh, { count: 2 }),
      scene: target(w, h), moved: target(w, h),
      ...Object.fromEntries(Array.from({ length: LEVELS }, (_, i) => ['bloom' + i, target(Math.max(1, hw >> i), Math.max(1, hh >> i))])),
    };
    const c = this.targets.cells; this.discs.children[0].geometry.instanceCount = c.width * c.height;
  }

  render(color, depth, camera, dt, out = null, between = null) {
    const { renderer, quality: q, params: p } = this, t = this.targets, U = this.#uniforms, [w, h, outW, outH] = this.#sizes, { width: hw, height: hh } = t.z;
    const set = values => { for (const k in values) U[k].value = values[k]; };
    const draw = (name, to, values) => { set(values); run(renderer, this.#passes[name], to); };
    const autoClear = renderer.autoClear; renderer.autoClear = false;
    this.#time += dt;

    // Thin lens: circle of confusion on a 36x24 sensor, f² / (N (s - f)) * |1 - s / z|, as a radius in half-resolution pixels
    const f = p.focalLength / 1000, s = Math.max(p.focus, f * 1.05), k = .25 * f * f / (p.fstop * (s - f)) * Math.max(w / .036, h / .024);
    const ao = q.ao > 0 && p.aoStrength > 0 && p.aoRadius > 0, dof = q.dof > 0 && k > .1, P = camera.projectionMatrix.elements;
    U.full.value.set(w, h); U.lens.value.set(k, s, MAX_COC * hh); U.zk.value.set(P[14] / 2, (P[10] - 1) / 2);
    set({ tDepth: depth, tColor: color, tZ: t.z.texture, tAO: t.ao.texture, tExpo: this.#eye[0].texture, ev: 2 ** p.exposure, autoK: p.autoExposure, aoOn: ao, dofOn: dof });

    let image;
    if (ao || dof) draw('z', t.z);
    if (ao) {
      U.ray.value.set(2 / P[0], 2 / P[5], (P[8] - 1) / P[0], (P[9] - 1) / P[5]); U.px.value.set(1 / hw, 1 / hh);
      U.aoSize.value.set(p.aoRadius, p.aoRadius * P[0] * hw / 2); U.aoN.value.set(...(q.ao > 1 ? [3, 5] : [2, 3]));
      draw('ao', t.aoRaw); draw('aoBlur', t.ao, { tRaw: t.aoRaw.texture, aoPower: p.aoStrength });
    }
    if (dof) {
      const [back, near, blur] = t.split.textures;
      draw('tile', t.tile); draw('spread', t.reach, { tTile: t.tile.texture });
      draw('split', t.split, { tReach: t.reach.texture }); draw('cells', t.cells, { tBlur: blur });
      draw('gather', t.layers, { tBack: back, tNear: near, taps: q.dof > 1 ? 48 : 24 });
      set({ tCellE: t.cells.textures[0], tCellP: t.cells.textures[1] }); renderer.setRenderTarget(t.layers); renderer.render(this.discs, camera);
    }
    draw('resolve', t.scene, { tBack: t.layers.textures[0], tNear: t.layers.textures[1] }); image = t.scene.texture; between?.(t.scene, w, h);

    this.#vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (q.motion > 0 && p.motionBlur > 0 && dt > 0 && !this.#fresh && !this.#vp.equals(this.#before)) { // 1 = 180° shutter at 24 fps, whatever the display rate
      U.toPrev.value.copy(this.#vp).invert().premultiply(this.#before);
      draw('motion', t.moved, { tScene: image, shutter: p.motionBlur * q.motion / 48 / dt, stride: 1 });
      draw('motion', t.scene, { tScene: t.moved.texture, stride: 1 / 8 }); image = t.scene.texture;
    }
    this.#before.copy(this.#vp);

    const bloom = q.bloom * p.bloom, level = i => t['bloom' + i];
    if (bloom > 0 || p.autoExposure > 0) for (let i = 0; i < LEVELS; i++) draw('down', level(i), { tSrc: i ? level(i - 1).texture : image, first: i === 0 });
    if (p.autoExposure > 0) {
      const ease = tau => this.#fresh ? 1 : 1 - Math.exp(-dt * p.adaptSpeed / tau);
      U.rate.value.set(ease(.6), ease(.18)); draw('adapt', this.#eye[1], { tSrc: level(LEVELS - 1).texture, tPrev: this.#eye[0].texture });
      this.#eye.reverse(); set({ tExpo: this.#eye[0].texture });
    }
    if (bloom > 0) for (let i = LEVELS - 1; i > 0; i--) draw('up', level(i - 1), { tSrc: level(i).texture, widen: .62 });
    this.#fresh = false;

    U.size.value.set(outW, outH);
    draw('final', out, {
      tScene: image, tBloom: level(0).texture, bloom, sharpen: q.sharpen, seed: Math.floor(this.#time * 24), bars: p.letterbox * Math.max(0, .5 - outW / outH / 4.78),
      vignette: p.vignette, grain: p.grain, aberration: p.aberration, whiteFade: p.whiteFade, blackFade: p.blackFade, saturation: p.saturation, contrast: p.contrast, lift: p.lift, gamma: p.gamma, gain: p.gain,
    });
    renderer.autoClear = autoClear;
  }

  /** Compiles everything, then draws one small frame with every effect on so drivers build their pipelines too. The canvas shows paper white meanwhile. */
  async warmup() {
    await compile(this.renderer, cast(Object.values(this.#passes))); const camera = new THREE.PerspectiveCamera(30, 1, .1, 10), { quality, params } = this, sizes = this.#sizes;
    const blank = target(1, 1);
    this.quality = { ao: 2, dof: 2, bloom: 1, motion: 1, sharpen: 1 }; this.params = { ...params, focus: 1, focalLength: 100, fstop: 1, aoRadius: .1, aoStrength: 1, bloom: .1, autoExposure: 1, motionBlur: 1, whiteFade: 1, blackFade: 0 };
    this.resize(64, 64, sizes[2], sizes[3]); this.#fresh = false; this.#before.identity();
    this.render(blank.texture, blank.texture, camera, 1 / 60);
    blank.dispose(); this.quality = quality; this.params = params; this.#fresh = true; this.resize(...sizes);
  }

  #free() { for (const k in this.targets) this.targets[k].dispose(); }
  dispose() { this.#free(); for (const e of this.#eye) e.dispose(); for (const k in this.#passes) this.#passes[k].dispose(); this.discs.children[0].geometry.dispose(); }
}
