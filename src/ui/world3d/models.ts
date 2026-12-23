import * as THREE from 'three'
import type { TileCard, Terrain } from '../../engine'

/**
 * 지형 타일·도시·일꾼의 3D 모형. 외부 모형 파일 없이 기본 도형으로 만든 시제품용 로우폴리 모형이다.
 * 나중에 직접 만든 모형(glTF)으로 바꿀 때는 terrainModel()이 돌려주는 Group만 바꾸면 된다.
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

/** 타일 받침: 흙 옆면 + 지형 색 윗면 */
function base(top: string): THREE.Mesh {
  const geo = new THREE.BoxGeometry(TILE, BASE_H, TILE)
  const side = mat(DIRT)
  const m = [side, side, mat(top), side, side, side]
  const o = new THREE.Mesh(geo, m)
  o.position.y = BASE_H / 2
  o.castShadow = true
  o.receiveShadow = true
  return o
}

/** 타일 위 아무 곳 (가장자리는 비워 둔다) */
const spot = (r: () => number, margin = 0.18) => ({ x: (r() - 0.5) * (TILE - margin * 2), z: (r() - 0.5) * (TILE - margin * 2) })

function pine(g: THREE.Group, x: number, z: number, s: number, color = '#2f6b33') {
  g.add(mesh(new THREE.CylinderGeometry(0.025 * s, 0.03 * s, 0.12 * s, 5), mat('#6b4a2b'), x, BASE_H + 0.06 * s, z))
  g.add(mesh(new THREE.ConeGeometry(0.12 * s, 0.26 * s, 6), mat(color), x, BASE_H + 0.22 * s, z))
  g.add(mesh(new THREE.ConeGeometry(0.09 * s, 0.2 * s, 6), mat(color), x, BASE_H + 0.33 * s, z))
}

