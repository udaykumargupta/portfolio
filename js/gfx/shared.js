// Uniforms and GLSL shared by every material in the world: sun, sky light, fog, cascaded shadows, cloud shadows, lamps.
// three.js' own shader chunks are replaced here once, so built-in materials pick all of it up too.
import * as THREE from 'three';

const v3 = (...a) => new THREE.Vector3(...a);
const v2 = (...a) => new THREE.Vector2(...a);
const v4 = (...a) => new THREE.Vector4(...a);
export const U = {
  uTime: { value: 0 },
  uFrame: { value: 0 },
  uSunDir: { value: v3(0.6, 0.4, 0.2) }, // towards whichever of sun / moon is lighting the ground
  uSunCol: { value: v3(1, 1, 1) }, // its irradiance at ground level
  uSky: { value: null }, // clear-sky radiance, lat-long with extra resolution at the horizon
  uIrr: { value: null }, // sky + ground irradiance by surface direction
  uDome: { value: null }, // sky with clouds, upper hemisphere, mip-mapped for reflections
  uFogA: { value: v4(0.0003, 0.0016, 0, 14) }, // haze density, haze falloff, mist density, mist height
  uFogBeta: { value: v3(0.75, 1.0, 1.42) },
  uFogGain: { value: 1 },
  uCsm: { value: null },
  uCsmM: { value: [0, 1, 2, 3].map(() => new THREE.Matrix4()) },
  uCsmT: { value: v4(0.02, 0.05, 0.16, 0.6) },
  uCsmPx: { value: 1 / 4096 },
  uCloudSh: { value: null },
  uCloudP: { value: v4(0, 0, 1 / 5200, 0.75) }, // offset xz, 1/tile, strength
  uNoise: { value: null }, // tiling noise: r perlin fbm, g fine fbm, b cellular, a white
  uWind: { value: v4(0.86, 0.5, 1, 0) }, // direction xz, strength, travelled distance
  uDusk: { value: 0 },
  uNight: { value: 0 }, // 0 by day, 1 at night: lamps, windows, fireflies
  uEye: { value: v3() }, // the player's camera, even while shadows or reflections are being drawn
  uCar: { value: v4(0, -99, 0, 0) }, // car position + speed, so grass can part around it
  uCarT: { value: v4(0, 1, 0, 0) }, // its direction (sin, cos) and how the ground under it leans: along, across
  uCarB: { value: v4(1, 2, 0.8, 1.3) }, // half its width, half its length, wheels: how far out, how far along
  uCarG: { value: v2(0, 0) }, // height of the ground under it, 1 on the ground … 0 high up in the air
  uLamp: { value: null }, // street lighting baked from above: rgb irradiance, a = ground height there
  uNL: { value: 0 },
  uLP: { value: Array.from({ length: 8 }, () => v4()) },
  uLC: { value: Array.from({ length: 8 }, () => v3()) }, // lamps: xyz + radius, colour
  uHeadP: { value: v3() }, // headlights: the point between the two lamps, their direction,
  uHeadD: { value: v3(0, 0, -1) },
  uHeadR: { value: v4(1, 0, 0, 0.6) }, // the car's right, half the distance between them
  uHeadI: { value: 0 },
  uTailP: { value: v4(0, -99, 0, 0) }, // middle of the tail lamps, brightness
  uFlash: { value: v4(0, 0, 0, -99) }, // fireworks light up the land: colour, and when the last one burst
  uFlashD: { value: v3(0, 1, 0) }, // towards it
};

{
  const blk = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  blk.needsUpdate = true;
  U.uLamp.value = blk;
}

