import * as THREE from 'three'
import type { TileCard, Terrain } from '../../engine'
import { part, type PartName } from './parts'

/**
 * 지형 타일·도시·일꾼의 3D 모형. 타일은 부품을 조립해 만든다:
 * 바닥판(지형 색) + 숲·정글이면 테두리 나무 + 가운데 자원/언덕/산(자원은 언덕 위) + 앞 모서리 일꾼 무리·깃발.
 * 나무·동물·작물·언덕·산·일꾼은 VARCO 3D 모형(parts.ts), 광물 자원과 바닥 장식은 기본 도형으로 그린다.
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

/** 지형별 윗면 색 */
const TOP: Record<Terrain, string> = {
  평지: '#9cc35a',
  정글: '#3f8f3a',
  호수: '#8cbf5c',
  오아시스: '#e7cf8a',
  숲: '#6fa84f',
  언덕: '#8db65a',
  사막: '#e6cd88',
  툰드라: '#a7b49a',
  습지: '#6e8f58',
  해안: '#e3d6a2',
  설원: '#eef3f6',
  산: '#8d8f8c',
}

const DIRT = '#7a5a3a'
const WATER = '#3f93d6'

/** 타일 받침: 흙 옆면 + 지형 색 윗면 (바다는 물빛 윗면) */
function base(top: string, sideColor = DIRT, water = false): THREE.Mesh {
  const geo = new THREE.BoxGeometry(TILE, BASE_H, TILE)
  const side = mat(sideColor)
  const m = [side, side, water ? mat(top, { rough: 0.15, metal: 0.1 }) : mat(top), side, side, side]
  const o = new THREE.Mesh(geo, m)
  o.position.y = BASE_H / 2
  o.castShadow = true
  o.receiveShadow = true
  return o
}

/** 앞 모서리(보는 사람 쪽 왼쪽 앞): 일꾼 무리·깃발 자리 */
export const FRONT = { x: -0.27, z: 0.27 }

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

function bush(g: THREE.Group, x: number, z: number, s: number, color: string) {
  g.add(mesh(new THREE.IcosahedronGeometry(0.1 * s, 0), mat(color), x, BASE_H + 0.12 * s, z))
}

function bump(g: THREE.Group, x: number, z: number, r: number, h: number, color: string) {
  const o = mesh(new THREE.SphereGeometry(r, 7, 5, 0, Math.PI * 2, 0, Math.PI / 2), mat(color), x, BASE_H - 0.005, z)
  o.scale.y = h / r
  g.add(o)
}

function rock(g: THREE.Group, x: number, z: number, s: number, color = '#9a9a96') {
  const o = mesh(new THREE.DodecahedronGeometry(0.05 * s, 0), mat(color), x, BASE_H + 0.03 * s, z)
  o.rotation.set(s, s * 2, s * 3)
  g.add(o)
}

function pond(g: THREE.Group, r: number, x = 0, z = 0) {
  const o = mesh(new THREE.CylinderGeometry(r, r, 0.02, 14), mat(WATER, { rough: 0.15, metal: 0.1 }), x, BASE_H + 0.005, z)
  o.castShadow = false
  g.add(o)
}

