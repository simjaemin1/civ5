import * as THREE from 'three'
import { RESOURCES, type TileCard, type Terrain } from '../../engine'
import { clipPart, part, type PartName } from './parts'

/**
 * 지형 타일·도시·일꾼의 3D 모형. 타일은 부품을 조립해 만든다:
 * 바닥판(지형 바닥 그림) + 숲·정글이면 테두리 나무 + 가운데 자원/언덕/산(자원은 언덕 위) + 앞 모서리 일꾼 무리·깃발.
 * 나무·동물·작물·산·일꾼은 VARCO 3D 모형(parts.ts), 바닥 그림은 VARCO로 그린 이어 붙는 텍스처(./ground/*.webp),
 * 언덕은 코드로 그린 둔덕에 바닥 그림을 입힌다. 광물 자원과 바닥 장식은 기본 도형으로 그린다.
 */

export const TILE = 1
const BASE_H = 0.28

/** 같은 카드는 늘 같은 모양이 되도록 카드 id로 정하는 난수 */
function rng(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const mats = new Map<string, THREE.MeshStandardMaterial>()
/** 색마다 재질을 하나만 만들어 나눠 쓴다 */
function mat(color: string, opts: { rough?: number; metal?: number; emissive?: string; opacity?: number } = {}): THREE.MeshStandardMaterial {
  const key = `${color}|${opts.rough ?? 0.9}|${opts.metal ?? 0}|${opts.emissive ?? ''}|${opts.opacity ?? 1}`
  let m = mats.get(key)
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.rough ?? 0.9,
      metalness: opts.metal ?? 0,
      flatShading: true,
      emissive: opts.emissive ?? '#000000',
      transparent: (opts.opacity ?? 1) < 1,
      opacity: opts.opacity ?? 1,
    })
    mats.set(key, m)
  }
  return m
}

function mesh(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const o = new THREE.Mesh(geo, m)
  o.position.set(x, y, z)
  o.castShadow = true
  o.receiveShadow = true
  return o
}


/** 지형별 바닥 그림 (VARCO로 그린 이어 붙는 텍스처) */
type Ground = 'plains' | 'forest' | 'jungle' | 'desert' | 'tundra' | 'snow' | 'marsh' | 'sea' | 'mountain' | 'hill' | 'dirt' | 'lake' | 'oasis' | 'oil' | 'oil_sea'
const GROUND: Record<Terrain, Ground> = {
  평지: 'plains',
  정글: 'jungle',
  호수: 'lake', // 풀 물가에 둘러싸인 호수 그림 한 장 (VARCO)
  오아시스: 'oasis', // 모래 위 풀로 둘러싼 작은 샘 그림 (야자는 모형)
  숲: 'forest',
  언덕: 'hill',
  사막: 'desert',
  툰드라: 'tundra',
  습지: 'marsh',
  해안: 'sea',
  설원: 'snow',
  산: 'mountain',
}
const groundUrls = import.meta.glob('./ground/*.webp', { query: '?url', import: 'default', eager: true }) as Record<string, string>
const groundTex = new Map<Ground, THREE.Texture>()
function texture(name: Ground): THREE.Texture {
  let t = groundTex.get(name)
  if (!t) {
    t = new THREE.TextureLoader().load(groundUrls[`./ground/${name}.webp`])
    t.colorSpace = THREE.SRGBColorSpace
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = 4
    groundTex.set(name, t)
  }
  return t
}
const groundMats = new Map<string, THREE.MeshStandardMaterial>()
/** 바닥 그림 재질 (언덕은 꼭짓점 색으로 기슭·꼭대기 명암을 곱한다) */
function groundMat(name: Ground, vertexColors = false): THREE.MeshStandardMaterial {
  const key = name + (vertexColors ? '|vc' : '')
  let m = groundMats.get(key)
  if (!m) {
    const sea = name === 'sea'
    m = new THREE.MeshStandardMaterial({ map: texture(name), vertexColors, roughness: sea ? 0.25 : 0.95, metalness: sea ? 0.05 : 0 })
    groundMats.set(key, m)
  }
  return m
}

/** 타일 받침: 흙 옆면 + 지형 바닥 그림 윗면 */
function base(ground: Ground): THREE.Mesh {
  const geo = new THREE.BoxGeometry(TILE, BASE_H, TILE)
  // 옆면(+x,-x,+z,-z)은 높이가 낮으므로 흙 그림이 눌리지 않게 세로 좌표를 줄인다
  const uv = geo.getAttribute('uv')
  for (const f of [0, 1, 4, 5]) for (let i = f * 4; i < f * 4 + 4; i++) uv.setY(i, uv.getY(i) * BASE_H)
  const side = groundMat('dirt')
  const o = new THREE.Mesh(geo, [side, side, groundMat(ground), side, side, side])
  o.position.y = BASE_H / 2
  o.castShadow = true
  o.receiveShadow = true
  return o
}

/** 앞 오른쪽 모서리(화면 오른쪽 아래, 사용자 요청): 일꾼 무리·깃발 자리 */
export const FRONT = { x: 0.27, z: 0.27 }

type Free = (x: number, z: number) => boolean

/** 타일 위 아무 곳 (가장자리는 비워 둔다). free를 주면 그 자리가 빌 때까지 다시 고른다 */
const spotFree = (r: () => number, margin = 0.18, free?: Free) => {
  let p = { x: 0, z: 0 }
  for (let i = 0; i < 12; i++) {
    p = { x: (r() - 0.5) * (TILE - margin * 2), z: (r() - 0.5) * (TILE - margin * 2) }
    if (!free || free(p.x, p.z)) break
  }
  return p
}

function palm(g: THREE.Group, x: number, z: number, s: number) {
  const t = part('palm', 0.36 * s)
  t.position.set(x, BASE_H, z)
  g.add(t)
}

/** 갈대 덤불: 가늘고 긴 잎 여러 장이 비스듬히 뻗고, 몇 개는 끝에 갈색 이삭 */
function reeds(g: THREE.Group, x: number, z: number, s: number, r: () => number) {
  const leaf = mat('#8a9a3c', { rough: 0.8 })
  const dry = mat('#b49a4a', { rough: 0.8 })
  const head = mat('#6b4a2a', { rough: 0.9 })
  for (let i = 0; i < 9; i++) {
    const h = (0.07 + r() * 0.06) * s
    const a = r() * Math.PI * 2
    const tilt = 0.15 + r() * 0.35
    const blade = mesh(new THREE.ConeGeometry(0.0045 * s, h, 3), i % 3 ? leaf : dry, 0, 0, 0)
    const holder = new THREE.Group()
    holder.position.set(x + Math.cos(a) * 0.012 * s, BASE_H, z + Math.sin(a) * 0.012 * s)
    holder.rotation.set(Math.sin(a) * tilt, 0, -Math.cos(a) * tilt)
    blade.position.y = h / 2
    holder.add(blade)
    if (i % 4 === 0) {
      const cat = mesh(new THREE.CylinderGeometry(0.004 * s, 0.004 * s, 0.022 * s, 5), head, 0, h + 0.008 * s, 0)
      holder.add(cat)
    }
    g.add(holder)
  }
}

