// Shrinks the Blender kit (public/models/kit.glb) with KHR_mesh_quantization: vertex data
// is stored as small integers instead of 32-bit floats, roughly halving the file. three's
// GLTFLoader reads the extension natively (no decoder, nothing downloaded); the game turns
// it back into floats on load (kit.ts dequantize), so nothing else changes at run time.
//
//   POSITION    int16 per primitive, scaled to its own extent (sub-millimetre steps)
//   NORMAL      int8 normalized (padded to 4 bytes)
//   TEXCOORD_0  int16, scaled to its own range (box-projected metres)
//   TEXCOORD_1  uint8 normalized (roughness / metalness, 0..1)
//   COLOR_0     uint8 normalized
//   _SWAY       uint8 normalized (wind weight, 0..1)
// Scales for the non-normalized attributes go in primitive.extras.quant, which three
// copies into geometry.userData.
//
//   node tools/blender/pack-glb.mjs public/models/kit.glb      (npm run models runs it)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FLOAT = 5126;
const BYTE = 5120;
const UBYTE = 5121;
const SHORT = 5122;
const USHORT = 5123;
const COMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const SIZE = { [FLOAT]: 4, [BYTE]: 1, [UBYTE]: 1, [SHORT]: 2, [USHORT]: 2, 5125: 4 };

/** Read every element of an accessor as plain numbers (normalized ints -> 0..1 / -1..1). */
function readAccessor(j, bin, acc) {
  const bv = j.bufferViews[acc.bufferView];
  const n = COMP[acc.type];
  const cs = SIZE[acc.componentType];
  const stride = bv.byteStride || n * cs;
  const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const out = new Float64Array(acc.count * n);
  for (let i = 0; i < acc.count; i++)
    for (let c = 0; c < n; c++) {
      const o = base + i * stride + c * cs;
      let v;
      switch (acc.componentType) {
        case FLOAT: v = dv.getFloat32(o, true); break;
        case USHORT: v = dv.getUint16(o, true); if (acc.normalized) v /= 65535; break;
        case UBYTE: v = dv.getUint8(o); if (acc.normalized) v /= 255; break;
        case SHORT: v = dv.getInt16(o, true); if (acc.normalized) v = Math.max(-1, v / 32767); break;
        case BYTE: v = dv.getInt8(o); if (acc.normalized) v = Math.max(-1, v / 127); break;
        case 5125: v = dv.getUint32(o, true); break;
        default: throw new Error(`component type ${acc.componentType}`);
      }
      out[i * n + c] = v;
    }
  return out;
}

/** How to store each attribute: component type, normalized, and whether it gets a scale. */
const PLAN = {
  POSITION: { ct: SHORT, norm: false, scaled: true },
  NORMAL: { ct: BYTE, norm: true },
  TEXCOORD_0: { ct: SHORT, norm: false, scaled: true },
  TEXCOORD_1: { ct: UBYTE, norm: true },
  COLOR_0: { ct: UBYTE, norm: true },
  _SWAY: { ct: UBYTE, norm: true },
};