function palm(g: THREE.Group, x: number, z: number, s: number) {
  g.add(mesh(new THREE.CylinderGeometry(0.02 * s, 0.03 * s, 0.34 * s, 5), mat('#8a6a3f'), x, BASE_H + 0.17 * s, z))
  for (let i = 0; i < 5; i++) {
    const leaf = mesh(new THREE.ConeGeometry(0.05 * s, 0.22 * s, 4), mat('#3c9a3a'), x, BASE_H + 0.34 * s, z)
    leaf.rotation.z = Math.PI / 2.4
    leaf.rotation.y = (i / 5) * Math.PI * 2
    leaf.position.x += Math.cos((i / 5) * Math.PI * 2) * 0.07 * s
    leaf.position.z -= Math.sin((i / 5) * Math.PI * 2) * 0.07 * s
    g.add(leaf)
  }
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

function peak(g: THREE.Group, x: number, z: number, h: number, r: number) {
  g.add(mesh(new THREE.ConeGeometry(r, h, 6), mat('#7d7f7c'), x, BASE_H + h / 2, z))
  g.add(mesh(new THREE.ConeGeometry(r * 0.42, h * 0.38, 6), mat('#f4f6f8'), x, BASE_H + h * 0.81, z))
}

/** 지형 하나의 장식을 타일 위에 얹는다 (여러 지형이 적힌 카드는 장식을 섞는다) */
function decorate(g: THREE.Group, t: Terrain, r: () => number, share: number) {
  const n = (k: number) => Math.max(1, Math.round(k * share))
  switch (t) {
    case '평지':
      for (let i = 0; i < n(7); i++) {
        const p = spot(r)
        g.add(mesh(new THREE.ConeGeometry(0.025, 0.12, 4), mat('#e2c35a'), p.x, BASE_H + 0.06, p.z))
      }
      for (let i = 0; i < n(2); i++) bush(g, spot(r).x, spot(r).z, 0.6, '#7fae45')
      break
    case '숲':
      for (let i = 0; i < n(6); i++) {
        const p = spot(r, 0.14)
        pine(g, p.x, p.z, 0.8 + r() * 0.5)
      }
      break
    case '정글':
      for (let i = 0; i < n(4); i++) {
        const p = spot(r, 0.16)
        palm(g, p.x, p.z, 0.8 + r() * 0.4)
      }
      for (let i = 0; i < n(4); i++) bush(g, spot(r).x, spot(r).z, 0.8, '#2e7a30')
      break
    case '언덕':
      bump(g, -0.12, 0.05, 0.3, 0.2, '#86ad55')
      bump(g, 0.2, -0.15, 0.22, 0.15, '#7ea64c')
      if (share === 1) bump(g, 0.18, 0.25, 0.16, 0.1, '#86ad55')
      break
    case '산':
      peak(g, -0.08, 0.04, 0.62, 0.3)
      if (share === 1) peak(g, 0.24, -0.18, 0.42, 0.2)
      for (let i = 0; i < n(3); i++) rock(g, spot(r).x, spot(r).z, 1)
      break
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
      for (let i = 0; i < n(2); i++) pine(g, spot(r).x, spot(r).z, 0.7, '#3f6f5a')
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
    case '해안': {
      // 타일 대부분이 바다, 한쪽에 모래톱
      const sea = mesh(new THREE.BoxGeometry(TILE * 0.98, 0.04, TILE * 0.7), mat(WATER, { rough: 0.15, metal: 0.1 }), 0, BASE_H + 0.0, 0.15)
      sea.castShadow = false
      g.add(sea)
      for (let i = 0; i < n(3); i++) rock(g, (r() - 0.5) * 0.7, -0.32, 0.6, '#c9b98a')
      break
    }
  }
}

/** 자원·자연경관 표시: 타일 위에 떠 있는 보석 */
function marker(g: THREE.Group, card: TileCard) {
  if (!card.resource && !card.wonder) return
  const color = card.wonder ? '#ffd54a' : '#f2f2f2'
  const gem = mesh(new THREE.OctahedronGeometry(0.06, 0), mat(color, { rough: 0.3, metal: 0.4, emissive: card.wonder ? '#6b4f00' : '#222222' }), 0.36, BASE_H + 0.42, -0.36)
  gem.name = 'gem'
  gem.castShadow = false
  g.add(gem)
}

/** 지형 타일 하나 */
export function terrainModel(card: TileCard): THREE.Group {
  const g = new THREE.Group()
  const terrains = card.terrains.length ? card.terrains : (['평지'] as Terrain[])
  g.add(base(TOP[terrains[0]]))
  const r = rng(card.id + 1)
  const share = terrains.length > 1 ? 0.55 : 1
  for (const t of terrains) decorate(g, t, r, share)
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

/** 일꾼 한 명 (문명 색) */
export function workerModel(color: string): THREE.Group {
  const g = new THREE.Group()
  g.scale.setScalar(1.5)
  g.position.y = -0.14 // 크게 그린 만큼 발이 땅에 닿게
  g.add(mesh(new THREE.CapsuleGeometry(0.045, 0.08, 2, 6), mat(color, { rough: 0.6 }), 0, BASE_H + 0.09, 0))
  g.add(mesh(new THREE.SphereGeometry(0.04, 8, 6), mat('#f0c9a0', { rough: 0.7 }), 0, BASE_H + 0.2, 0))
  g.add(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 3), mat('#6b4a2b'), 0.055, BASE_H + 0.12, 0))
  return g
}

/** 다른 문명에게 점령당한 타일에 꽂히는 깃발 */
export function occupyFlag(color: string): THREE.Group {
  const g = new THREE.Group()
  g.add(mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.5, 4), mat('#3a3a3a'), -0.3, BASE_H + 0.25, 0.3))
  g.add(mesh(new THREE.BoxGeometry(0.2, 0.12, 0.01), mat(color, { rough: 0.6 }), -0.19, BASE_H + 0.43, 0.3))
  return g
}

/** 문명 색 (자리 순서) */
export const PLAYER_COLORS = ['#d23b3b', '#2f6fd6', '#e0a526', '#2fa05a', '#8b4fc9']

/** 위대한 장군 (금빛 깃대 + 문명 색 깃발) */
export function generalModel(color: string): THREE.Group {
  const g = new THREE.Group()
  g.add(mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.08, 8), mat('#c9a227', { rough: 0.4, metal: 0.5 }), 0.22, BASE_H + 0.04, -0.2))
  g.add(mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.42, 4), mat('#c9a227', { rough: 0.4, metal: 0.5 }), 0.22, BASE_H + 0.29, -0.2))
  g.add(mesh(new THREE.OctahedronGeometry(0.035, 0), mat('#ffd54a', { rough: 0.3, metal: 0.6, emissive: '#5a4300' }), 0.22, BASE_H + 0.52, -0.2))
  g.add(mesh(new THREE.BoxGeometry(0.16, 0.11, 0.01), mat(color, { rough: 0.6 }), 0.31, BASE_H + 0.42, -0.2))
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