/** 지형 하나의 장식을 타일 위에 얹는다 (여러 지형이 적힌 카드는 장식을 섞는다) */
function decorate(g: THREE.Group, t: Terrain, r: () => number, share: number, free: Free) {
  const n = (k: number) => Math.max(1, Math.round(k * share))
  const spot = (rr: () => number, margin = 0.18) => spotFree(rr, margin, free)
  switch (t) {
    case '숲':
    case '정글':
    case '언덕':
    case '산':
      break // 테두리 나무·가운데 언덕/산은 terrainModel이 부품으로 놓는다
    case '설원':
      for (let i = 0; i < n(2); i++) {
        const p = spot(r)
        const t = part('snow_spruce', 0.26 + r() * 0.06)
        t.position.set(p.x, BASE_H, p.z)
        g.add(t)
      }
      break
    case '호수':
      break // 바닥 그림(물가 풀 + 호수)으로 그린다
    case '오아시스':
      // 샘은 바닥 그림 가운데에 있다. 야자는 샘을 둘러싸게 (앞 왼쪽 모서리 일꾼 자리는 비운다)
      palm(g, -0.32, -0.2, 1)
      palm(g, 0.3, -0.28, 0.85)
      palm(g, 0.36, 0.33, 0.8)
      palm(g, 0.02, -0.36, 0.7)
      break
    case '습지':
      // 바닥 그림(풀 덤불 사이 물웅덩이) 위에 갈대 덤불 몇 개를 세워 평지와 확실히 다르게
      for (let i = 0; i < n(5); i++) {
        const p = spot(r, 0.1)
        reeds(g, p.x, p.z, 1.5 + r() * 0.6, r)
      }
      break
    case '평지':
    case '사막':
    case '툰드라':
    case '해안':
      break // 바닥 그림으로 충분하다 (해안은 바닥판 전체가 바다, 해안선 없이)
  }
}

/** 자연경관 표시: 타일 위에 떠 있는 금빛 보석 (자원은 가운데 모형으로 그린다) */
function marker(g: THREE.Group, card: TileCard) {
  if (!card.wonder) return
  const color = '#ffd54a'
  const gem = mesh(new THREE.OctahedronGeometry(0.06, 0), mat(color, { rough: 0.3, metal: 0.4, emissive: '#6b4f00' }), 0.36, BASE_H + 0.42, -0.36)
  gem.name = 'gem'
  gem.castShadow = false
  g.add(gem)
}

/** 숲·정글 나무 종류: 지형 조합에 따라 고른다 (정글은 덩굴 늘어진 정글 나무와 야자) */
function treeKinds(terrains: Terrain[]): { kinds: PartName[]; tint?: string } {
  if (terrains.includes('정글')) return { kinds: ['jungle', 'jungle', 'palm'] }
  if (terrains.includes('설원')) return { kinds: ['snow_spruce', 'snow_pine'] }
  if (terrains.includes('툰드라')) return { kinds: ['pine', 'fir', 'snow_pine'] }
  return { kinds: ['oak', 'oval', 'fir', 'pine'] }
}

function tree(g: THREE.Group, r: () => number, kinds: PartName[], tint: string | undefined, x: number, z: number, s: number) {
  const t = part(kinds[Math.floor(r() * kinds.length)], s, tint)
  t.position.set(x, BASE_H, z)
  t.rotation.y = r() * Math.PI * 2
  t.userData.size = s
  g.add(t)
}

/** 타일 가장자리를 두르는 나무 (앞 모서리는 일꾼 자리로 비운다) */
function treeRing(g: THREE.Group, r: () => number, kinds: PartName[], tint?: string) {
  const d = 0.39
  const per = 4
  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < per; i++) {
      const u = -d + ((i + 0.5) / per) * d * 2 + (r() - 0.5) * 0.05
      const v = d + (r() - 0.5) * 0.04
      const [x, z] = side === 0 ? [u, -v] : side === 1 ? [v, u] : side === 2 ? [-u, v] : [-v, -u]
      if (Math.hypot(x - FRONT.x, z - FRONT.z) < 0.24) continue
      tree(g, r, kinds, tint, x, z, 0.27 + r() * 0.08)
    }
  }
}

/** 자원이 없는 숲·정글: 가운데 빈자리도 나무로 채운다 */
function treeFill(g: THREE.Group, r: () => number, kinds: PartName[], tint?: string) {
  const pts = [[0, 0], [-0.15, -0.12], [0.15, -0.1], [0.14, 0.15], [-0.02, 0.2], [0.02, -0.22], [-0.2, 0.04]]
  for (const [x, z] of pts) {
    if (Math.hypot(x - FRONT.x, z - FRONT.z) < 0.22) continue
    tree(g, r, kinds, tint, x + (r() - 0.5) * 0.06, z + (r() - 0.5) * 0.06, 0.3 + r() * 0.08)
  }
}

/** VARCO 모형으로 그리는 자원: 부품 이름과 크기(가장 긴 변) */
const RESOURCE_PART: Record<string, [PartName, number]> = {
  horse: ['horse', 0.46],
  cattle: ['cattle', 0.42],
  sheep: ['sheep', 0.4],
  deer: ['deer', 0.46],
  ivory: ['ivory', 0.46],
  furs: ['furs', 0.44],
  whale: ['whale', 0.62],
  fish: ['fish', 0.46],
  crab: ['crab', 0.44],
  pearls: ['pearls', 0.42],
  wheat: ['wheat', 0.55],
  sugar: ['sugar', 0.48],
  banana: ['banana', 0.5],
  cocoa: ['cocoa', 0.5],
  incense: ['incense', 0.62],
}

const at = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number): T => {
  o.position.set(x, y, z)
  return o
}

/** 언덕 높이: 타일 끝 모서리에서 0으로 시작해 가운데로 완만하게 올라간다 (산처럼 뾰족하지 않게) */
const HILL_H = 0.26
/** 가운데가 둥글게 부푼 모양 (cos의 0.8제곱: 모서리는 0, 가운데는 넓게 둥글다) */
const hillH = (x: number, z: number, h = HILL_H) => h * (Math.max(0, Math.cos(Math.PI * x)) * Math.max(0, Math.cos(Math.PI * z))) ** 0.8
/** 산 밑 바위 기슭 높이 (산 모형이 묻히지 않게 언덕보다 낮다) */
const FOOT_H = 0.12

/** 타일 윗면 전체를 덮는 언덕 (지형 색, 조금씩 얼룩진 로우폴리) */
function hillModel(ground: Ground, seed: number, top = HILL_H): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(TILE, TILE, 14, 14)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.getAttribute('position')
  const r = rng(seed)
  const cols: number[] = []
  const c = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const h = hillH(x, z, top)
    const edge = Math.abs(x) > 0.49 || Math.abs(z) > 0.49
    pos.setY(i, h + (edge ? 0 : (r() - 0.5) * 0.02 * (h / top + 0.2)))
    c.setScalar(Math.min(1, 0.8 + (r() - 0.5) * 0.04 + (h / top) * 0.2)) // 기슭은 어둡게, 꼭대기는 밝게 (바닥 그림에 곱한다)
    cols.push(c.r, c.g, c.b)
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3))
  geo.computeVertexNormals()
  const m = new THREE.Mesh(geo, groundMat(ground, true))
  m.position.y = BASE_H + 0.003
  m.receiveShadow = true
  m.castShadow = true
  return m
}

