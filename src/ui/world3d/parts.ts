import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

/**
 * VARCO 3D로 만든 부품 모형(나무·자원·산·일꾼 무리·배·성·광산·공장·연구소·유정). 파일은 ./parts/*.glb (tools/models/bake.mjs로 텍스처를 살린 채 줄인 것).
 * 타일은 이 부품을 코드로 조립한다: 바닥판 + 테두리 나무 + 가운데 자원/언덕/산 + 앞 모서리 일꾼·깃발.
 * 파일은 비동기로 불러오므로 part()는 빈 Group을 바로 돌려주고, 불러온 뒤 그 안에 모형을 채운다.
 */

export type PartName =
  | 'fir' | 'oak' | 'pine' | 'oval' | 'snow_spruce' | 'snow_pine' | 'jungle' | 'palm'
  | 'horse' | 'cattle' | 'sheep' | 'deer' | 'ivory' | 'furs' | 'whale' | 'fish' | 'crab' | 'pearls'
  | 'wheat' | 'sugar' | 'banana' | 'cocoa' | 'incense'
  | 'mountain' | 'workers' | 'boat' | 'castle' | 'mine' | 'factory' | 'lab' | 'oilrig'
  | 'kilimanjaro' | 'eldorado' | 'old_faithful' | 'solomon' | 'victoria' | 'reef'

const urls = import.meta.glob('./parts/*.glb', { query: '?url', import: 'default', eager: true }) as Record<string, string>

/** 불러온 원본: 밑면 가운데가 원점, 가장 긴 변이 1 */
const templates = new Map<PartName, THREE.Object3D>()
const waiting = new Map<PartName, { holder: THREE.Group; tint?: string }[]>()
let loading = false

/** 색을 곱한 재질 (같은 원본 재질 + 같은 색이면 하나를 나눠 쓴다) */
const tinted = new Map<string, THREE.Material>()
function tintMaterial(m: THREE.Material, tint: string): THREE.Material {
  const key = m.uuid + tint
  let t = tinted.get(key)
  if (!t) {
    t = m.clone()
    if (t instanceof THREE.MeshStandardMaterial) t.color.multiply(new THREE.Color(tint))
    tinted.set(key, t)
  }
  return t
}

function normalize(root: THREE.Object3D): THREE.Object3D {
  root.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(root)
  const size = box.getSize(new THREE.Vector3())
  const k = 1 / Math.max(size.x, size.y, size.z, 1e-6)
  const wrap = new THREE.Group()
  root.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2)
  const inner = new THREE.Group()
  inner.scale.setScalar(k)
  inner.add(root)
  wrap.add(inner)
  root.traverse((x) => {
    if (x instanceof THREE.Mesh) {
      if (!x.geometry.getAttribute('normal')) x.geometry.computeVertexNormals()
      const m = x.material as THREE.MeshStandardMaterial
      m.metalness = 0
      m.roughness = 0.9
      x.castShadow = true
      x.receiveShadow = true
      x.userData.shared = true // 여러 타일이 같은 도형을 나눠 쓰므로 타일을 치울 때 버리지 않는다
    }
  })
  return wrap
}

function fill(holder: THREE.Group, t: THREE.Object3D, tint?: string) {
  const c = t.clone(true)
  c.traverse((x) => {
    if (x instanceof THREE.Mesh) {
      if (tint) x.material = tintMaterial(x.material as THREE.Material, tint)
      x.userData.shared = true
    }
  })
  holder.add(c)
}

function startLoading() {
  if (loading) return
  loading = true
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder) // 도형은 meshopt로 압축되어 있다
  for (const [path, url] of Object.entries(urls)) {
    const name = path.replace(/^.*\/(.*)\.glb$/, '$1') as PartName
    loader.load(
      url,
      (g) => {
        const t = normalize(g.scene)
        templates.set(name, t)
        for (const w of waiting.get(name) ?? []) fill(w.holder, t, w.tint)
        waiting.delete(name)
      },
      undefined,
      () => waiting.delete(name), // 못 불러오면 그 자리는 비워 둔다
    )
  }
}

/**
 * 부품 하나. size는 가장 긴 변의 길이(타일 한 변 = 1), tint는 꼭짓점 색에 곱할 색(예: 눈 덮인 나무를 더 희게).
 * 밑면 가운데가 원점이므로 position만 정하면 된다.
 */
export function part(name: PartName, size: number, tint?: string): THREE.Group {
  startLoading()
  const holder = new THREE.Group()
  holder.scale.setScalar(size)
  const t = templates.get(name)
  if (t) fill(holder, t, tint)
  else {
    const list = waiting.get(name) ?? []
    list.push({ holder, tint })
    waiting.set(name, list)
  }
  return holder
}

/** 미리 불러오기 (3D 화면을 켤 때) */
export function preloadParts() {
  startLoading()
}
