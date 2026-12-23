import * as THREE from 'three';
import { G, NOISE, LIGHT, SHARD_VERT } from './shared.js';

// How the painter decorated a body. YOBI: every shard comes from a different vessel (yobitsugi).
export const PAINT = { PLAIN: 0, YOBI: 1, UV: 2, VERTEX: 3, PAGE: 4, MOON: 5 };

const SWAY = /* glsl */`
uniform vec4 uSway; /* amplitude, frequency, height scale, phase */
vec3 sway(vec3 p){ float h = max(p.y, 0.)*uSway.z, t = uTime*uSway.y + uSway.w; float k = uSway.x*h*h;
  p.x += k*(sin(t + p.y*.12) + .45*sin(t*2.7 + p.z*.5)); p.z += k*.7*(cos(t*.83 + p.y*.17) + .4*sin(t*3.1 + p.x*.6)); return p; }
`;

const VERT = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D;
uniform mat4 viewMatrix, projectionMatrix; uniform float uTime; uniform highp sampler2D uRest;
${SHARD_VERT}
in vec3 aPos; in vec2 aNrm; in float aShard; in vec4 aInfo;
#ifdef HAS_PAINT
in vec4 aPaint; centroid out vec3 vPaint; flat out float vPart;
#endif
#ifdef HAS_UV
in vec2 aUv; out vec2 vUv2;
#endif
#ifdef HAS_CRACK
in vec3 aCrack; /* how far the edge draws back when its crack opens, and when */
#endif
#ifdef SWAYS
${SWAY}
#endif
out vec3 vP, vL, vR; centroid out vec3 vN; centroid out float vEdge, vAO, vHeat; /* centroid: a triangle smaller than a pixel must not extrapolate its paint */ flat out vec4 vRestN; flat out float vZone, vMat, vId, vLock;
void main(){
  uint id = uint(aShard + .5); vec4 a, q; shardXf(id, a, q);
  int i = int(id)*2; ivec2 t = ivec2(i & 511, i >> 9); vec4 c = texelFetch(uRest, t, 0); vRestN = texelFetch(uRest, t + ivec2(1, 0), 0);
  vec3 l = aPos*uScale, n = deoct(aNrm);
  float zone = floor(aInfo.x/60. + .001), open = 1.;
#ifdef HAS_CRACK
  open = smoothstep(0., .14, uTime - aCrack.z); l.xy += aCrack.xy*open; if(open <= 0.){ zone = 0.; n = vec3(0, 0, 1); } /* a crack to come must not show, not even as a pinhole */
#endif
  vL = l; vR = c.xyz*uScale + l; vP = a.xyz + rot(q, l); vN = rot(q, n);
  if(a.w >= 0.){
#ifdef SWAYS
    vP = sway(vP);
#endif
    vP = uRootP + rot(uRootQ, vP); vN = rot(uRootQ, vN);
  }
  vZone = zone; vMat = floor((aInfo.x - floor(aInfo.x/60. + .001)*60.)/8. + .001); vEdge = aInfo.y/255.; vAO = aInfo.z/255.; vId = aShard; vLock = a.w;
  vHeat = a.w > 0. && uTime >= a.w ? exp((a.w - uTime)*1.6) : 0.;
#ifdef HAS_PAINT
  vPaint = aPaint.rgb; vPart = aInfo.w;
#endif
#ifdef HAS_UV
  vUv2 = aUv;
#endif
  gl_Position = a.w < -1.5 ? vec4(2., 2., 2., 1.) : projectionMatrix*viewMatrix*vec4(vP, 1.);
}`;

const FRAG = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray; precision highp sampler2DShadow;
in vec3 vP, vL, vR; centroid in vec3 vN; centroid in float vEdge, vAO, vHeat; flat in vec4 vRestN; flat in float vZone, vMat, vId, vLock;
#ifdef HAS_PAINT
centroid in vec3 vPaint; flat in float vPart;
#endif
#ifdef HAS_UV
in vec2 vUv2;
#endif
uniform sampler2DArray uCobalt; uniform float uPaintScale, uThin, uGilt, uSize, uSeed, uAccent; uniform vec4 uTiles; uniform vec2 uLume;
uniform vec3 uRootP;
#if MODE == 5
uniform float uMoonR;
#endif
#if MODE == 1
uniform vec4 uCoat; uniform float uDry; /* which way is down for the body, how high the lacquer it comes out of still clings (m); above uDry it never went under */
#endif
#if MODE == 4
uniform sampler2D uLabel; uniform vec4 uPage, uFlat, uShade; /* label box on the page; the exact white of the web page and how much of it is left; what stands behind it (x, y, size, how close): porcelain lets light through */
#endif
out vec4 o;
${NOISE}${LIGHT}
/* value noise with analytic gradient: glaze undulation without derivative blocks */
vec3 noiseGrad(vec3 p){ vec3 f = floor(p); ivec3 i = ivec3(f); f = p - f; vec3 u = f*f*f*(f*(f*6.-15.)+10.), d = 30.*f*f*(f*(f-2.)+1.);
  float a=h3(i),b=h3(i+ivec3(1,0,0)),c=h3(i+ivec3(0,1,0)),e=h3(i+ivec3(1,1,0)),g=h3(i+ivec3(0,0,1)),h=h3(i+ivec3(1,0,1)),k=h3(i+ivec3(0,1,1)),l=h3(i+ivec3(1,1,1));
  float k1=b-a,k2=c-a,k3=g-a,k4=a-b-c+e,k5=a-c-g+k,k6=a-b-g+h,k7=-a+b+c-e+g-h-k+l;
  return d*vec3(k1+k4*u.y+k6*u.z+k7*u.y*u.z, k2+k5*u.z+k4*u.x+k7*u.z*u.x, k3+k6*u.x+k5*u.y+k7*u.x*u.y); }
const mat3 SLANT = mat3(.36, .48, -.8, -.8, .6, 0., .48, .64, .6); /* noise cells must not line up with a flat page */
const vec3 COBALT = vec3(3.2, 2.1, .62)*1.35, IRON = vec3(.35, 2.6, 3.2)*1.2, GOLD = vec3(1., .69, .29);
void main(){
  vec3 n = normalize(gl_FrontFacing ? vN : -vN), v = normalize(uEye - vP); uint id = uint(vId + .5); float s0 = h1(id*7u + uint(uSeed)), s1 = h1(id*13u + 5u + uint(uSeed)), s2 = h1(id*29u + 11u), s3 = h1(id*31u + 3u);
  vec3 body = vec3(.80, .785, .75), alb = vec3(.86, .852, .825), F0 = vec3(.045); float rough = .085, pig = 0., carve = 0., over = 0., thin = uThin, glaze = 1., crackle = 0.; vec3 red = vec3(0), emit = vec3(0), glass = vec3(1);
  float fw = length(fwidth(vL))/uSize; /* how much of a shard one pixel covers */
#if MODE == 2
  vec2 uv = vUv2;
#ifdef SWAYS /* bark: ink floating on water, laid around the wood. The grain swirls, and never shows the facets it was modelled with */
  vec3 w = vR*3.1; uv += (vec2(vnoise(w), vnoise(w + 17.)) - .5)*.20 + (vec2(vnoise(w*3.3 + 5.), vnoise(w*3.3 + 29.)) - .5)*.055;
#endif
  float layer = uTiles.x, twice = 1.; vec2 at = uv *= uPaintScale; bool lined = false; vec3 lamp; float near = 0.;
#ifndef SWAYS
  if(uTiles.z > 0.){ /* turned on a wheel: the scene goes round a whole number of times, between a row of petals at the foot and a key fret at the neck */
    float t = atan(vR.z, vR.x)/6.2831853, f = fract(t), up = uv.y*2., down = uTiles.w*2. - up; at = uv = -vec2((fwidth(t) < fwidth(f) + 1e-5 ? t : f)*uTiles.z, uv.y);
    if(up < .62){ layer = 9.; uv = vec2(uv.x*2., .835 - up); twice = 2.; } else if(down < .315){ layer = 9.; uv = vec2(uv.x*2., down + (down < .12 ? .02 : .615)); twice = 2.; }
    lined = vZone > 2.5 && uGilt <= 0.; vec3 g = uGold.xyz - vP; float R = uGold.w*uGold.w, D = dot(g, g), leak = vZone < 1.5 ? exp(-vEdge*14.) : 0.; thin *= 1. + leak*.5; lamp = uRootP + vec3(0., uLume.y, 0.) - vP; float far = dot(lamp, lamp), H = uLume.y*uLume.y; near = H*.58/(far + H*.17);
    emit += uGoldCol*vec3(1., .62, .30)*R*60./(D + R*8.)*leak*max(-dot(n, g)/sqrt(D), 0.)*.8 + vec3(2.1, 1.12, .36)*uLume.x*leak*min(near*near, 1.); /* there is a crack in everything: that is how the light gets out */
  }
#endif
  vec3 m = textureGrad(uCobalt, vec3(uv, layer), dFdx(at)*twice, dFdy(at)*twice).rgb; if(!lined){ pig = m.r; over = m.g; carve = m.b; }
#else
  const bool lined = false;
#endif
#if MODE == 5
  float lume = uLume.x + (vLock > 0. ? uLume.y*smoothstep(0., 2.5, uTime - vLock) : 0.);
  if(vPart < .5){ /* the seas of the moon are painted with waves, the craters hold a little more glaze */
    vec3 d = normalize(vR); vec2 q = d.xy/(1. + abs(d.z)); vec3 m = texture(uCobalt, vec3(q*uPaintScale, uTiles.x)).rgb; float sea = smoothstep(.35, .8, vPaint.r);
    pig = sea*(.10 + .62*m.r) + (1. - vAO)*.35; over = m.g*sea;
  } else
#endif
#if MODE == 1 || MODE == 5
  { /* every shard was a different vase */
    vec3 rn = normalize(vRestN.xyz), t = normalize(cross(rn, abs(rn.y) < .9 ? vec3(0,1,0) : vec3(1,0,0))), b = cross(rn, t); float an = 6.2831*s0; vec2 uv = mat2(cos(an), sin(an), -sin(an), cos(an))*vec2(dot(vL, t), dot(vL, b))*uPaintScale*mix(.7, 1.5, s3) + vec2(s1, s2);
    vec3 m = texture(uCobalt, vec3(uv, floor(s2*15.99))).rgb; float kind = h1(id*61u + 17u); pig = m.r; over = m.g; carve = m.b;
    /* a whale is dark above and pale below: the painter chose his shards accordingly */
    float up = MODE == 5 ? .8 : smoothstep(-.55, .5, rn.y + (s1 - .5)*.7); pig = pig*mix(.55, 1.1, up); vec3 tint = vec3(0);
    float k = kind/uAccent;
    if(k < .24){ tint = vec3(.66,.27,.46)*(.45 + carve*1.7 + .25*smoothstep(.5, 0., vEdge)); pig = 0.; rough = .13; }                /* celadon over carving */
    else if(k < .40){ tint = vec3(1.15,4.4,3.9)*(.8 + .5*fbm(vL/uSize*2.) - .55*smoothstep(.22, 0., vEdge)); pig = 0.; rough = .06; } /* oxblood thinning at the rim */
    else if(k < .54){ tint = vec3(1.6,2.5,3.6)*(.9 + .5*fbm(vL/uSize*5.) - .5*smoothstep(.3, 0., vEdge)); pig = 0.; rough = .16; }   /* tenmoku */
    else if(k < .74){ tint = COBALT*(.62 + .22*fbm(vL/uSize*3.)); over = max(over, carve*.55); pig = 0.; }                            /* powder blue, gold drawing */
    else if(k < .90){ tint = vec3(.20,.24,.36); crackle = 1.; pig = 0.; rough = .2; }                                               /* crackled ge ware */
    else if(k < 1.0){ tint = vec3(.16,.05,.04); pig = 0.; }                                                                         /* plain white */
    alb *= exp(-mix(tint, vec3(.52, .25, .10)*max(m.r, m.b)*(.35 + s1), uTiles.y)); pig *= 1. - uTiles.y; over *= 1. - uTiles.y; crackle *= 1. - uTiles.y; /* reborn: white, but the drawing is still carved in it, and the glaze pools there (qingbai ware) */
    glass = alb*exp(-COBALT*pig*(1. + .35*pig)*.8); /* what it looks like with a lamp behind it: every vase in its own colour, from any distance */
#if MODE == 1
    float afar = smoothstep(190., 380., distance(uEye, vP))*(1. - uTiles.y); alb = mix(alb, mix(vec3(.74, .73, .70), vec3(.05, .09, .27), up), afar*.75); pig *= 1. - afar*.75; over *= 1. - afar; /* from far away the eye mixes the vases: a cobalt back, a pale belly */
#endif
  }
#endif
#if MODE == 3
  pig = vPaint.r; red = IRON*vPaint.g; over = vPaint.b; float br = fbm(vR*vec3(900., 340., 900.)); pig *= .72 + .56*br; 
#endif
#if MODE == 4
  vec2 lq = (vR.xy - uPage.xy)/uPage.zw + .5; float ink = vZone < .5 && min(min(lq.x, lq.y), min(1. - lq.x, 1. - lq.y)) > 0. ? textureLod(uLabel, lq, 0.).a : 0.; alb *= mix(vec3(1), vec3(.024, .020, .017), ink);
#endif
  alb *= exp(-COBALT*pig*(1. + .35*pig) - red);
  if(vMat > 1.5){ alb = vec3(.012, .009, .008); rough = .03; F0 = vec3(.06); thin = 0.; }
  else if(vZone > 1.5 && vMat < .5 && !lined){ /* raw clay: matt, granular, a glassy skin where the glaze ends */
    float g = vnoise(vL/uSize*160.)*.5 + vnoise(vL/uSize*420.)*.5, skin = vZone < 2.5 ? smoothstep(.10, .03, vEdge) : 0.;
    alb = body*(.86 + .2*g)*mix(1., .88 + .24*fbm(vL/uSize*9.), .7); rough = mix(.78, .12, skin); glaze = skin; F0 = vec3(mix(.03, .045, skin)); alb = mix(alb, vec3(.80,.84,.84), skin);
#if MODE == 5
    F0 = mix(F0, GOLD, skin*.8); alb *= 1. - skin*.8; /* the rim of what broke is gilded */
#endif
    n = normalize(n + (noiseGrad(vL/uSize*70.) + noiseGrad(vL/uSize*190.)*.5)*.10*(1. - skin)*uDetail*smoothstep(.02, .004, fw));
    if(vZone > 2.5 && uGilt > 0.){ float w = smoothstep(.25, .42, fbm(vL/uSize*3.7)*.75 + g*.25 + .12); alb = mix(vec3(.24,.05,.03), vec3(0), w*uGilt); F0 = mix(F0, GOLD, w*uGilt); rough = mix(.5, .30 + .16*g, w); }
  } else {
    if(vZone > .5) alb = mix(alb, vec3(.86,.85,.83), .55);
    /* glaze pools and thins, pinholes, a few iron specks, dust and finger grease in the gloss */
    if(uDetail > .5){
      vec3 q = vL/uSize; float close = smoothstep(.03, .006, fw);
      n = normalize(n + (noiseGrad(SLANT*q*7.)*SLANT*.010 + noiseGrad(SLANT*q*31.)*SLANT*.0045*close)*glaze);
      float sp = vnoise(q*58.); alb *= 1. - close*.5*smoothstep(.955, .985, sp)*vec3(.5,.7,.9); rough += close*.10*smoothstep(.55, .8, fbm(q*5. + s0*9.)); 
      if(crackle > 0.){ float cid; float d = cells(vec2(dot(q, vec3(.8,.6,.1)), dot(q, vec3(-.3,.5,.81)))*13., cid); alb *= mix(vec3(1), vec3(.30,.22,.15), smoothstep(.055, .012, d)*.85); }
      alb *= mix(vec3(1), vec3(.93,.965,.97), smoothstep(.2, .8, fbm(SLANT*q*2.3 + 4.))*(MODE == 4 ? .35 : 1.));
    }
    if(over > .02 || vMat > .5){ float g = vMat > .5 ? 1. : smoothstep(.25, .6, over); alb = mix(alb, GOLD*vec3(.40, .34, .28), g); /* powder, like the seams: a mirror would be a black hole at night */ F0 = mix(F0, GOLD, g); rough = mix(rough, .28 + .12*vnoise(vL/uSize*44.), g); thin *= 1. - g; }
  }
#if MODE == 1
  float coat = 0.;
  if(uCoat.w > .1){ /* it leaves the sea black and shining; the coat tears into long drips, and the porcelain comes through */
    float low = dot(vR, uCoat.xyz); vec3 q = vR - uCoat.xyz*low*.93;
    coat = smoothstep(0., 1.2, uCoat.w*(.25 + 1.5*vnoise(q*.25)*(.5 + vnoise(q*.8 + 7.))) - vP.y)*smoothstep(-1.5, .5, uDry + low);
    alb = mix(alb, vec3(.012, .009, .008), coat); F0 = mix(F0, vec3(.06), coat); rough = mix(rough, .03, coat); thin *= 1. - coat;
  }
#endif
  /* specular anti-aliasing from the screen-space spread of the normal */
  vec3 dx = dFdx(n), dy = dFdy(n); rough = sqrt(sqrt(min(pow(rough, 4.) + min((dot(dx, dx) + dot(dy, dy))*.5, .22) + .06*smoothstep(.12, .7, fw), 1.))); /* a shard of a few pixels hides its curvature */
  if(vHeat > .004) emit += vec3(1.9, .86, .22)*vHeat*vHeat*exp(-vEdge*5.)*.9;
#if MODE == 2 && !defined(SWAYS)
  if(uGilt > 0.){ /* a lantern: its lamp hangs uLume.y above the keel. The porcelain glows around it, the painting stands against the light; the leaves laid inside, one by one, each catch it their own way */
    float face = dot(n, normalize(lamp));
    if(vZone > 2.5){ vec2 l = vUv2*vec2(33., 17.), c = abs(fract(l) - .5); ivec2 k = ivec2(floor(l)); float leaf = .92 + .16*h2(k + 29) + .10*smoothstep(.46, .475, max(c.x, c.y));
      n = normalize(n + (vec3(h2(k), h2(k + 71), h2(k + 193)) - .5)*.07); F0 = GOLD*leaf; alb = vec3(0); face = max(face, 0.); emit += GOLD*vec3(1., .70, .38)*uLume.x*leaf*(.10 + 1.15*near*face*face)*(.3 + .7*vAO); }
    else emit += pow(alb, vec3(1.7))*vec3(1.02, .56, .20)*uLume.x*near*near*max(.2 - face, 0.)*.45*(vZone < 1.5 ? 1. : .4);
  }
#endif
#if MODE == 1
  emit += glass*mix(vec3(1.10, .84, .56), vec3(1., .80, .56), uTiles.y)*uLume.x*(vZone < 1.5 ? 1.7 - .9*vAO : .4)*(1. - coat); /* held in front of the light it is a lantern: brightest where the porcelain is thin, in the folds */
  emit += uTiles.y*vec3(.45, .60, .95)*.5*pow(1. - clamp(dot(n, v), 0., 1.), 4.); /* reborn, it carries the night on its edges */
#endif
#if MODE == 4
  emit += alb*vec3(1., .88, .70)*uLume.x*(vZone < 1.5 ? 1. : .6); /* the moon shines through the page */
#endif
#if MODE == 5
  /* the light the world has been missing: the glaze glows, and what is left at the core shines on every piece around it. A globe, not a disc: paler where it turns away, darker where something comes between it and the lamp; its broken sides are milky near the glaze */
  lume *= mix(.45, 1., pow(max(dot(n, v), 0.), .8))*(vZone < 1.5 ? mix(.5, 1., shadowAt(vP, n)) : mix(1.1, .45, smoothstep(0., .35, vEdge)));
  emit += (vPart < .5 ? alb*(.55 + .45*alb.r) : glass*vec3(1.10, .84, .56)*(vLock > 0. ? 1. : .6))*vec3(1., .965, .90)*lume; /* what the whale gave is a stained glass window */
  { vec3 L = uRootP - vP; float D = length(L)/uMoonR; L = normalize(L); float nl = dot(n, L), w = uLume.x/(.35 + D*D*.55);
    emit += w*(alb*vec3(1.35, 1.12, .82)*max(nl*.75 + .25, 0.) + F0*vec3(1.3, 1.12, .85)*(vZone > 2.5 ? 1. : .3)*smoothstep(-.1, .4, nl)*(.07 + 1.5*pow(max(dot(n, normalize(v + L)), 0.), 14.))); }
#endif
#if MODE == 4
  if(vMat > .5 && vMat < 1.5) n = normalize(n + vec3((vR.xy - uPage.xy)*1.6, 0.)); /* the plate of gold is slightly domed: it catches the light */
#endif
  Surf s = Surf(vP, n, v, alb, F0, rough, vAO*(vZone > 1.5 && vLock >= 0. ? .25 : 1.), thin, .16, emit);
  vec3 col = fogged(lit(s), vP);
#if MODE == 4
  if(vZone < .5 && vMat < .5) col = mix(col, uFlat.rgb*mix(vec3(1), vec3(.012, .0095, .008), ink), uFlat.a)*mix(vec3(1), vec3(.62, .68, .80), uShade.w*exp(-dot(vR.xy - uShade.xy, vR.xy - uShade.xy)/(uShade.z*uShade.z)));
#endif
  o = vec4(col, 1.);
}`;