/** 언덕 경사면(flat이면 평평한 땅)에 바로 박힌 광물 (바위 없이). 덩어리 절반쯤이 땅에 묻힌다 */
function hillOre(g: THREE.Group, res: string, flat = false) {
  const ore: Record<string, { color: string; metal?: number; emissive?: string; shape: 'gem' | 'chunk' | 'block' }> = {
    iron: { color: '#8a4a33', metal: 0.7, shape: 'chunk' },
    gems: { color: '#e9fbff', metal: 0.2, emissive: '#3c6f80', shape: 'gem' },
    gold: { color: '#f2c230', metal: 0.9, emissive: '#5a4300', shape: 'chunk' },
    copper: { color: '#d0703a', metal: 0.45, emissive: '#3a1606', shape: 'chunk' },
    uranium: { color: '#86ff5c', metal: 0.1, emissive: '#2f9a14', shape: 'gem' },
    aluminum: { color: '#dde2e8', metal: 0.6, emissive: '#22262c', shape: 'chunk' }, // 문명 5처럼 은회색 금속 덩어리 (붉은 구덩이는 구리와 헷갈려서 바꿈)
    salt: { color: '#f6f3ee', metal: 0.15, emissive: '#2c2824', shape: 'chunk' }, // 흰 암염 덩어리 (다른 광물처럼 땅에 박는다)
    coal: { color: '#3a3a3f', metal: 0.55, emissive: '#060608', shape: 'chunk' }, // 윤이 나는 검은 덩어리 (너무 검으면 면이 안 보여 납작해 보인다)
    marble: { color: '#f3f1ec', shape: 'block' },
    stone: { color: '#a09c94', shape: 'block' },
  }
  const o = ore[res]
  if (!o) return false
  const m = mat(o.color, { rough: o.shape === 'gem' ? 0.15 : 0.5, metal: o.metal ?? 0, emissive: o.emissive })
  // 꼭대기에 큰 덩어리, 경사면을 따라 내려가며 작은 덩어리 (앞 모서리 일꾼 자리는 비운다)
  const spots: [number, number, number][] = [
    [0, 0, 1.6], [0.1, -0.06, 1.3], [-0.09, -0.08, 1.2], [-0.05, 0.1, 1.2], [0.12, 0.1, 1.1],
    [0.22, -0.02, 1], [-0.2, -0.16, 0.9], [0.05, -0.22, 1], [0.2, 0.22, 0.9], [-0.24, 0.0, 0.85], [0.26, -0.2, 0.8], [0.02, 0.26, 0.85],
  ]
  for (const [x, z, k] of spots) {
    if (Math.hypot(x - FRONT.x, z - FRONT.z) < 0.18) continue
    const y = BASE_H + (flat ? -0.012 : hillH(x, z))
    let mm: THREE.Mesh
    if (o.shape === 'block') {
      mm = mesh(new THREE.BoxGeometry(0.11 * k, 0.08 * k, 0.08 * k), m, x, y + 0.01 * k, z)
      mm.rotation.set(x * 1.5, k * 2, -z * 1.5)
    } else {
      const size = (o.shape === 'gem' ? 0.045 : 0.042) * k
      mm = mesh(o.shape === 'gem' ? new THREE.OctahedronGeometry(size, 0) : new THREE.DodecahedronGeometry(size, 0), m, x, y + size * 0.15, z)
      mm.rotation.set(k * 3, k * 5, x * 4)
      if (o.shape === 'gem') mm.scale.y = 1.6
    }
    g.add(mm)
  }
  return true
}

/** 광물 자원 밑의 바위 둔덕 */
function rockMound(g: THREE.Group, y: number, color = '#8e8b85', s = 1) {
  const m = mesh(new THREE.DodecahedronGeometry(0.17 * s, 0), mat(color), 0, y + 0.06 * s, -0.02)
  m.scale.set(1.25, 0.75, 1)
  m.rotation.y = 0.4
  g.add(m)
  g.add(mesh(new THREE.DodecahedronGeometry(0.09 * s, 0), mat(color), 0.15 * s, y + 0.03 * s, 0.06))
}

/** 바위에 박힌 원석과 앞쪽 원석 무더기 */
function embedded(g: THREE.Group, y: number, color: string, opts: { metal?: number; emissive?: string; shape?: 'gem' | 'chunk'; size?: number } = {}) {
  const m = mat(color, { rough: opts.shape === 'gem' ? 0.15 : 0.45, metal: opts.metal ?? 0.5, emissive: opts.emissive })
  const s = opts.size ?? 1
  const geo = (k: number) => (opts.shape === 'gem' ? new THREE.OctahedronGeometry(0.045 * k * s, 0) : new THREE.DodecahedronGeometry(0.04 * k * s, 0))
  const inRock: [number, number, number, number][] = [[-0.08, 0.13, 0.04, 1.2], [0.05, 0.16, -0.02, 1.4], [0.1, 0.09, 0.08, 1], [-0.12, 0.07, -0.08, 1]]
  for (const [x, yy, z, k] of inRock) {
    const o = mesh(geo(k), m, x, y + yy, z)
    o.rotation.set(k, k * 2, k * 0.5)
    if (opts.shape === 'gem') o.scale.y = 1.5
    g.add(o)
  }
  // 앞쪽 무더기
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2
    const o = mesh(geo(0.8), m, 0.12 + Math.cos(a) * 0.05, y + 0.025 + (i % 2) * 0.02, 0.2 + Math.sin(a) * 0.04)
    o.rotation.set(i, i * 1.3, 0)
    g.add(o)
  }
  g.add(mesh(geo(1), m, 0.12, y + 0.06, 0.2))
}

function blocks(g: THREE.Group, y: number, color: string) {
  const m = mat(color, { rough: 0.6 })
  const b = (x: number, yy: number, z: number, ry: number) => {
    const o = mesh(new THREE.BoxGeometry(0.15, 0.09, 0.1), m, x, y + yy, z)
    o.rotation.y = ry
    g.add(o)
  }
  b(-0.09, 0.045, 0.02, 0.1)
  b(0.08, 0.045, -0.03, -0.15)
  b(0.02, 0.045, 0.14, 0.3)
  b(-0.01, 0.135, 0.0, 0)
  b(0.06, 0.045, -0.17, 0.6)
  rockMound(g, y - 0.04, color === '#f3f1ec' ? '#dcd8cf' : '#8c8a84', 0.7)
}