export function packGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
  const jsonLen = buf.readUInt32LE(12);
  const j = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  if (j.extensionsUsed?.includes('KHR_mesh_quantization')) return { buf, skipped: true };
  const binStart = 20 + jsonLen + 8;
  const bin = buf.subarray(binStart, binStart + buf.readUInt32LE(20 + jsonLen));

  const chunks = [];
  let offset = 0;
  const views = [];
  const accessors = [];
  const push = (bytes, stride, target) => {
    const pad = (4 - (offset % 4)) % 4;
    if (pad) {
      chunks.push(Buffer.alloc(pad));
      offset += pad;
    }
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, ...(stride ? { byteStride: stride } : {}), ...(target ? { target } : {}) });
    chunks.push(bytes);
    offset += bytes.length;
    return views.length - 1;
  };
  const copyAccessor = (acc, target) => {
    const vals = readAccessor(j, bin, acc);
    const cs = SIZE[acc.componentType];
    const n = COMP[acc.type];
    const out = Buffer.alloc(vals.length * cs);
    for (let i = 0; i < vals.length; i++) {
      const v = vals[i];
      if (acc.componentType === FLOAT) out.writeFloatLE(v, i * 4);
      else if (acc.componentType === USHORT) out.writeUInt16LE(acc.normalized ? Math.round(v * 65535) : v, i * 2);
      else if (acc.componentType === 5125) out.writeUInt32LE(v, i * 4);
      else if (acc.componentType === UBYTE) out.writeUInt8(acc.normalized ? Math.round(v * 255) : v, i);
      else throw new Error(`copy of component type ${acc.componentType}`);
    }
    const bv = push(out, target === 34962 && (n * cs) % 4 ? 4 * Math.ceil((n * cs) / 4) : 0, target);
    accessors.push({ ...acc, bufferView: bv, byteOffset: 0 });
    return accessors.length - 1;
  };

  let before = 0;
  let after = 0;
  for (const mesh of j.meshes)
    for (const prim of mesh.primitives) {
      const quant = {};
      for (const [name, ai] of Object.entries(prim.attributes)) {
        const acc = j.accessors[ai];
        const plan = PLAN[name];
        const n = COMP[acc.type];
        before += acc.count * n * SIZE[acc.componentType];
        if (!plan) {
          prim.attributes[name] = copyAccessor(acc, 34962);
          continue;
        }
        const vals = readAccessor(j, bin, acc);
        let scale = 1;
        if (plan.scaled) {
          let m = 0;
          for (const v of vals) m = Math.max(m, Math.abs(v));
          scale = m > 0 ? m / 32767 : 1;
          quant[name] = scale;
        }
        const cs = SIZE[plan.ct];
        const elem = n * cs;
        const stride = 4 * Math.ceil(elem / 4);
        const out = Buffer.alloc(acc.count * stride);
        const min = new Array(n).fill(Infinity);
        const max = new Array(n).fill(-Infinity);
        for (let i = 0; i < acc.count; i++)
          for (let c = 0; c < n; c++) {
            const v = vals[i * n + c];
            const o = i * stride + c * cs;
            let q;
            if (plan.ct === SHORT) {
              q = Math.max(-32767, Math.min(32767, Math.round(v / scale)));
              out.writeInt16LE(q, o);
            } else if (plan.ct === BYTE) {
              q = Math.max(-127, Math.min(127, Math.round(v * 127)));
              out.writeInt8(q, o);
            } else {
              q = Math.max(0, Math.min(255, Math.round(v * 255)));
              out.writeUInt8(q, o);
            }
            min[c] = Math.min(min[c], q);
            max[c] = Math.max(max[c], q);
          }
        after += out.length;
        const bv = push(out, stride !== elem ? stride : 0, 34962);
        // Bounds are required on POSITION; they are in stored units here and the game
        // recomputes bounding boxes after dequantizing.
        accessors.push({
          bufferView: bv,
          componentType: plan.ct,
          ...(plan.norm ? { normalized: true } : {}),
          count: acc.count,
          type: acc.type,
          ...(name === 'POSITION' ? { min, max } : {}),
        });
        prim.attributes[name] = accessors.length - 1;
      }
      if (prim.indices !== undefined) {
        const ia = j.accessors[prim.indices];
        before += ia.count * SIZE[ia.componentType];
        after += ia.count * SIZE[ia.componentType];
        prim.indices = copyAccessor(ia, 34963);
      }
      if (Object.keys(quant).length) prim.extras = { ...(prim.extras || {}), quant };
    }
  // Anything else that referenced the old binary (images etc.) isn't produced by the kit.
  if (j.images?.length) throw new Error('pack-glb: kit has images; extend the packer first');
  j.accessors = accessors;
  j.bufferViews = views;
  const binOut = Buffer.concat(chunks);
  j.buffers = [{ byteLength: binOut.length }];
  j.extensionsUsed = [...new Set([...(j.extensionsUsed || []), 'KHR_mesh_quantization'])];
  j.extensionsRequired = [...new Set([...(j.extensionsRequired || []), 'KHR_mesh_quantization'])];

  let json = Buffer.from(JSON.stringify(j), 'utf8');
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const binPadded = Buffer.concat([binOut, Buffer.alloc((4 - (binOut.length % 4)) % 4)]);
  const total = 12 + 8 + json.length + 8 + binPadded.length;
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(total, 8);
  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(json.length, 0);
  jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(binPadded.length, 0);
  bh.writeUInt32LE(0x004e4942, 4);
  return { buf: Buffer.concat([head, jh, json, bh, binPadded]), before, after };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = process.argv[2];
  if (!path) {
    console.error('usage: node tools/blender/pack-glb.mjs <file.glb>');
    process.exit(1);
  }
  const src = readFileSync(path);
  const res = packGlb(src);
  if (res.skipped) {
    console.log(`${path}: already quantized`);
  } else {
    writeFileSync(path, res.buf);
    console.log(`${path}: ${src.length} -> ${res.buf.length} bytes (vertex data ${res.before} -> ${res.after})`);
  }
}
