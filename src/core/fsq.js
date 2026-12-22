import * as THREE from 'three';

// One full-screen triangle, shared by every GPU pass.
const tri = new THREE.BufferGeometry();
tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
tri.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
const cam = new THREE.Camera();
const mesh = new THREE.Mesh(tri);
mesh.frustumCulled = false;
const scene = new THREE.Scene().add(mesh);
scene.matrixWorldAutoUpdate = false;

/** Fragment pass. `fs` is GLSL3 and writes `out vec4 o` (declare your own outputs for MRT); `vUv` is provided. */
export function pass(fs, uniforms = {}, opts = {}) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms, ...opts,
    vertexShader: 'in vec3 position; out vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray; precision highp sampler2DShadow; in vec2 vUv;\n${/\bout\s+(?:highp\s+|mediump\s+)?vec/.test(fs) ? '' : 'out vec4 o;\n'}${fs}`,
  });
}

export function run(renderer, material, target = null) {
  mesh.material = material;
  renderer.setRenderTarget(target);
  renderer.render(scene, cam);
}

/** Links the programs of a scene ahead of time, beside the main thread where the browser can. */
export const compile = (renderer, scene) => renderer[renderer.extensions.has('KHR_parallel_shader_compile') ? 'compileAsync' : 'compile'](scene, cam); // without it three warns, and waits for nothing
/** Passes, put in a scene for compile(). */
export const cast = materials => new THREE.Scene().add(...materials.map(m => new THREE.Mesh(tri, m)));

export const target = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, {
  type: THREE.HalfFloatType, format: THREE.RGBAFormat, colorSpace: THREE.NoColorSpace,
  minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false, ...o,
});