/** 고래 숨구멍 물줄기: 수면의 어두운 등 그림자와 물결 고리, 그 위로 솟아 퍼지는 흰 물보라 */
function whaleSpout(g: THREE.Group, y: number) {
  const water = y + 0.02
  const back = mesh(new THREE.SphereGeometry(0.1, 16, 8), mat('#1d2a33', { rough: 0.4, opacity: 0.55 }), 0, water - 0.012, 0.04)
  back.scale.set(1.6, 0.12, 0.7)
  back.castShadow = false
  g.add(back)
  for (const [r, o] of [[0.07, 0.55], [0.12, 0.35], [0.17, 0.2]] as const) {
    const ring = mesh(new THREE.TorusGeometry(r, 0.006, 6, 32), mat('#e8f4fa', { rough: 0.3, opacity: o }), 0, water + 0.004, 0)
    ring.rotation.x = Math.PI / 2
    ring.castShadow = false
    g.add(ring)
  }
  // 물보라: 아래는 가는 물줄기, 위로 갈수록 V자로 벌어지며 안개처럼 흩어진다 (작고 반투명한 물방울 여럿)
  const dense = mat('#f4fbff', { rough: 0.2, opacity: 0.7, emissive: '#2a3640' })
  const mist = mat('#f4fbff', { rough: 0.2, opacity: 0.38, emissive: '#2a3640' })
  const rr = rng(77)
  for (let i = 0; i < 46; i++) {
    const t = Math.sqrt(rr())
    const side = rr() < 0.5 ? -1 : 1 // V자 두 갈래
    const spread = t * t * 0.09
    const x = side * spread + (rr() - 0.5) * t * 0.04
    const z = (rr() - 0.5) * t * 0.05
    const o = mesh(new THREE.SphereGeometry(0.006 + t * 0.016 * (0.6 + rr() * 0.6), 8, 6), t > 0.7 ? mist : dense, x, water + 0.015 + t * 0.3, z)
    o.castShadow = false
    g.add(o)
  }
}

/** 자원 하나를 가운데(언덕이면 꼭대기)에 크게 놓는다 */
function resourceModel(g: THREE.Group, res: string, y: number, sea: boolean, small: boolean, onHill: boolean) {
  if (onHill && hillOre(g, res)) return
  // 광물은 바위 둔덕 없이 평평한 땅에 바로 박는다 (사용자 요청. 산 위에서만 바위 둔덕에 박는다)
  if (!sea && y === BASE_H && hillOre(g, res, true)) return
  const k = small ? 0.82 : 1
  const p = RESOURCE_PART[res]
  if (res === 'whale') {
    // 고래: 개발 전엔 몸은 물속에 숨고 숨구멍 물줄기만 솟는다. 항해술을 연구하면 grownModel()이 몸을 드러낸다
    whaleSpout(g, y)
    return
  }
  if (p) {
    // 작물은 관련 기술을 연구하기 전엔 덜 익은 모습 (연한 풀빛, 조금 작게). 연구하면 grownModel()이 익은 모습으로 바꾼다
    const young = UNRIPE[res]
    const o = part(p[0], p[1] * k * (young?.scale ?? 1), young?.tint)
    o.position.set(0, sea && (res === 'whale' || res === 'fish') ? y - 0.04 : y, 0)
    if (res === 'whale') o.rotation.y = 0.9
    g.add(o)
    return
  }
  const sub = new THREE.Group()
  sub.scale.setScalar(k * 1.15)
  sub.position.y = y + (onHill && res === 'aluminum' ? 0.005 : 0) // 언덕 꼭대기의 노천 광산 (바닥이 언덕에 묻히지 않게)
  switch (res) {
    case 'iron':
      rockMound(sub, 0)
      embedded(sub, 0, '#8a4a33', { metal: 0.7 })
      break
    case 'gems':
      rockMound(sub, 0, '#7d7a75')
      embedded(sub, 0, '#e9fbff', { shape: 'gem', metal: 0.2, emissive: '#3c6f80', size: 1.1 })
      break
    case 'gold':
      rockMound(sub, 0, '#8a8478')
      embedded(sub, 0, '#f2c230', { metal: 0.9, emissive: '#5a4300' })
      break
    case 'copper':
      rockMound(sub, 0, '#8a8478')
      embedded(sub, 0, '#c96f3b', { metal: 0.75 })
      break
    case 'uranium':
      rockMound(sub, 0, '#5f625c')
      embedded(sub, 0, '#86ff5c', { shape: 'gem', metal: 0.1, emissive: '#2f9a14' })
      break
    case 'coal': {
      const m = mat('#222222', { rough: 0.5, metal: 0.2 })
      for (let i = 0; i < 16; i++) {
        const a = i * 2.4
        const d = (i / 16) * 0.2
        const o = mesh(new THREE.DodecahedronGeometry(0.05 + (i % 3) * 0.012, 0), m, Math.cos(a) * d, 0.035 + (0.2 - d) * 0.6, Math.sin(a) * d)
        o.rotation.set(i, i * 2, 0)
        sub.add(o)
      }
      break
    }
    case 'marble':
      blocks(sub, 0, '#f3f1ec')
      break
    case 'stone':
      blocks(sub, 0, '#a09c94')
      break
    case 'oil': {
      // 개발 전: 땅에 배어 나온 기름(바다는 기름띠) 그림을 바닥에 얹는다 (VARCO, 배경은 투명). 시추 타워는 생물학을 연구하면 oilRig()로
      const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.84), new THREE.MeshStandardMaterial({ map: texture(sea ? 'oil_sea' : 'oil'), transparent: true, depthWrite: false, roughness: 0.15, metalness: sea ? 0.2 : 0.1 }))
      decal.rotation.x = -Math.PI / 2
      decal.position.y = 0.004
      decal.receiveShadow = true
      sub.add(decal)
      break
    }
    default:
      return
  }
  g.add(sub)
}

/** 길쭉한 시추 타워를 조금 넓적하게 (가로·세로는 키우고 높이는 줄인다, 사용자 요청) */
function squat(o: THREE.Group): THREE.Group {
  o.scale.set(o.scale.x * 1.45, o.scale.y * 0.8, o.scale.z * 1.45)
  return o
}

/**
 * 석유 유정: 생물학을 연구해 석유가 산출을 내기 시작하면 타일 가운데에 시추 시설(VARCO 모형)을 올린다.
 * 개발한 자원 하나에는 기호 하나만 쓴다 (사용자 요청): 바다 석유도 같은 시추 타워를 말뚝 위 갑판에 올린다.
 */
function oilRig(card: TileCard): THREE.Group {
  const sub = new THREE.Group()
  sub.name = 'oilRig'
  const sea = card.terrains.includes('해안')
  const y = centerY(card)
  const size = y > BASE_H ? 0.6 : 0.7 // 시추 타워 높이
  if (sea) {
    // 바다: 말뚝 위 회색 갑판에 같은 타워
    const deck = mat('#6b6b6b', { rough: 0.6, metal: 0.4 })
    for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) sub.add(mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.12, 8), deck, dx * 0.13, y + 0.03, dz * 0.13))
    sub.add(mesh(new THREE.BoxGeometry(0.34, 0.03, 0.34), deck, 0, y + 0.1, 0))
    sub.add(at(squat(part('oilrig', size * 0.9)), 0, y + 0.115, 0))
  } else sub.add(at(squat(part('oilrig', size)), 0, y - 0.005, 0))
  return sub
}