/** 지형 하나의 장식을 타일 위에 얹는다 (여러 지형이 적힌 카드는 장식을 섞는다) */
function decorate(g: THREE.Group, t: Terrain, r: () => number, share: number, free: Free) {
  const n = (k: number) => Math.max(1, Math.round(k * share))
  const spot = (rr: () => number, margin = 0.18) => spotFree(rr, margin, free)
  switch (t) {
    case '평지':
      for (let i = 0; i < n(7); i++) {
        const p = spot(r)
        g.add(mesh(new THREE.ConeGeometry(0.025, 0.12, 4), mat('#e2c35a'), p.x, BASE_H + 0.06, p.z))
      }
      for (let i = 0; i < n(2); i++) bush(g, spot(r).x, spot(r).z, 0.6, '#7fae45')
      break
    case '숲':
    case '정글':
    case '언덕':
    case '산':
      break // 테두리 나무·가운데 언덕/산은 terrainModel이 부품으로 놓는다
    case '사막':
      bump(g, -0.15, 0.1, 0.28, 0.1, '#dcc07a')
      bump(g, 0.2, -0.18, 0.2, 0.08, '#dcc07a')
      for (let i = 0; i < n(2); i++) {
        const p = spot(r)
        g.add(mesh(new THREE.CapsuleGeometry(0.025, 0.1, 2, 5), mat('#4f8a3c'), p.x, BASE_H + 0.08, p.z))
      }
      break
    case '툰드라':
      for (let i = 0; i < n(5); i++) rock(g, spot(r).x, spot(r).z, 0.8 + r(), '#8e938a')
      for (let i = 0; i < n(3); i++) bush(g, spot(r).x, spot(r).z, 0.5, '#7d8f6a')
      break
    case '설원':
      bump(g, -0.1, 0.1, 0.25, 0.08, '#ffffff')
      bump(g, 0.22, -0.2, 0.18, 0.06, '#ffffff')
      for (let i = 0; i < n(2); i++) {
        const p = spot(r)
        const t = part('snow_spruce', 0.26 + r() * 0.06)
        t.position.set(p.x, BASE_H, p.z)
        g.add(t)
      }
      break
    case '습지':
      for (let i = 0; i < n(3); i++) pond(g, 0.08 + r() * 0.06, spot(r).x, spot(r).z)
      for (let i = 0; i < n(8); i++) {
        const p = spot(r)
        g.add(mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.14, 3), mat('#5b7a3a'), p.x, BASE_H + 0.07, p.z))
      }
      break
    case '호수':
      pond(g, 0.34)
      break
    case '오아시스':
      pond(g, 0.18, 0.05, 0.05)
      palm(g, -0.2, -0.15, 1)
      palm(g, 0.25, -0.2, 0.8)
      break
    case '해안':
      break // 바닥판 전체가 바다 (해안선 없이)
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
  incense: ['incense', 0.5],
}

const at = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number): T => {
  o.position.set(x, y, z)
  return o
}

/** 언덕 높이: 타일 끝 모서리에서 0으로 시작해 가운데로 완만하게 올라간다 (산처럼 뾰족하지 않게) */
const HILL_H = 0.26
/** 가운데가 둥글게 부푼 모양 (cos의 0.8제곱: 모서리는 0, 가운데는 넓게 둥글다) */
const hillH = (x: number, z: number) => HILL_H * (Math.max(0, Math.cos(Math.PI * x)) * Math.max(0, Math.cos(Math.PI * z))) ** 0.8

/** 타일 윗면 전체를 덮는 언덕 (지형 색, 조금씩 얼룩진 로우폴리) */
function hillModel(color: string, seed: number): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(TILE, TILE, 14, 14)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.getAttribute('position')
  const r = rng(seed)
  const base = new THREE.Color(color)
  const cols: number[] = []
  const c = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const h = hillH(x, z)
    const edge = Math.abs(x) > 0.49 || Math.abs(z) > 0.49
    pos.setY(i, h + (edge ? 0 : (r() - 0.5) * 0.02 * (h / HILL_H + 0.2)))
    c.copy(base).offsetHSL(0, 0, (r() - 0.5) * 0.05 + (h / HILL_H - 0.6) * 0.16) // 기슭은 어둡게, 꼭대기는 밝게
    cols.push(c.r, c.g, c.b)
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3))
  geo.computeVertexNormals()
  const m = new THREE.Mesh(geo, hillMat)
  m.position.y = BASE_H + 0.003
  m.receiveShadow = true
  m.castShadow = true
  return m
}
const hillMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true })

