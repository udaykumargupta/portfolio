// Graphics presets. `max` caps the number of pixels actually rendered; the picture is scaled to the window.
export const PRESETS = {
  low: {
    name: 'low',
    max: 1.05e6,
    dpr: 1,
    msaa: 0,
    ao: false,
    shadow: 1024,
    reflect: 0,
    dome: [1536, 384],
    domeTiles: [16, 8],
    domePerFrame: 1,
    cloudSteps: 44,
    ground: 512,
    grass: 0.28,
    detail: 0.6,
    tex: 0.5,
  },
  medium: {
    name: 'medium',
    max: 2.1e6,
    dpr: 1.25,
    msaa: 2,
    ao: true,
    shadow: 1536,
    reflect: 0.33,
    dome: [2048, 512],
    domeTiles: [16, 8],
    domePerFrame: 1,
    cloudSteps: 56,
    ground: 1024,
    grass: 0.6,
    detail: 0.85,
  },
  high: {
    name: 'high',
    max: 4.2e6,
    dpr: 2,
    msaa: 4,
    ao: true,
    shadow: 2048,
    reflect: 0.5,
    dome: [3072, 768],
    domeTiles: [16, 6],
    domePerFrame: 1,
    cloudSteps: 72,
    ground: 1024,
    grass: 1,
    detail: 1,
    treeShadow: 90,
  },
  ultra: {
    name: 'ultra',
    max: 8.4e6,
    dpr: 3,
    msaa: 4,
    ao: true,
    shadow: 3072,
    reflect: 0.6,
    dome: [4096, 1024],
    domeTiles: [16, 8],
    domePerFrame: 2,
    cloudSteps: 88,
    ground: 1024,
    grass: 1.35,
    detail: 1.25,
    treeShadow: 130,
  },
};
/** A chip that takes longer for the trial than this many milliseconds gets the lowest level. */
export const SLOW = 24;
/** A chip this fast in the long trial can fill a 4K screen. */
export const FAST = 3.6;
/**
 * Milliseconds the graphics chip takes for a fixed piece of work, the best of a few tries: about 1 on an M5 Pro, and 10
 * for the long trial of 240 rounds.
 */
export function trial(gl, rounds = 24) {
  const p = gl.createProgram();
  for (const [kind, text] of [
    [
      gl.VERTEX_SHADER,
      /* glsl */ `
        #version 300 es
        void main() { gl_Position = vec4( ivec2( gl_VertexID & 1, gl_VertexID >> 1 ) * 4 - 1, 0, 1 ); }
      `,
    ],
    [
      gl.FRAGMENT_SHADER,
      /* glsl */ `
        #version 300 es
        precision highp float;
        uniform float k;
        out vec4 o;
        // Hash without Sine, David Hoskins, MIT (THIRD-PARTY.txt)
        float h( vec3 p ) {
          p = fract( p * .1031 );
          p += dot( p, p.zyx + 31.32 );
          return fract( ( p.x + p.y ) * p.z );
        }
        float n( vec3 p ) {
          vec3 i = floor( p ), f = p - i;
          f *= f * ( 3. - 2. * f );
          vec2 e = vec2( 0, 1 );
          return mix( mix( mix( h( i ), h( i + e.yxx ), f.x ), mix( h( i + e.xyx ), h( i + e.yyx ), f.x ), f.y ),
              mix( mix( h( i + e.xxy ), h( i + e.yxy ), f.x ), mix( h( i + e.xyy ), h( i + e.yyy ), f.x ), f.y ), f.z );
        }
        void main() {
          vec3 p = vec3( gl_FragCoord.xy * .02, k );
          float s = 0.;
          for ( int i = 0; i < ${rounds}; i++ ) {
            s += n( p );
            p = p.yzx * 1.31 + 7.7;
          }
          o = vec4( s / ${rounds}. );
        }
      `,
    ],
  ]) {
    const s = gl.createShader(kind);
    gl.shaderSource(s, text.trim()); // the version has to be the very first thing
    gl.compileShader(s);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  gl.useProgram(p);
  gl.canvas.width = gl.canvas.height = 1024;
  gl.viewport(0, 0, 1024, 1024);
  const k = gl.getUniformLocation(p, 'k');
  const px = new Uint8Array(4);
  let best = 1e9;
  for (let i = 0, t0 = performance.now(); i < 3 || (i < 7 && performance.now() - t0 < 250); i++) {
    const t = performance.now();
    gl.uniform1f(k, i);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    if (i) best = Math.min(best, performance.now() - t); // the first one includes the compiler
  }
  return best;
}
/** The name of the graphics chip and its driver. */
export function chipName(gl) {
  const e = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}
/** Names under which a browser draws with the processor alone, at some two seconds for every picture. */
export const SOFT = /swiftshader|llvmpipe|softpipe|software|basic render/i;
/** The level to start with, by the name of the graphics chip. */
export function guessQuality(name) {
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch) return /apple gpu|adreno.*(7[3-9]\d|8\d\d)|immortalis|mali-g7[1-9]\d/i.test(name) ? 'medium' : 'low';
  if (/rtx|radeon (rx|pro)|geforce (gtx 1[06]|gtx 9[78])|apple m\d+ (pro|max|ultra)|arc.*[ab]\d{3}|quadro/i.test(name))
    return 'high';
  if (/apple m[1-9]|geforce|radeon|iris|arc/i.test(name)) return 'medium';
  return /intel/i.test(name) ? 'low' : 'medium';
}
