import * as THREE from 'three';

const TYPE = { i1: Int8Array, u1: Uint8Array, i2: Int16Array, u2: Uint16Array, i4: Int32Array, u4: Uint32Array, f4: Float32Array };

/** All the files of loadBin() and loadCobalt(), in bytes. A test compares it with the disk. */
export const WEIGHT = 24038351;

/** The body of a file; step(bytes) hears of every piece that arrives. */
async function take(url, step) {
  const res = await fetch(url); if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.body.pipeThrough(new TransformStream({ transform(piece, out) { step?.(piece.length); out.enqueue(piece); } }));
}

/** Reads the container written by tools/fracture.py: raw deflate, JSON header, delta + byte-plane coded integers. */
export async function loadBin(url, step) { return parseBin(await new Response((await take(url, step)).pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }

export function parseBin(buf) {
  const u8 = new Uint8Array(buf), n = new DataView(buf).getUint32(4, true);
  if (String.fromCharCode(...u8.subarray(0, 4)) !== 'PDT1') throw new Error('not a PDT1 container');
  const { meta, arrays } = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + n))), out = { meta };
  for (const [k, { t, c, n: count, o, d }] of Object.entries(arrays)) {
    const T = TYPE[t], S = T.BYTES_PER_ELEMENT, at = 8 + n + o, total = count * c;
    if (!d) { out[k] = new T(buf.slice(at, at + total * S)); continue; }
    const a = new T(total), planes = [];
    for (let p = 0; p < S; p++) planes.push(u8.subarray(at + p * total, at + (p + 1) * total));
    for (let j = 0, s = 0; j < c; j++) for (let i = 0, acc = 0; i < count; i++, s++) {
      let v = planes[0][s];
      for (let p = 1; p < S; p++) v |= planes[p][s] << (8 * p);
      a[i * c + j] = acc = (acc + v) | 0; // typed-array store wraps to the right width
    }
    out[k] = a;
  }
  return out;
}

/** The sixteen painted motifs, uploaded layer by layer so no 64 MB copy ever sits in JS memory. */
export async function loadCobalt(renderer, urls, size, step) {
  const gl = renderer.getContext(), tex = new THREE.DataArrayTexture(null, size, size, urls.length);
  Object.assign(tex, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()), needsUpdate: true });
  tex.source.dataReady = false; // allocate only: layers are uploaded below
  renderer.initTexture(tex);
  await Promise.all(urls.map(async (url, i) => {
    const bmp = await createImageBitmap(await new Response(await take(url, step)).blob(), { resizeWidth: size, resizeHeight: size, resizeQuality: 'high', colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, renderer.properties.get(tex).__webglTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    bmp.close();
  }));
  renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, renderer.properties.get(tex).__webglTexture);
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  return tex;
}