export const COMMON = /* glsl */ `
  #ifndef PI
  #define PI 3.14159265358979
  #endif
  uniform float uTime, uFrame, uFogGain, uCsmPx, uNight, uHeadI, uDusk;
  uniform int uNL;
  uniform vec3 uEye, uSunDir, uSunCol, uFogBeta, uHeadP, uHeadD, uFlashD;
  uniform vec4 uFogA, uCsmT, uCloudP, uWind, uCar, uCarT, uCarB, uHeadR, uTailP, uFlash;
  uniform vec2 uCarG;
  uniform sampler2D uSky, uIrr, uDome, uCloudSh, uNoise, uLamp;
  uniform highp sampler2DShadow uCsm;
  uniform mat4 uCsmM[4];
  uniform vec4 uLP[8];
  uniform vec3 uLC[8];
  vec2 skyUV( vec3 d ) {
    float e = asin( clamp( d.y, -1., 1. ) ) * .636619772;
    return vec2( atan( d.z, d.x ) * .159154943 + .5, .5 + .5 * sign( e ) * sqrt( abs( e ) ) );
  }
  vec2 domeUV( vec3 d ) {
    float e = asin( clamp( d.y, 0., 1. ) ) * .636619772;
    return vec2( atan( d.z, d.x ) * .159154943 + .5, sqrt( e ) );
  }
  vec3 skyClear( vec3 d ) { return textureLod( uSky, skyUV( d ), 0. ).rgb; }
  vec3 skyIrradiance( vec3 n ) {
    // the tiny term: straight up, atan( 0, 0 ) would be undefined
    vec3 sky = textureLod( uIrr, vec2( atan( n.z, n.x + 1e-6 ) * .159154943 + .5,
        asin( clamp( n.y, -1., 1. ) ) * .318309886 + .5 ), 0. ).rgb;
    return sky + uFlash.rgb * ( exp( min( 0., uFlash.w - uTime ) * 2.4 ) * ( .55 + .45 * dot( n, uFlashD ) ) );
  }
  // what a surface of the given roughness sees in direction r: clouds and sky above, lit ground below
  vec3 skyReflect( vec3 r, float rough ) {
    float lod = rough * 7.5, up = smoothstep( -.10 - rough * .5, .06 + rough * .5, r.y );
    vec3 s = textureLod( uDome, domeUV( normalize( vec3( r.x, max( r.y, .004 ), r.z ) ) ), lod ).rgb,
        g = skyIrradiance( vec3( 0., 1., 0. ) ) * .055 + uSunCol * max( uSunDir.y, 0. ) * .03;
    return mix( g, s, up );
  }
  float ignT( vec2 p ) {
    p += 5.588238 * uFrame;
    return fract( 52.9829189 * fract( dot( p, vec2( .06711056, .00583715 ) ) ) );
  }
  float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( .06711056, .00583715 ) ) ) ); }
  // air between the camera and a point: haze that thins with height, plus low morning mist
  vec3 applyFog( vec3 c, vec3 wp ) {
    vec3 v = wp - cameraPosition;
    float d = length( v );
    vec3 rd = v / max( d, 1e-3 );
    float k = uFogA.y * v.y, f = abs( k ) > 1e-3 ? ( 1. - exp( -k ) ) / k : 1. - .5 * k;
    float od = uFogA.x * exp( -uFogA.y * max( cameraPosition.y, 0. ) ) * d * f;
    float m = 0.;
    if ( uFogA.z > 0. ) {
      float km = v.y / uFogA.w, fm = abs( km ) > 1e-3 ? ( 1. - exp( -km ) ) / km : 1. - .5 * km;
      float n = textureLod( uNoise, wp.xz * .0021 + uWind.xy * uWind.w * .0006, 2. ).r;
      m = uFogA.z * exp( -max( cameraPosition.y, 0. ) / uFogA.w ) * d * fm * smoothstep( 20., 160., d )
          * ( .35 + 1.3 * n );
    }
    vec3 T = exp( -od * uFogBeta - m );
    vec3 L = skyClear( normalize( vec3( rd.x, max( rd.y, 0. ) * .6 + .035, rd.z ) ) );
    if ( uDusk > 0. ) L = mix( L, skyIrradiance( vec3( 0., 1., 0. ) ) * .30, uDusk * .86 );
    L *= uFogGain; // once the sun is down, valley haze is lit by the whole sky
    return c * T + L * ( 1. - T );
  }
  float csmTap( vec3 p, float s ) {
    float r = 0.;
    for ( int y = -1; y <= 1; y++ ) for ( int x = -1; x <= 1; x++ ) {
      vec3 q = vec3( p.xy + vec2( x, y ) * s, p.z );
      r += textureLod( uCsm, q, 0. ); // put in other words for Direct3D, see shaders.js
    }
    return r / 9.;
  }
  float csmOne( int i, vec3 wp, vec3 n ) {
    float t = i == 0 ? uCsmT.x : i == 1 ? uCsmT.y : i == 2 ? uCsmT.z : uCsmT.w;
    vec3 p = ( uCsmM[ i ] * vec4( wp + n * t * 1.6, 1. ) ).xyz;
    return csmTap( p, uCsmPx * 1.35 );
  }
  bool csmIn( int i, vec3 wp, float m ) {
    vec3 p = ( uCsmM[ i ] * vec4( wp, 1. ) ).xyz;
    vec2 o = i == 0 ? vec2( 0. ) : i == 1 ? vec2( .5, 0. ) : i == 2 ? vec2( 0., .5 ) : vec2( .5 );
    p.xy -= o;
    return all( greaterThan( p.xy, vec2( m ) ) ) && all( lessThan( p.xy, vec2( .5 - m ) ) ) && p.z < 1.;
  }
  float cloudShadow( vec3 wp ) {
    vec2 q = wp.xz + uSunDir.xz / max( uSunDir.y, .22 ) * ( 900. - wp.y );
    return mix( 1., textureLod( uCloudSh, ( q + uCloudP.xy ) * uCloudP.z, 0. ).r, uCloudP.w );
  }
  float sunShadow( vec3 wp, vec3 n ) {
    float s = 1.;
    if ( csmIn( 0, wp, .018 ) ) s = csmOne( 0, wp, n );
    else if ( csmIn( 1, wp, .012 ) ) s = csmOne( 1, wp, n );
    else if ( csmIn( 2, wp, .012 ) ) s = csmOne( 2, wp, n );
    else if ( csmIn( 3, wp, .012 ) ) s = csmOne( 3, wp, n );
    return s * cloudShadow( wp );
  }
  // lamps and headlights: returns irradiance arriving at the point, diffuse only
  vec3 streetLight( vec3 wp, vec3 n ) {
    vec4 m = texture2D( uLamp, ( wp.xz + 512. ) / 1024. );
    return m.rgb * uNight * smoothstep( 7.5, 3.5, wp.y - m.a ) * ( .62 + .38 * n.y );
  }
  // one headlight, v from the lamp to the point: brightest a little below straight ahead, a wide weak skirt around it,
  // hardly anything above
  float beam( vec3 v, float toe ) {
    float d2 = dot( v, v );
    vec3 l = v * inversesqrt( d2 );
    float a = dot( l, uHeadR.xyz ) - toe, b = dot( l, cross( uHeadR.xyz, uHeadD ) );
    b = b > 0. ? b / .065 : b / .088;
    a *= a;
    b = exp( -b * b );
    return ( exp( -a * 42. ) + .26 * exp( -a * 7. ) ) * ( b * .8 + .2 ) / ( 1. + d2 * .0014 );
  }
  // both headlights and the red of the tail lamps on the road behind
  vec3 lampLightHead( vec3 wp, vec3 n, float wrap ) {
    vec3 v = wp - uHeadP;
    float ahead = dot( v, uHeadD ), d2 = dot( v, v );
    if ( ahead > .05 ) {
      if ( d2 > 4900. ) return vec3( 0. );
      vec3 s = uHeadR.xyz * uHeadR.w;
      // things that stand up get half: the road takes the light at a flat angle, its lamps are set for that
      float f = smoothstep( -.25 - wrap, .12, -dot( n, v ) * inversesqrt( d2 ) ) * ( .5 + .5 * abs( n.y ) );
      return vec3( 1., .90, .74 ) * uHeadI * f * ( beam( v + s, -.022 ) + beam( v - s, .022 ) )
          * smoothstep( 4900., 1100., d2 );
    }
    v = wp - uTailP.xyz;
    ahead = dot( v, uHeadD );
    if ( ahead > .3 ) return vec3( 0. );
    v -= uHeadR.xyz * clamp( dot( v, uHeadR.xyz ), -uCarB.x * .7, uCarB.x * .7 );
    d2 = dot( v, v );
    return vec3( 1., .045, .02 ) * uTailP.w * smoothstep( .3, -.5, ahead )
        * smoothstep( .0, .25, -dot( n, v ) * inversesqrt( d2 + 1e-4 ) ) * max( 1. - d2 * .06, 0. ) / ( .5 + d2 );
  }
  // how much light from above and from lamps still gets under and beside the car: what lies at the height of its wheels
  // and faces up goes dark below the body and, more so, where the tyres stand
  float carContact( vec3 wp, vec3 n ) {
    vec2 q = wp.xz - uCar.xy;
    if ( n.y < .3 || dot( q, q ) > 12. ) return 1.;
    q = vec2( q.x * uCarT.y - q.y * uCarT.x, q.x * uCarT.x + q.y * uCarT.y );
    float h = wp.y - uCarG.x + uCarT.z * q.y - uCarT.w * q.x;
    q = abs( q );
    vec2 e = q - uCarB.xy + .4, t = ( q - uCarB.zw ) * vec2( 5.2, 4.2 );
    float d = length( max( e, 0. ) ) + min( max( e.x, e.y ), 0. ) - .4, k = smoothstep( .5, -.2, d ),
        o = ( 1. - .82 * k * k ) * ( 1. - .8 * exp( -dot( t, t ) ) );
    return mix( 1., o, uCarG.y * smoothstep( .3, .7, n.y ) * smoothstep( .28, .10, h ) * smoothstep( -.9, -.4, h ) );
  }
  vec3 lampLight( vec3 wp, vec3 n, float wrap ) {
    vec3 c = streetLight( wp, n );
    for ( int i = 0; i < 8; i++ ) {
      if ( i >= uNL ) break;
      vec3 v = uLP[ i ].xyz - wp;
      float d2 = dot( v, v ), r = uLP[ i ].w;
      if ( d2 > r * r ) continue;
      float w = 1. - d2 / ( r * r ), a = w * w / ( d2 + .6 );
      c += uLC[ i ] * a * max( ( dot( n, v * inversesqrt( d2 ) ) + wrap ) / ( 1. + wrap ), 0. );
    }
    if ( uHeadI > 1e-3 ) c += lampLightHead( wp, n, wrap );
    return c;
  }
`;