/** 개발(관련 기술 연구)하면 광산 건물이 서는 광물 */
const MINE_RESOURCES = ['gold', 'gems', 'salt', 'copper', 'coal', 'uranium', 'aluminum']
/** 이 자원 타일을 개발하는 기술 (규칙서 4장: 사치자원은 그 기술, 보너스·전략자원은 산출이 늘어나는 기술) */
export function developTech(res: string | undefined): string | undefined {
  if (!res) return undefined
  const r = RESOURCES[res]
  return r?.luxuryTech ?? r?.boosts?.[0]?.tech
}

/** 덜 익은 작물 (개발 전): 색을 곱하는 빛깔과 크기 */
const UNRIPE: Record<string, { tint: string; scale: number }> = {
  wheat: { tint: '#9ccf5a', scale: 0.9 }, // 푸른 밀 → 연구하면 누렇게 익는다
  incense: { tint: '#cfe8a8', scale: 0.82 }, // 어린 유향 덤불
}
/** 개발하면 한 마리에서 두 마리가 되는 생물 */
const CREATURES = ['cattle', 'sheep', 'deer', 'ivory', 'furs', 'fish']
/** 개발하면 가운데 어선 한 척이 떠서 잡힌 것을 갑판에 싣는 바다 자원 (사용자 요청) */
const CATCHES = ['crab', 'pearls']
/** 개발하면 나무마다 열매가 주렁주렁 달리는 과수 (나무 여러 그루) */
const ORCHARDS = ['banana', 'cocoa']

/** 열매 한 송이: 바나나는 노란 바나나 다발, 코코아는 주황·빨강 꼬투리 */
function fruitBunch(res: string, s: number): THREE.Group {
  const b = new THREE.Group()
  if (res === 'banana') {
    const m = mat('#e8cf3a', { rough: 0.6 })
    b.add(mesh(new THREE.CylinderGeometry(0.003 * s, 0.003 * s, 0.05 * s, 5), mat('#5d6b2a'), 0, 0.01 * s, 0))
    for (let i = 0; i < 8; i++) {
      const a = i * 2.4
      const h = (i % 4) * 0.009 * s
      const f = mesh(new THREE.CapsuleGeometry(0.0055 * s, 0.02 * s, 3, 6), m, Math.cos(a) * 0.009 * s, -h, Math.sin(a) * 0.009 * s)
      f.rotation.set(Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7) // 다발 바깥으로 비스듬히
      b.add(f)
    }
  } else {
    const cols = ['#d8642a', '#e0a030', '#b8401f']
    for (let i = 0; i < 4; i++) {
      const a = i * 1.6
      const f = mesh(new THREE.SphereGeometry(0.009 * s, 8, 6), mat(cols[i % 3], { rough: 0.5 }), Math.cos(a) * 0.012 * s, -(i % 2) * 0.016 * s, Math.sin(a) * 0.012 * s)
      f.scale.y = 1.7
      b.add(f)
    }
  }
  return b
}

/** 테두리 나무마다 열매를 단다 (줄기 가운데 높이, 타일 안쪽을 보게). 개발 전엔 감춘다: 'fruit' 묶음 */
function fruitOnTrees(trees: THREE.Object3D[], res: string): THREE.Group {
  const g = new THREE.Group()
  g.name = 'fruit'
  g.visible = false
  for (const t of trees) {
    const size = (t.userData.size as number | undefined) ?? 0.3
    const { x, y, z } = t.position
    const d = Math.hypot(x, z) || 1
    const k = size / 0.3
    for (const [h, side] of [[0.48, 0.6], [0.4, -0.7]] as const) {
      const a = Math.atan2(-z, -x) + side // 타일 안쪽 방향에서 조금씩 옆으로
      const bunch = fruitBunch(res, 1.6 * k)
      bunch.position.set(x + Math.cos(a) * 0.035 * k - (x / d) * 0.005, y + size * h, z + Math.sin(a) * 0.035 * k)
      g.add(bunch)
    }
  }
  return g
}

/** 개발한 모형을 타일에 올릴 때: 원래 자원 묶음은 감추고, 테두리 나무 열매는 보인다 */
export function showDeveloped(tile: THREE.Object3D, developed: boolean) {
  const ore = tile.getObjectByName('ore')
  if (ore) ore.visible = !developed
  const fruit = tile.getObjectByName('fruit')
  if (fruit) fruit.visible = developed
}