/** 언덕 경사면에 바로 박힌 광물 (바위 없이). 덩어리 절반쯤이 땅에 묻힌다 */
function hillOre(g: THREE.Group, res: string) {
  const ore: Record<string, { color: string; metal?: number; emissive?: string; shape: 'gem' | 'chunk' | 'block' }> = {
    iron: { color: '#8a4a33', metal: 0.7, shape: 'chunk' },
    gems: { color: '#e9fbff', metal: 0.2, emissive: '#3c6f80', shape: 'gem' },
    gold: { color: '#f2c230', metal: 0.9, emissive: '#5a4300', shape: 'chunk' },
    copper: { color: '#c96f3b', metal: 0.75, shape: 'chunk' },
    uranium: { color: '#86ff5c', metal: 0.1, emissive: '#2f9a14', shape: 'gem' },
    coal: { color: '#222222', metal: 0.2, shape: 'chunk' },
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
    const y = BASE_H + hillH(x, z)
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

function derrick(g: THREE.Group, y: number) {
  const steel = mat('#3b3b3b', { rough: 0.5, metal: 0.6 })
  const h = 0.42
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const leg = mesh(new THREE.CylinderGeometry(0.008, 0.008, h, 4), steel, dx * 0.045, y + h / 2, dz * 0.045)
    leg.rotation.set(dz * -0.2, 0, dx * 0.2)
    g.add(leg)
  }
  for (const k of [0.3, 0.6]) g.add(mesh(new THREE.BoxGeometry(0.11 * (1 - k * 0.7), 0.012, 0.11 * (1 - k * 0.7)), steel, 0, y + h * k, 0))
  g.add(mesh(new THREE.BoxGeometry(0.03, 0.03, 0.03), steel, 0, y + h, 0))
}

/** 자원 하나를 가운데(언덕이면 꼭대기)에 크게 놓는다 */
function resourceModel(g: THREE.Group, res: string, y: number, sea: boolean, small: boolean, onHill: boolean) {
  if (onHill && hillOre(g, res)) return
  const k = small ? 0.82 : 1
  const p = RESOURCE_PART[res]
  if (p) {
    const o = part(p[0], p[1] * k)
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
    case 'salt':
      for (const [x, z, s] of [[-0.1, -0.04, 1.2], [0.1, -0.06, 1], [0, 0.12, 0.9]] as const) {
        sub.add(mesh(new THREE.ConeGeometry(0.1 * s, 0.14 * s, 8), mat('#f8f8f4', { rough: 0.7 }), x, 0.07 * s, z))
      }
      break
    case 'oil':
      if (sea) {
        const deck = mat('#6b6b6b', { rough: 0.6, metal: 0.4 })
        for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) sub.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 5), deck, dx * 0.1, 0.03, dz * 0.1))
        sub.add(mesh(new THREE.BoxGeometry(0.26, 0.03, 0.26), deck, 0, 0.08, 0))
        derrick(sub, 0.095)
      } else {
        const pool = mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.012, 14), mat('#111111', { rough: 0.1, metal: 0.3 }), 0.04, 0.006, 0.06)
        pool.castShadow = false
        sub.add(pool)
        derrick(sub, 0)
      }
      break
    case 'aluminum': {
      // 붉은 보크사이트 노천 광산: 바깥에서 안으로 내려가는 계단
      // 점 순서는 바깥 → 안 (반대로 두면 면이 아래를 봐서 위에서 안 보인다)
      const prof: [number, number][] = [[0.32, 0.0], [0.28, 0.1], [0.22, 0.1], [0.22, 0.07], [0.15, 0.07], [0.15, 0.04], [0.08, 0.04], [0.08, 0.012], [0, 0.012]]
      const pit = mesh(new THREE.LatheGeometry(prof.map(([a, b]) => new THREE.Vector2(a, b)), 12), mat('#b45a3a'))
      sub.add(pit)
      break
    }
    default:
      return
  }
  g.add(sub)
}

/** 지형 타일 하나 */
export function terrainModel(card: TileCard): THREE.Group {
  const g = new THREE.Group()
  const terrains = card.terrains.length ? card.terrains : (['평지'] as Terrain[])
  const has = (t: Terrain) => terrains.includes(t)
  const sea = has('해안')
  const hill = has('언덕') && !has('산')
  g.add(sea ? base(WATER, '#2f6f9f', true) : base(TOP[has('숲') && !hill ? '숲' : terrains[0]]))
  const r = rng(card.id + 1)
  const share = terrains.length > 1 ? 0.55 : 1
  const centerUsed = !!card.resource || hill || has('산')
  const free: Free = (x, z) => Math.hypot(x - FRONT.x, z - FRONT.z) > 0.2 && (!centerUsed || Math.hypot(x, z) > 0.28)
  // 언덕은 윗면 전체를 덮으므로 다른 지형의 바닥 장식은 생략하고 언덕 색으로 지형을 나타낸다
  if (!hill) for (const t of terrains) decorate(g, t, r, share, free)
  else g.add(hillModel(has('사막') ? '#d9bd78' : has('툰드라') ? '#9fae92' : has('정글') ? '#4f9a3f' : '#7fb04e', card.id + 3))
  if (has('숲') || has('정글')) {
    const { kinds, tint } = treeKinds(terrains)
    const before = g.children.length
    treeRing(g, r, kinds, tint)
    if (!centerUsed) treeFill(g, r, kinds, tint)
    if (hill) for (const t of g.children.slice(before)) t.position.y = BASE_H + hillH(t.position.x, t.position.z) - 0.01
  }
  let topY = BASE_H
  if (has('산')) {
    g.add(at(part('mountain', 0.74), 0, BASE_H - 0.005, -0.03))
    topY = BASE_H + 0.3
  } else if (hill) topY = BASE_H + HILL_H
  if (card.resource) resourceModel(g, card.resource, topY, sea, topY > BASE_H, hill)
  marker(g, card)
  return g
}