const C = THREE.ShaderChunk;
C.fog_pars_vertex = 'varying vec3 vWPos;\n';
C.fog_vertex = /* glsl */ `
  #ifndef OWN_WPOS
  {
    vec4 w_ = vec4( transformed, 1. );
    #ifdef USE_INSTANCING
    w_ = instanceMatrix * w_;
    #endif
    vWPos = ( modelMatrix * w_ ).xyz;
  }
  #endif
`;
C.fog_pars_fragment = 'varying vec3 vWPos;\n' + COMMON;
C.fog_fragment = 'gl_FragColor.rgb = applyFog( gl_FragColor.rgb, vWPos );\n';
C.lights_fragment_begin = C.lights_fragment_begin
  .replace(
    'getDirectionalLightInfo( directionalLight, directLight );',
    /* glsl */ `
    getDirectionalLightInfo( directionalLight, directLight );
    directLight.color *= dot( geometryNormal, directLight.direction ) > 0. ? sunShadow( vWPos, inverseTransformDirection( geometryNormal, viewMatrix ) ) : 0.;`,
  )
  .replace(
    '#if defined( RE_IndirectDiffuse )',
    /* glsl */ `
      float under_ = carContact( vWPos, inverseTransformDirection( geometryNormal, viewMatrix ) );
      #if defined( RE_Direct )
      for ( int i_ = 0; i_ < 8; i_ ++ ) {
        if ( i_ >= uNL ) break;
        vec3 lv = uLP[ i_ ].xyz - vWPos;
        float d2 = dot( lv, lv ), r_ = uLP[ i_ ].w;
        if ( d2 > r_ * r_ ) continue;
        float w_ = 1. - d2 / ( r_ * r_ );
        directLight.direction = normalize( ( viewMatrix * vec4( lv, 0. ) ).xyz );
        directLight.color = uLC[ i_ ] * under_ * PI * w_ * w_ / ( d2 + .6 );
        directLight.visible = true;
        RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material,
            reflectedLight );
      }
      #ifndef NO_HEADLIGHT
      if ( uHeadI > 1e-3 ) {
        vec3 h_ = material.diffuseColor * lampLightHead( vWPos, inverseTransformDirection( geometryNormal, viewMatrix ),
            0. ) * under_;
        // white paint in the middle of the beam runs into a ceiling, so what is written on it can still be read
        reflectedLight.directDiffuse += h_ / ( 1. + max( h_.r, max( h_.g, h_.b ) ) / ( uHeadI * .13 ) );
      }
      #endif
      if ( uNight > 0. ) reflectedLight.directDiffuse += BRDF_Lambert( material.diffuseColor )
          * streetLight( vWPos, inverseTransformDirection( geometryNormal, viewMatrix ) ) * under_;
      #endif
      #if defined( RE_IndirectDiffuse )
    `,
  );