/** 하얀 설탕을 수북이 담은 나무 양동이 (테 두 줄) */
function sugarBucket(x: number, y: number, z: number, k: number): THREE.Group {
  const b = new THREE.Group()
  b.position.set(x, y, z)
  b.scale.setScalar(k)
  const h = 0.085
  b.add(mesh(new THREE.CylinderGeometry(0.06, 0.05, h, 16), mat('#8a5a32', { rough: 0.85 }), 0, h / 2, 0))
  for (const t of [0.2, 0.78]) {
    const band = mesh(new THREE.TorusGeometry(0.05 + t * 0.01, 0.005, 6, 20), mat('#4a4a4a', { rough: 0.5, metal: 0.6 }), 0, h * t, 0)
    band.rotation.x = Math.PI / 2
    b.add(band)
  }
  const top = mesh(new THREE.SphereGeometry(0.058, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat('#fbfbf7', { rough: 0.7, emissive: '#2a2a28' }), 0, h - 0.004, 0)
  top.scale.y = 0.55
  b.add(top)
  return b
}

/** 관련 기술을 연구해 보너스를 받는 생물·작물의 개발 뒤 모습. 자원 자리(가운데)만 대신한다 */
function grownModel(card: TileCard): THREE.Group | null {
  const res = card.resource ?? ''
  const p = RESOURCE_PART[res]
  if (!p) return null
  const g = new THREE.Group()
  g.name = 'grown'
  const sea = card.terrains.includes('해안')
  const y = centerY(card)
  const k = y > BASE_H ? 0.82 : 1
  const wooded = card.terrains.includes('숲') || card.terrains.includes('정글')
  if (res === 'whale') {
    // 고래: 숨어 있던 몸을 수면 위로 드러낸다
    const o = at(part(p[0], p[1] * k), 0, y - 0.04, 0)
    o.rotation.y = 0.9
    g.add(o)
  } else if (CATCHES.includes(res)) {
    // 게·진주: 가운데 어선 한 척, 잡힌 게·진주 3~4개를 갑판에
    const boat = at(part('boat', 0.6), 0, y - 0.01, 0)
    boat.rotation.y = 0.5
    g.add(boat)
    const deck = new THREE.Group()
    deck.position.set(0, y + 0.06, 0)
    deck.rotation.y = 0.5
    for (const [x, z, r] of [[-0.06, 0, 0.4], [0.0, 0.03, -0.8], [0.06, -0.01, 1.9], [0.02, -0.04, 2.6]] as const) {
      const o = at(part(p[0], p[1] * 0.22), x, 0, z)
      o.rotation.y = r
      deck.add(o)
    }
    g.add(deck)
  } else if (CREATURES.includes(res)) {
    // 두 마리: 조금 작게, 나란히 엇갈려
    const yy = sea && (res === 'whale' || res === 'fish') ? y - 0.04 : y
    for (const [x, z, r] of [[-0.11, 0.05, 0.5], [0.12, -0.06, -0.6]] as const) {
      const o = at(part(p[0], p[1] * k * 0.82), x, yy, z)
      o.rotation.y = (res === 'whale' ? 0.9 : 0) + r
      g.add(o)
    }
  } else if (ORCHARDS.includes(res)) {
    // 열매가 달린 나무를 여러 그루 (나무마다 주렁주렁)
    // 나무 크기는 개발 전 한 그루와 같다 (키우지 않는다, 사용자 요청). 그루 수만 늘린다
    const spots: [number, number][] = wooded ? [[-0.1, -0.08], [0.11, -0.06], [0, 0.12]] : [[-0.14, -0.1], [0.14, -0.1], [-0.12, 0.13], [0.13, 0.12]]
    spots.forEach(([x, z], i) => {
      const o = at(part(p[0], p[1] * k), x, y, z)
      o.rotation.y = i * 1.9
      g.add(o)
    })
  } else {
    // 작물: 익은 모습 (본래 빛깔과 크기)
    g.add(at(part(p[0], p[1] * k), 0, y, 0))
    // 설탕: 사탕수수 옆에 하얀 설탕을 담은 나무 양동이 (사용자 요청)
    if (res === 'sugar') g.add(sugarBucket(0.2, y, 0.17, k))
  }
  return g
}

/**
 * 관련 기술을 연구해 개발한 자원 타일에 올리는 모형 (없으면 null). 이걸 올리면 원래 자원 묶음(`ore`)은 감춘다.
 * 석유는 시추 타워, 광물은 광산·공장·연구소·드럼통, 생물은 두 마리, 작물은 익은 모습, 과수는 열매 달린 나무 여러 그루.
 */
export function developedModel(card: TileCard): THREE.Group | null {
  const res = card.resource
  if (!res) return null
  if (res === 'oil') return oilRig(card)
  if (MINE_RESOURCES.includes(res)) return mineModel(card)
  return grownModel(card)
}

/** 광물 빛깔 (광산 앞 원석 무더기) */
const ORE_COLOR: Record<string, { color: string; metal?: number; emissive?: string; gem?: boolean }> = {
  gold: { color: '#f2c230', metal: 0.9, emissive: '#5a4300' },
  gems: { color: '#e9fbff', metal: 0.2, emissive: '#3c6f80', gem: true },
  salt: { color: '#f4f1ea' },
  copper: { color: '#d0703a', metal: 0.45, emissive: '#3a1606' },
  coal: { color: '#3a3a3f', metal: 0.55, emissive: '#060608' },
  uranium: { color: '#86ff5c', metal: 0.1, emissive: '#2f9a14', gem: true },
  aluminum: { color: '#dde2e8', metal: 0.6, emissive: '#22262c' },
}

/** 노란 바탕에 검은 방사능 기호 두 개 (드럼통 옆면을 한 바퀴 감는다) */
let drumSide: THREE.Texture | null = null
function drumTexture(): THREE.Texture {
  if (drumSide) return drumSide
  const cv = document.createElement('canvas')
  cv.width = 512
  cv.height = 256
  const c = cv.getContext('2d')!
  c.fillStyle = '#f2c81e'
  c.fillRect(0, 0, 512, 256)
  // 테두리 띠 (통의 둥근 테)
  c.fillStyle = '#b8901a'
  for (const y of [0, 74, 174, 244]) c.fillRect(0, y, 512, 12)
  c.fillStyle = '#151515'
  for (const cx of [128, 384]) {
    const cy = 128
    const R = 46
    for (let k = 0; k < 3; k++) {
      const a = -Math.PI / 2 + (k * 2 * Math.PI) / 3
      c.beginPath()
      c.arc(cx, cy, R, a - Math.PI / 6, a + Math.PI / 6)
      c.arc(cx, cy, R * 0.3, a + Math.PI / 6, a - Math.PI / 6, true)
      c.closePath()
      c.fill()
    }
    c.beginPath()
    c.arc(cx, cy, R * 0.2, 0, Math.PI * 2)
    c.fill()
  }
  drumSide = new THREE.CanvasTexture(cv)
  drumSide.colorSpace = THREE.SRGBColorSpace
  drumSide.anisotropy = 4
  return drumSide
}

/** 원자론으로 개발한 우라늄: 방사능 기호가 그려진 노란 드럼통 무더기 */
function uraniumDrums(g: THREE.Group, y: number) {
  const side = new THREE.MeshStandardMaterial({ map: drumTexture(), roughness: 0.55, metalness: 0.3 })
  const cap = mat('#d9ad17', { rough: 0.5, metal: 0.35 })
  const drum = (x: number, z: number, ry: number, lying = false) => {
    const o = mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.18, 28), side, x, 0, z)
    o.material = [side, cap, cap]
    o.rotation.y = ry
    if (lying) {
      o.rotation.set(0, ry, Math.PI / 2)
      o.position.y = y + 0.065
    } else o.position.y = y + 0.09
    g.add(o)
  }
  drum(-0.07, -0.02, 0.4)
  drum(0.07, -0.04, 2.1)
  drum(0.0, -0.15, 1.2)
  drum(0.0, 0.1, 0.2, true)
}

/** 광산 본부(VARCO 모형)와 앞쪽 원석 무더기: 관련 기술을 연구해 개발한 광물 타일에 올린다 */
function mineModel(card: TileCard): THREE.Group {
  const g = new THREE.Group()
  g.name = 'mine'
  const y = centerY(card)
  const onTop = y > BASE_H
  // 석탄(산업화)은 공장, 알루미늄(전기)은 연구소, 우라늄(원자론)은 드럼통, 나머지는 광산 본부
  const building: PartName | null = card.resource === 'coal' ? 'factory' : card.resource === 'aluminum' ? 'lab' : card.resource === 'uranium' ? null : 'mine'
  // 개발 모형은 자원이 있던 가운데 자리만 대신한다 (사용자 요청): 숲·정글이면 테두리 나무를 덮지 않게 가운데 빈자리에 맞춰 작게
  const wooded = card.terrains.includes('숲') || card.terrains.includes('정글')
  const size = wooded ? 0.44 : onTop ? 0.6 : 0.72
  if (building) g.add(at(part(building, size), wooded ? 0 : 0.03, y - 0.005, wooded ? 0 : -0.05))
  else uraniumDrums(g, y)
  const o = ORE_COLOR[card.resource ?? ''] ?? { color: '#888888' }
  const m = mat(o.color, { rough: o.gem ? 0.15 : 0.5, metal: o.metal ?? 0, emissive: o.emissive })
  // 오른쪽 앞에 캐낸 원석 무더기 (어떤 광물인지 알아보게)
  const px = wooded ? 0.15 : 0.24
  const pz = wooded ? 0.15 : 0.24
  const py = BASE_H + (card.terrains.includes('산') ? hillH(px, pz, FOOT_H) : onTop ? hillH(px, pz) : 0) // 언덕·산은 기슭 경사면 위
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4
    const d = i === 0 ? 0 : 0.035 + (i % 3) * 0.02
    const size = 0.035 - (i % 3) * 0.006
    const geo = o.gem ? new THREE.OctahedronGeometry(size, 0) : new THREE.DodecahedronGeometry(size, 0)
    const c = mesh(geo, m, px + Math.cos(a) * d, py + size * 0.6 + (i === 0 ? 0.02 : 0), pz + Math.sin(a) * d)
    c.rotation.set(i, i * 1.7, 0)
    g.add(c)
  }
  return g
}

