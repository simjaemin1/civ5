// VARCO 3D에서 받은 GLB(4만 면, 2048 텍스처, 10~15MB)를 웹용으로 줄인다.
// 텍스처 색을 꼭짓점 색으로 옮기고 텍스처를 버린 뒤, 위치가 같은 꼭짓점을 합쳐 면 수를 줄인다 (약 15~40KB).
// 사용: cd tools/models && npm install && node bake.mjs <입력.glb> <출력.glb> [목표 면 수=3000] [허용 오차=0.05]
// 결과는 src/ui/world3d/parts/ 에 둔다 (나무는 1200면, 나머지는 3000면으로 만들었다).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { simplify, prune, dedup, quantize } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
const [,, inp, out, target='3000', err='0.05'] = process.argv; let ratio=0.06;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inp);
for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
  const mat = prim.getMaterial(); const tex = mat?.getBaseColorTexture(); const uv = prim.getAttribute('TEXCOORD_0');
  if (!tex || !uv) continue;
  const { data, info } = await sharp(Buffer.from(tex.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const n = uv.getCount(); const col = new Float32Array(n * 4); const t = [0,0];
  const lin = c => { c/=255; return c<=0.04045? c/12.92 : ((c+0.055)/1.055)**2.4; };
  for (let i=0;i<n;i++){ uv.getElement(i,t); let x=Math.min(info.width-1,Math.max(0,Math.floor((t[0]%1+1)%1*info.width))); let y=Math.min(info.height-1,Math.max(0,Math.floor((t[1]%1+1)%1*info.height)));
    const o=(y*info.width+x)*3; col.set([lin(data[o]),lin(data[o+1]),lin(data[o+2]),1], i*4); }
  // merge by position (quantized), average color
  const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices(); const p=[0,0,0];
  const map = new Map(); const np=[]; const nc=[]; const cnt=[]; const remap=new Uint32Array(n);
  for (let i=0;i<n;i++){ pos.getElement(i,p); const k=p.map(v=>Math.round(v*1e4)).join(',');
    let j=map.get(k); if (j===undefined){ j=cnt.length; map.set(k,j); np.push(...p); nc.push(0,0,0,0); cnt.push(0);} 
    for (let c=0;c<4;c++) nc[j*4+c]+=col[i*4+c]; cnt[j]++; remap[i]=j; }
  for (let j=0;j<cnt.length;j++) for (let c=0;c<4;c++) nc[j*4+c]/=cnt[j];
  const ia = idx.getArray(); ratio = Math.min(1, (+target*3)/ia.length); const ni = new Uint32Array(ia.length); for (let i=0;i<ia.length;i++) ni[i]=remap[ia[i]];
  const buf = pos.getBuffer();
  prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(np)).setBuffer(buf));
  prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC4').setArray(new Float32Array(nc)).setBuffer(buf));
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(ni).setBuffer(buf));
  prim.setAttribute('TEXCOORD_0', null);
  prim.setAttribute('NORMAL', null);
  mat.setBaseColorTexture(null).setNormalTexture(null).setMetallicFactor(0).setRoughnessFactor(1);
}
await MeshoptSimplifier.ready;
await doc.transform(prune(), simplify({ simplifier: MeshoptSimplifier, ratio: +ratio, error: +err }), dedup(), quantize({quantizeColor: 8}), prune());
await io.write(out, doc);