// image-based light comes straight from the sky maps, so it always matches the sky you see
C.lights_fragment_maps = /* glsl */ `
  #if defined( RE_IndirectDiffuse )
  #ifdef USE_LIGHTMAP
  irradiance += texture2D( lightMap, vLightMapUv ).rgb * lightMapIntensity;
  #endif
  // a reflector held up for the car
  iblIrradiance += skyIrradiance( inverseTransformDirection( geometryNormal, viewMatrix ) )
      * ( 1. + .7 * ( 1. - smoothstep( 4.4, 7.5, dot( vWPos.xz - uCar.xy, vWPos.xz - uCar.xy ) ) )
      * step( uCar.w + .1, vWPos.y ) ) * under_;
  #endif
  #if defined( RE_IndirectSpecular )
  {
    vec3 r_ = reflect( -geometryViewDir, geometryNormal );
    r_ = normalize( mix( r_, geometryNormal, material.roughness * material.roughness ) );
    radiance += skyReflect( inverseTransformDirection( r_, viewMatrix ), material.roughness ) * under_;
    #ifdef USE_CLEARCOAT
    clearcoatRadiance += skyReflect( inverseTransformDirection( reflect( -geometryViewDir, geometryClearcoatNormal ),
        viewMatrix ), material.clearcoatRoughness );
    #endif
  }
  #endif
`;
/** Give a material the shared uniforms, plus optional extra uniforms and source edits [[find, replaceWith], …]. */
export function patch(mat, { uniforms = {}, vert = [], frag = [], key = '' } = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, uniforms);
    for (const [a, b] of vert) {
      if (!sh.vertexShader.includes(a)) console.warn('vertex hook missing', a);
      sh.vertexShader = sh.vertexShader.replace(a, b);
    }
    for (const [a, b] of frag) {
      if (!sh.fragmentShader.includes(a)) console.warn('fragment hook missing', a);
      sh.fragmentShader = sh.fragmentShader.replace(a, b);
    }
  };
  mat.customProgramCacheKey = () => key + vert.length + '_' + frag.length;
  return mat;
}
/** Standard PBR material wired into the world's lighting. */
export const std = (o = {}, p) => patch(new THREE.MeshStandardMaterial(o), p);
export const phys = (o = {}, p) => patch(new THREE.MeshPhysicalMaterial(o), p);

