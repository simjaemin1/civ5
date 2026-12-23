// VARCO 3D에서 받은 GLB(4만 면, 2048 텍스처, 5~17MB)를 텍스처를 살린 채 웹용으로 줄인다 (약 150~550KB).
// 면 수는 meshoptimizer 단순화(UV를 함께 보아 텍스처가 덜 뭉개지게, 이음매를 넘어서도 줄임)로,
// 텍스처는 webp로 줄이고, 도형은 meshopt로 압축한다 (three.js에서는 MeshoptDecoder가 필요하다. parts.ts 참고).
// 노멀 맵은 잎·벽돌 같은 결을 살리므로 남긴다 (NONORMAL=1이면 버린다). UVW는 UV 무게 (기본 1, 부품은 5로 만들었다).
// 사용: cd tools/models && npm install && UVW=5 node bake.mjs <입력.glb> <출력.glb> [목표 면 수=5000] [텍스처 크기=512]
// 결과는 src/ui/world3d/parts/ 에 둔다 (나무·산·일꾼·배 6000면, 동물·작물 5000면, 성·광산 9000면에 1024 텍스처).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, quantize, textureCompress, meshopt } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
const [,, inp, out, target = '5000', tex = '512'] = process.argv;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(inp);
await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
  const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices();
  const n = pos.getCount(); const p = new Float32Array(n * 3); const t = [0, 0, 0];
  for (let i = 0; i < n; i++) { pos.getElement(i, t); p.set(t, i * 3); }
    const uvA = prim.getAttribute('TEXCOORD_0'); const uv = new Float32Array(n * 2); const tt = [0, 0];
  for (let i = 0; i < n; i++) { uvA.getElement(i, tt); uv.set(tt, i * 2); }
  const w = +(process.env.UVW ?? 1);
  const [ni, err] = w > 0
    ? MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(idx.getArray()), p, 3, uv, 2, [w, w], null, Math.min(idx.getCount(), +target * 3), 0.05, ['Permissive'])
    : MeshoptSimplifier.simplify(new Uint32Array(idx.getArray()), p, 3, Math.min(idx.getCount(), +target * 3), 0.05, ['Permissive']);
  // 쓰이는 꼭짓점만 남긴다
  const remap = new Int32Array(n).fill(-1); let k = 0;
  for (const v of ni) if (remap[v] < 0) remap[v] = k++;
  for (const sem of prim.listSemantics()) {
    const a = prim.getAttribute(sem); const size = a.getElementSize(); const el = new Array(size);
    const arr = new Float32Array(k * size);
    for (let i = 0; i < n; i++) if (remap[i] >= 0) { a.getElement(i, el); arr.set(el, remap[i] * size); }
    prim.setAttribute(sem, doc.createAccessor().setType(a.getType()).setArray(arr).setBuffer(a.getBuffer()));
  }
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(Array.from(ni, (v) => remap[v]))).setBuffer(idx.getBuffer()));
  console.log('tris', ni.length / 3, 'err', err.toFixed(4));
}
for (const m of doc.getRoot().listMaterials()) { if (process.env.NONORMAL) m.setNormalTexture(null); m.setMetallicFactor(0); m.setRoughnessFactor(0.9); }
await doc.transform(
  prune(), dedup(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [+tex, +tex], quality: 82 }),
  quantize(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }), prune(),
);
await io.write(out, doc);