const DEPTH_FRAG = 'precision mediump float; void main(){}';

export function ceramicMaterial(mode, own, { paint = false, uv = false, sway = false, crack = false } = {}) {
  const defines = { MODE: mode, ...(paint && { HAS_PAINT: 1 }), ...(uv && { HAS_UV: 1 }), ...(sway && { SWAYS: 1 }), ...(crack && { HAS_CRACK: 1 }) };
  const uniforms = { ...G, uPaintScale: { value: 1 }, uThin: { value: .1 }, uGilt: { value: 0 }, uSize: { value: 1 }, uSeed: { value: 0 }, uAccent: { value: .3 }, uTiles: { value: new THREE.Vector4() }, uLume: { value: new THREE.Vector2() }, uMoonR: { value: 1 }, uCoat: { value: new THREE.Vector4() }, uDry: { value: 1e3 }, uSway: { value: new THREE.Vector4() }, uLabel: { value: null }, uPage: { value: new THREE.Vector4(0, 0, 1, 1) }, uFlat: { value: new THREE.Vector4(1, 1, 1, 0) }, uShade: { value: new THREE.Vector4(0, 0, 1, 0) }, ...own };
  const make = (frag, extra) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, defines, uniforms, vertexShader: VERT, fragmentShader: frag, ...extra });
  return { main: make(FRAG, {}), image: make(FRAG, { side: THREE.DoubleSide }), depth: make(DEPTH_FRAG, { side: THREE.DoubleSide, colorWrite: false }) };
}
export { SWAY };
