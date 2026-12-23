import * as THREE from 'three';
import { G } from '../render/shared.js';
import { Sky } from '../render/sky.js';
import { Lacquer } from '../render/lacquer.js';
import { LAYER, ShardSet } from '../sim/shards.js';
import { Sea, SEA_GLSL } from '../sim/sea.js';
import { cast, compile, target } from './fsq.js';

/** Owns the renderer and the frame: shadow map, mirror image, HDR main pass, then the lens (post). */
export class Engine {
  constructor(canvas, sea = 1) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
    r.autoClear = false; r.info.autoReset = false; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.setClearColor(0, 1);
    // Direct3D and Metal take the flat values of a triangle from its first corner. Asked for the last, WebGL's habit, they need a geometry shader or a new index for every draw.
    const pv = r.extensions.get('WEBGL_provoking_vertex'); ShardSet.first = !!pv; pv?.provokingVertexWEBGL(pv.FIRST_VERTEX_CONVENTION_WEBGL);
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(35, 1, .05, 6000);
    this.scene.matrixWorldAutoUpdate = true; this.sky = new Sky(); this.sea = new Sea(r, sea); this.lacquer = new Lacquer(this.sea.uniforms, SEA_GLSL); this.scene.add(this.lacquer.mesh, this.sky.mesh);
    this.shadowCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.shadowCam.layers.set(LAYER.SHADOW); this.focus = new THREE.Vector4(0, 0, 0, 10); // shadow centre and radius
    this.mirrorCam = new THREE.PerspectiveCamera(); this.mirrorCam.layers.set(LAYER.MIRROR); this.seaVisible = true; this.samples = 4; this.mirrorScale = .5; this.setShadow(2048);
  }

  /** Swap the simulation for a coarser or finer one; waves and gold move over. The old one goes last: its programs serve again. */
  setSea(quality) { const old = this.sea; this.sea = new Sea(this.renderer, quality); this.sea.adopt(old); Object.assign(this.lacquer.uniforms, this.sea.uniforms); compile(this.renderer, cast(this.sea.programs)); old.dispose(); }

  setShadow(size) {
    if (this.shadow?.width === size) return;
    this.shadow?.depthTexture.dispose(); this.shadow?.dispose();
    const d = new THREE.DepthTexture(size, size, THREE.UnsignedIntType); d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter;
    this.shadow = new THREE.WebGLRenderTarget(size, size, { depthTexture: d, depthBuffer: true, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); G.uShadow.value = d; G.uShadowTexel.value.x = 1 / size;
  }

  resize(w, h) {
    this.w = w; this.h = h; this.camera.aspect = w / h; this.main?.depthTexture.dispose(); this.main?.dispose(); this.mirror?.dispose();
    this.main = target(w, h, { samples: this.samples, depthBuffer: true, depthTexture: new THREE.DepthTexture(w, h, THREE.FloatType) });
    this.mirror = target(Math.max(8, w * this.mirrorScale | 0), Math.max(8, h * this.mirrorScale | 0), { samples: Math.min(4, this.samples), depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.lacquer.uniforms.uMirror.value = this.mirror.texture;
  }

  render() {
    const { renderer: r, scene, camera, shadowCam: sc, mirrorCam: mc, focus: f, lacquer } = this; r.info.reset();
    camera.updateMatrixWorld(); camera.updateProjectionMatrix(); G.uEye.value.setFromMatrixPosition(camera.matrixWorld); scene.updateMatrixWorld(); G.uSeaWave.value = this.sea.uniforms.uSeaWave.value; G.uSeaWindow.value = this.sea.uniforms.uSeaWindow.value;
    // moonlight shadow, snapped to texels so it does not swim
    const L = G.uMoonDir.value, t = 2 * f.w / this.shadow.width; sc.left = sc.bottom = -f.w; sc.right = sc.top = f.w; sc.near = 0; sc.far = f.w * 6; sc.position.set(f.x, f.y, f.z).addScaledVector(L, f.w * 3); sc.up.set(0, 1, 0); sc.lookAt(f.x, f.y, f.z); sc.updateMatrixWorld();
    const p = new THREE.Vector3(f.x, f.y, f.z).applyMatrix4(sc.matrixWorldInverse); sc.position.add(new THREE.Vector3(p.x % t, p.y % t, 0).applyQuaternion(sc.quaternion)); sc.updateMatrixWorld(); sc.updateProjectionMatrix();
    G.uShadowMat.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(sc.projectionMatrix).multiply(sc.matrixWorldInverse); G.uShadowTexel.value.y = t;
    r.setRenderTarget(this.shadow); r.clear(true, true, false); r.render(scene, sc);
    // the world upside down, seen from under the lacquer
    lacquer.mesh.visible = this.seaVisible && camera.position.y > 0;
    if (lacquer.mesh.visible) {
      const e = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld), d = new THREE.Vector3(0, 0, -1).transformDirection(camera.matrixWorld), u = new THREE.Vector3(0, 1, 0).transformDirection(camera.matrixWorld);
      mc.position.set(e.x, -e.y, e.z); mc.up.set(-u.x, u.y, -u.z); mc.lookAt(e.x + d.x, -e.y - d.y, e.z + d.z); mc.updateMatrixWorld(); mc.projectionMatrix.copy(camera.projectionMatrix); { const P = mc.projectionMatrix.elements; P[0] /= 1.12; P[8] /= 1.12; P[5] /= 1.12; P[9] /= -1.12; } // waves look past the edge of the picture; a lens that is off centre (setViewOffset) is so upside down here
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), .02).applyMatrix4(mc.matrixWorldInverse), c = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant), P = mc.projectionMatrix.elements; // oblique near plane: nothing below the surface
      const q = new THREE.Vector4((Math.sign(c.x) + P[8]) / P[0], (Math.sign(c.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]); c.multiplyScalar(2 / c.dot(q)); P[2] = c.x; P[6] = c.y; P[10] = c.z + 1; P[14] = c.w; mc.projectionMatrixInverse.copy(mc.projectionMatrix).invert();
      lacquer.uniforms.uMirrorMat.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(mc.projectionMatrix).multiply(mc.matrixWorldInverse);
      const eye = G.uEye.value.clone(), det = G.uDetail.value; G.uEye.value.copy(mc.position); G.uDetail.value = 0; r.setRenderTarget(this.mirror); r.clear(true, true, false); r.render(scene, mc); G.uEye.value.copy(eye); G.uDetail.value = det;
      lacquer.uniforms.uCentre.value.set(e.x, e.z, 5200, Math.max(.01, e.y * .25));
    }
    r.setRenderTarget(this.main); r.clear(true, true, false); r.render(scene, camera);
  }
}