// ---- full-screen passes
const tri = new THREE.BufferGeometry();
tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const scene = new THREE.Scene();
const mesh = new THREE.Mesh(tri);
mesh.frustumCulled = false;
scene.add(mesh);
scene.matrixWorldAutoUpdate = false;
/** Forget the renderer that drew the passes. */
export const freePass = () => tri.dispose();
export class Pass {
  constructor(frag, uniforms = {}, opts = {}) {
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms,
      ...opts,
      vertexShader: /* glsl */ `
        in vec3 position;
        out vec2 vUv;
        void main(){
          vUv = position.xy * .5 + .5;
          gl_Position = vec4( position.xy, 0., 1. );
        }
      `,
      fragmentShader:
        /* glsl */ `
          precision highp float;
          precision highp int;
          precision highp sampler2D;
          precision highp sampler3D;
          precision highp sampler2DArray;
          in vec2 vUv;
          out vec4 o;
        ` + frag,
    });
    this.u = this.mat.uniforms;
    this.mesh = new THREE.Mesh(tri, this.mat); // for the compiler, see shaders.js
  }
  render(r, target, layer = 0) {
    const old = r.getRenderTarget();
    mesh.material = this.mat;
    r.setRenderTarget(target, layer);
    r.render(scene, cam);
    r.setRenderTarget(old);
  }
}
/** Phones and small graphics chips get pictures at half size (`k`), a quarter of the memory. */
export const TEX = { k: 1 };
export function small(img) {
  const w = img.width;
  const h = img.height;
  if (TEX.k >= 1 || Math.max(w, h) < 1024) return img;
  const c = document.createElement('canvas');
  c.width = Math.round(w * TEX.k);
  c.height = Math.round(h * TEX.k);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}