/** 타일 가운데 자원이 놓이는 높이 (언덕·산이면 꼭대기) */
function centerY(card: TileCard): number {
  if (card.terrains.includes('산')) return BASE_H + 0.36
  if (card.terrains.includes('언덕')) return BASE_H + HILL_H
  return BASE_H
}

/** 지형 타일 하나 */
export function terrainModel(card: TileCard): THREE.Group {
  const g = new THREE.Group()
  const terrains = card.terrains.length ? card.terrains : (['평지'] as Terrain[])
  const has = (t: Terrain) => terrains.includes(t)
  const sea = has('해안')
  // 자연경관: 타일 윗면 전체가 경관 디오라마 모형 (VARCO, 자기 땅까지 그려져 있다)
  if (card.wonder && WONDER_PART[card.wonder]) {
    g.add(base(WONDER_PART[card.wonder][3]))
    wonderModel(g, card)
    return g
  }
  const hill = has('언덕') && !has('산')
  g.add(base(sea ? 'sea' : GROUND[has('숲') && !hill ? '숲' : terrains[0]]))
  const r = rng(card.id + 1)
  const share = terrains.length > 1 ? 0.55 : 1
  const centerUsed = !!card.resource || hill || has('산')
  const free: Free = (x, z) => Math.hypot(x - FRONT.x, z - FRONT.z) > 0.2 && (!centerUsed || Math.hypot(x, z) > 0.28)
  // 언덕은 윗면 전체를 덮으므로 다른 지형의 바닥 장식은 생략하고 언덕 색으로 지형을 나타낸다
  if (!hill) for (const t of terrains) decorate(g, t, r, share, free)
  else g.add(hillModel(has('사막') ? 'desert' : has('툰드라') ? 'tundra' : has('정글') ? 'jungle' : has('설원') ? 'snow' : 'hill', card.id + 3))
  if (has('숲') || has('정글')) {
    const { kinds, tint } = treeKinds(terrains)
    const before = g.children.length
    treeRing(g, r, kinds, tint)
    if (!centerUsed) treeFill(g, r, kinds, tint)
    if (hill) for (const t of g.children.slice(before)) t.position.y = BASE_H + hillH(t.position.x, t.position.z) - 0.01
    // 바나나·코코아: 개발하면 테두리 나무마다 열매가 달린다 (개발 전엔 감춰 둔다)
    if (card.resource && ORCHARDS.includes(card.resource)) g.add(fruitOnTrees(g.children.slice(before), card.resource))
  }
  const topY = centerY(card)
  if (has('산')) {
    // 언덕처럼 타일 끝 모서리부터 바위 기슭이 오르고, 그 위에 산 모형이 솟는다 (모형 밑동은 기슭에 묻힌다)
    g.add(hillModel('mountain', card.id + 3, FOOT_H))
    g.add(at(part('mountain', 0.84), 0, BASE_H + 0.03, -0.03))
  }
  if (card.resource) {
    // 자원 모형은 'ore' 묶음에 넣는다: 광산이 서면 WorldScene이 이 묶음을 감춘다
    const ore = new THREE.Group()
    ore.name = 'ore'
    resourceModel(ore, card.resource, topY, sea, topY > BASE_H, hill)
    g.add(ore)
  }
  marker(g, card)
  return g
}

/** 자연경관 디오라마 모형 (VARCO): 부품 이름, 가로·세로 비율(가장 긴 변 = 1, 모형마다 잰 값), 가장자리에 비칠 바닥판 그림. 타일 윗면을 꽉 채우게 늘린다 */
const WONDER_PART: Record<string, [PartName, number, number, Ground]> = {
  kilimanjaro: ['kilimanjaro', 1, 0.983, 'desert'],
  eldorado: ['eldorado', 1, 0.963, 'jungle'],
  old_faithful: ['old_faithful', 1, 0.995, 'desert'],
  king_solomons_mines: ['solomon', 0.929, 1, 'desert'],
  lake_victoria: ['victoria', 0.972, 1, 'sea'],
  great_barrier_reef: ['reef', 0.998, 1, 'sea'],
}

/** 디오라마를 타일보다 이만큼 크게 늘린다 (튀어나온 나무·산호 때문에 판이 조금 작다). 타일 밖으로 넘친 부분은 잘라 낸다 */
const WONDER_OVER = 1.08

/** 자연경관 타일: 디오라마를 바닥판 위에 얹는다 (자기 흙 옆면은 바닥판 속에 묻는다. 올드 페이스풀은 간헐천 물기둥, 대보초는 바닷물도) */
function wonderModel(g: THREE.Group, card: TileCard) {
  const w = WONDER_PART[card.wonder ?? '']
  if (!w) return
  const sx = (TILE * WONDER_OVER) / w[1]
  const sz = (TILE * WONDER_OVER) / w[2]
  clipPart(w[0], TILE / 2 / sx, TILE / 2 / sz) // 타일 경계에서 반듯하게 자른다
  const o = at(part(w[0], TILE), 0, BASE_H - 0.035, 0)
  o.scale.set(sx, TILE, sz)
  o.name = 'wonder'
  g.add(o)
  if (card.wonder === 'old_faithful') geyser(g, GEYSER_AT.x, BASE_H + GEYSER_AT.y, GEYSER_AT.z)
  if (card.wonder === 'great_barrier_reef') {
    // 산호 아래 모래판은 다른 해안 타일과 같은 바닷물 밑에 잠긴다
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(TILE, TILE),
      new THREE.MeshStandardMaterial({ map: texture('sea'), transparent: true, opacity: 0.82, roughness: 0.35, depthWrite: false }),
    )
    water.rotation.x = -Math.PI / 2
    water.position.y = BASE_H + 0.035
    water.receiveShadow = true
    g.add(water)
  }
}

/** 올드 페이스풀 모형에서 분출구 자리 (모형을 보고 맞춘다) */
const GEYSER_AT = { x: 0, y: 0.12, z: 0 }