/** 도시 타일: 지형 위에 성벽과 집들, 깃발 */
export function cityModel(card: TileCard, color: string): THREE.Group {
  const g = new THREE.Group()
  const terrains = card.terrains.length ? card.terrains : (['평지'] as Terrain[])
  g.add(base(TOP[terrains[0]]))
  const r = rng(card.id + 7)
  // 성벽
  const wall = mat('#cfc3a6')
  const w = 0.78
  for (const [x, z, sx, sz] of [
    [0, -w / 2, w, 0.05],
    [0, w / 2, w, 0.05],
    [-w / 2, 0, 0.05, w],
    [w / 2, 0, 0.05, w],
  ] as const) g.add(mesh(new THREE.BoxGeometry(sx, 0.1, sz), wall, x, BASE_H + 0.05, z))
  for (const [x, z] of [[-w / 2, -w / 2], [w / 2, -w / 2], [-w / 2, w / 2], [w / 2, w / 2]] as const) {
    g.add(mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.18, 6), wall, x, BASE_H + 0.09, z))
  }
  // 집들
  const walls = ['#f1e6cc', '#e8dcc0', '#f6efe0']
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + r() * 0.4
    const d = 0.18 + r() * 0.1
    const x = Math.cos(a) * d
    const z = Math.sin(a) * d
    const s = 0.08 + r() * 0.04
    g.add(mesh(new THREE.BoxGeometry(s, s * 0.9, s), mat(walls[i % 3]), x, BASE_H + s * 0.45, z))
    const roof = mesh(new THREE.ConeGeometry(s * 0.78, s * 0.7, 4), mat('#b5523b'), x, BASE_H + s * 0.9 + s * 0.35, z)
    roof.rotation.y = Math.PI / 4
    g.add(roof)
  }
  // 가운데 탑과 깃발
  g.add(mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.3, 8), mat('#e2d6b8'), 0, BASE_H + 0.15, 0))
  g.add(mesh(new THREE.ConeGeometry(0.09, 0.12, 8), mat('#8a3a2a'), 0, BASE_H + 0.36, 0))
  g.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.36, 4), mat('#3a3a3a'), 0.02, BASE_H + 0.56, 0))
  const flag = mesh(new THREE.BoxGeometry(0.16, 0.09, 0.01), mat(color, { rough: 0.6 }), 0.1, BASE_H + 0.68, 0)
  flag.name = 'flag'
  g.add(flag)
  marker(g, card)
  return g
}

/** 문명 색 (자리 순서) */
export const PLAYER_COLORS = ['#d23b3b', '#2f6fd6', '#e0a526', '#2fa05a', '#8b4fc9']

/**
 * 앞 모서리의 일꾼 무리와 깃발. 장군은 작아서 안 보이므로 깃발(점령 깃발)로만 그린다.
 * 일꾼과 장군은 한 타일에 함께 못 오르지만 몽골은 예외라, 둘 다 있으면 깃발이 일꾼 무리를 에워싼다.
 * 바다 타일의 일꾼은 배를 타고 나간다.
 */
export function unitsModel(card: TileCard, workerColor?: string, flagColor?: string): THREE.Group {
  const g = new THREE.Group()
  g.name = 'units'
  const sea = card.terrains.includes('해안')
  const t = card.terrains
  const lift = t.includes('산') ? 0.04 : t.includes('언덕') ? hillH(FRONT.x, FRONT.z) : 0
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