/** Ask again when the network drops something: after 0.4, 1.2 and 3.6 seconds. */
export async function again(get, tries = 4) {
  for (let i = 1; ; i++)
    try {
      return await get();
    } catch (e) {
      if (i >= tries) throw e;
      await new Promise((r) => setTimeout(r, 400 * 3 ** (i - 1)));
    }
}
const get = (url, how, opt) =>
  again(async () => {
    const res = await fetch(url, opt);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    return res[how]();
  });
export const json = (url) => get(url, 'json');
// Safari 16 gets the options of createImageBitmap wrong
const BITMAPS =
  'createImageBitmap' in self &&
  !(/^((?!chrome|android).)*safari/i.test(navigator.userAgent) && /Version\/1[0-6]\./.test(navigator.userAgent));
/** A picture file, unpacked beside the main thread where the browser can do that. `flip` puts the last row first. */
export async function unpack(url, flip = false) {
  if (BITMAPS)
    return createImageBitmap(await get(url, 'blob', { priority: 'low' }), {
      imageOrientation: flip ? 'flipY' : 'none',
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    });
  return again(async () => {
    const i = new Image();
    i.src = url;
    await i.decode();
    return i;
  });
}
/**
 * A picture file as a texture that can go into a material at once: `ready` resolves when the picture has arrived,
 * `wide` is its width then, for shaders. `after`: a promise to wait for before asking for the file. `full`: never at
 * half size.
 */
export function picture(url, { after, flip = false, full = false, ...opt } = {}) {
  const t = Object.assign(new THREE.Texture(), opt);
  t.flipY = flip && !BITMAPS;
  t.wide = { value: 1 };
  t.ready = (async () => {
    await after;
    const i = await unpack(url, flip);
    t.image = full ? i : small(i);
    t.wide.value = t.image.width;
    if (t.image !== i) i.close?.();
    // the graphics card has its own copy then
    else if (i.close) t.onUpdate = () => i.close();
    t.needsUpdate = true;
    return t;
  })();
  return t;
}
/** Whole numbers stored as the difference to the entry `n` places before. */
export function sums(T, list, n) {
  const a = new T(list);
  for (let i = n; i < a.length; i++) a[i] += a[i - n];
  return a;
}
/** The exact 16-bit numbers of a greyscale PNG; through a canvas only 8 bits of them would be left. */
export async function heightMap(url) {
  const file = await get(url, 'arrayBuffer');
  const v = new DataView(file);
  const parts = [];
  let W = 0;
  let H = 0;
  for (let i = 8; i < file.byteLength; i += v.getUint32(i) + 12) {
    const kind = v.getUint32(i + 4);
    const at = i + 8;
    if (kind === 0x49484452) {
      W = v.getUint32(at);
      H = v.getUint32(at + 4);
    } else if (kind === 0x49444154) parts.push(new Uint8Array(file, at, v.getUint32(i)));
  } // IHDR, IDAT
  const d = new Uint8Array(
    await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer(),
  );
  const S = W * 2;
  const out = new Uint16Array(W * H);
  let up = new Uint8Array(S);
  for (let y = 0; y < H; y++) {
    const f = d[y * (S + 1)];
    const row = d.subarray(y * (S + 1) + 1, (y + 1) * (S + 1));
    for (let x = 0; x < S; x++) {
      const a = x > 1 ? row[x - 2] : 0;
      const b = up[x];
      const c = x > 1 ? up[x - 2] : 0;
      if (f === 1) row[x] += a;
      else if (f === 2) row[x] += b;
      else if (f === 3) row[x] += (a + b) >> 1;
      else if (f === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        row[x] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
    }
    for (let x = 0; x < W; x++) out[y * W + x] = (row[x * 2] << 8) | row[x * 2 + 1];
    up = row;
  }
  return out;
}
/** Empty a canvas once the graphics card has its own copy. */
export const spent = (t) => {
  t.onUpdate = () => {
    const c = t.image;
    if (c instanceof HTMLCanvasElement) c.width = c.height = 0;
  };
  return t;
};
export const rt = (w, h, o = {}) =>
  new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    generateMipmaps: false,
    ...o,
  });