/** 간헐천 물기둥: 분출구에서 곧게 솟는 흰 물줄기와 꼭대기에서 퍼지는 김 (WorldScene이 주기적으로 뿜게 움직인다) */
function geyser(g: THREE.Group, x: number, y: number, z: number) {
  const dense = mat('#ffffff', { rough: 0.3, opacity: 0.85, emissive: '#3a4650' })
  const mist = mat('#f2f7fb', { rough: 0.3, opacity: 0.4, emissive: '#3a4650' })
  const rr = rng(91)
  const col = new THREE.Group()
  col.name = 'geyser'
  col.position.set(x, y, z)
  const H = 0.62
  for (let i = 0; i < 90; i++) {
    const t = Math.pow(rr(), 0.8)
    const spread = 0.008 + t * t * t * 0.11
    const a = rr() * Math.PI * 2
    const d = spread * (0.4 + rr() * 0.6)
    const r = 0.012 + t * 0.03 * (0.6 + rr() * 0.6)
    const o = mesh(new THREE.SphereGeometry(r, 8, 6), t > 0.7 ? mist : dense, Math.cos(a) * d, t * H, Math.sin(a) * d)
    o.castShadow = false
    col.add(o)
  }
  g.add(col)
}

/** 성 모형(VARCO)에서 가장 높은 탑 꼭대기의 높이 (모형 크기 1 기준) */
const CASTLE_TOP = 0.62

/**
 * 도시 타일: 지형 바닥 위에 성(VARCO 모형)과 주인 색 깃발. 수도는 크게, 두 번째 도시는 작게.
 * 성은 'castle' 묶음에 들어 있어, 도시를 막 세웠을 때 WorldScene이 땅에서 솟아오르게 한다.
 */
export function cityModel(card: TileCard, color: string, capital = true): THREE.Group {
  const g = new THREE.Group()
  const terrains = card.terrains.length ? card.terrains : (['평지'] as Terrain[])
  // 성이 타일을 덮으므로 자원·개발 모형·경관 디오라마는 그리지 않고 기본 바닥 그림만 깐다 (자연경관은 정한 바닥, 사용자 결정)
  const hill = terrains.includes('언덕') && !terrains.includes('산')
  const ground = (card.wonder ? CITY_WONDER_GROUND[card.wonder] : undefined) ?? (terrains.includes('해안') ? 'sea' : GROUND[terrains.includes('숲') && !hill ? '숲' : terrains[0]])
  g.add(base(ground ?? 'plains'))
  const size = capital ? 0.92 : 0.74
  const castle = new THREE.Group()
  castle.name = 'castle'
  castle.position.y = BASE_H - 0.004
  const c = part('castle', size)
  c.rotation.y = CASTLE_TURN
  castle.add(c)
  // 가운데 탑 위 깃발
  const top = size * CASTLE_TOP
  castle.add(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.2, 5), mat('#3a3a3a'), 0, top + 0.1, 0))
  const flag = new THREE.Group()
  flag.name = 'flag'
  flag.position.set(0, top + 0.16, 0)
  flag.add(mesh(new THREE.BoxGeometry(0.15, 0.085, 0.008), mat(color, { rough: 0.6 }), 0.078, 0, 0))
  castle.add(flag)
  g.add(castle)
  marker(g, card)
  return g
}
/** 자연경관 위에 세운 도시의 바닥 그림 (사용자 결정) */
const CITY_WONDER_GROUND: Record<string, Ground> = {
  great_barrier_reef: 'sea',
  lake_victoria: 'lake',
  old_faithful: 'desert',
  kilimanjaro: 'mountain',
  king_solomons_mines: 'plains',
  eldorado: 'jungle',
}

/** 성문이 보는 사람 쪽(+z)을 보도록 돌리는 각도 */
const CASTLE_TURN = 0

/** 문명 색 (자리 순서) */
export const PLAYER_COLORS = ['#d23b3b', '#2f6fd6', '#e0a526', '#2fa05a', '#8b4fc9']

/**
 * 앞 모서리의 일꾼 무리와 깃발. 장군은 작아서 안 보이므로 깃발(점령 깃발)로만 그린다.
 * 일꾼과 장군은 한 타일에 함께 못 오르지만 몽골은 예외라, 둘 다 있으면 깃발이 일꾼 무리를 에워싼다.
 * 바다 타일의 일꾼은 배를 타고 나간다.
 */
/** 일꾼 발밑 원판 색: 땅 일꾼이든 바다 배 일꾼이든 모두 같은 녹색 (사용자 요청. 누구 땅인지는 섬과 깃발로 안다) */
export const WORKER_COLOR = '#43a047'

export function unitsModel(card: TileCard, workerColor?: string, flagColor?: string): THREE.Group {
  const g = new THREE.Group()
  g.name = 'units'
  const sea = card.terrains.includes('해안')
  const t = card.terrains
  const lift = t.includes('산') ? hillH(FRONT.x, FRONT.z, FOOT_H) + 0.02 : t.includes('언덕') ? hillH(FRONT.x, FRONT.z) : 0
  const y = BASE_H + lift
  g.position.set(FRONT.x, 0, FRONT.z)
  if (workerColor) {
    const disc = mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.02, 20), mat(workerColor, { rough: 0.6 }), 0, y + 0.01, 0)
    disc.castShadow = false
    g.add(disc)
    const crew = sea ? part('boat', 0.4) : part('workers', 0.34)
    crew.position.y = y + 0.02
    crew.rotation.y = sea ? -0.6 : 0
    g.add(crew)
  }
  if (flagColor) {
    const both = !!workerColor
    const fx = both ? -0.13 : 0
    const fz = both ? -0.12 : 0
    if (both) {
      const ring = mesh(new THREE.TorusGeometry(0.2, 0.018, 6, 28), mat(flagColor, { rough: 0.6 }), 0, y + 0.03, 0)
      ring.rotation.x = Math.PI / 2
      g.add(ring)
    }
    g.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.56, 5), mat('#3a3a3a'), fx, y + 0.28, fz))
    g.add(mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.03, 8), mat('#5a4a3a'), fx, y + 0.015, fz))
    const cloth = new THREE.Group()
    cloth.name = 'cloth'
    cloth.position.set(fx, y + 0.47, fz)
    cloth.add(mesh(new THREE.BoxGeometry(0.22, 0.14, 0.012), mat(flagColor, { rough: 0.6 }), 0.11, 0, 0))
    g.add(cloth)
  }
  return g
}

/** 타일 테두리 (고를 수 있음·고름·목표 표시). 윗면 바로 위에 네 변을 두른다 */
export function frameModel(color: string, width = 0.05): THREE.Group {
  const g = new THREE.Group()
  const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 })
  const L = TILE + 0.02
  const y = BASE_H + 0.012
  for (const [x, z, sx, sz] of [
    [0, -L / 2, L, width],
    [0, L / 2, L, width],
    [-L / 2, 0, width, L],
    [L / 2, 0, width, L],
  ] as const) {
    const o = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.02, sz), m)
    o.position.set(x, y, z)
    g.add(o)
  }
  g.name = 'frame'
  return g
}

/** 누를 수 없는 타일을 어둡게 덮는 판 */
export function dimModel(): THREE.Mesh {
  const o = new THREE.Mesh(new THREE.BoxGeometry(TILE + 0.01, BASE_H + 0.02, TILE + 0.01), new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.38, depthWrite: false }))
  o.position.y = (BASE_H + 0.02) / 2
  o.name = 'dim'
  return o
}
