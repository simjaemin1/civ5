import { extraSlotOf } from '../../engine'
import type { City, PlacedTile, Player, Side } from '../../engine'
import { extraPosition } from '../cityLayout'

/** 타일 한 칸의 너비 (칸 사이 틈 포함) */
export const CELL = 1.08
/** 도시와 도시 사이 간격 (칸 수, 휴대폰의 아래로 붙이기) */
const CITY_GAP = 5
/** 원형 배치에서 도시 영토 사이에 비워 두는 칸 수 */
const RING_GAP = 2

/**
 * 추가 타일 자리 방식.
 * - rows: 3×3을 채운 뒤 아래로 한 줄씩 (2D 판과 같음, 휴대폰)
 * - ring: 도시를 가운데 두고 사방으로 원형으로 고르게 넓혀 감 (컴퓨터, 사용자 요청). 자리는 무작위로 고르되
 *   같은 지형 옆 > 비슷한 지형 옆 > 아무 곳 순으로, 바다(해안)는 바깥쪽을 고른다. 첫 5타일(십자)은 그대로.
 * 보기만 바뀌고 규칙에는 영향이 없다.
 */
export type LayoutMode = 'rows' | 'ring'

const SIDE_POS: Record<Side, { x: number; y: number }> = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 },
}

export interface TileSpot {
  playerId: number
  cityId: number
  tile: PlacedTile
  /** 판 위 칸 좌표 (2D 판과 같은 배치: 도시가 가운데, 4면 십자, 추가 타일은 모서리 → 아래 줄) */
  gx: number
  gy: number
  /** 3D 좌표 (x: 오른쪽, z: 아래쪽) */
  x: number
  z: number
}

/** 도시 한 곳 안에서 타일의 칸 좌표 */
export function tileCell(city: City, t: PlacedTile): { x: number; y: number } {
  if (t.role === 'city') return { x: 0, y: 0 }
  if (t.role === 'side' && t.side) return SIDE_POS[t.side]
  return extraPosition(extraSlotOf(city, t))
}

/** 비슷한 지형 (같은 지형 옆이 없을 때 고른다) */
const SIMILAR: Record<string, string[]> = {
  숲: ['정글', '언덕'],
  정글: ['숲', '습지'],
  사막: ['평지', '오아시스'],
  오아시스: ['사막', '호수'],
  평지: ['사막', '언덕', '숲'],
  언덕: ['산', '평지'],
  산: ['언덕', '설원'],
  툰드라: ['설원', '평지'],
  설원: ['툰드라', '산'],
  습지: ['호수', '정글'],
  호수: ['해안', '습지', '오아시스'],
  해안: ['호수'],
}

/** 칸마다 정해진 무작위 값 (같은 판이면 늘 같은 자리) */
function noise(id: number, x: number, y: number): number {
  let h = (id * 374761393 + x * 668265263 + y * 2147483647) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** 원형 배치: 도시 한 곳의 타일 id → 칸 (추가 타일은 자리 번호 순서대로 하나씩 고른다. 앞의 타일 자리는 뒤의 타일이 와도 그대로) */
export function ringCells(city: City): Map<number, { x: number; y: number }> {
  const out = new Map<number, { x: number; y: number }>()
  const occ = new Map<string, string[]>()
  const key = (x: number, y: number) => `${x},${y}`
  for (const t of city.tiles) {
    if (t.role === 'extra') continue
    const c = tileCell(city, t)
    out.set(t.card.id, c)
    occ.set(key(c.x, c.y), t.card.terrains)
  }
  // 아직 비어 있는 첫 5타일 면도 자리를 남겨 둔다
  for (const side of Object.values(SIDE_POS)) if (!occ.has(key(side.x, side.y))) occ.set(key(side.x, side.y), [])
  const extras = city.tiles.filter((t) => t.role === 'extra').sort((a, b) => extraSlotOf(city, a) - extraSlotOf(city, b))
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]]
  const N8 = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]]
  for (const t of extras) {
    const frontier = new Map<string, { x: number; y: number; d: number }>()
    for (const k of occ.keys()) {
      const [ox, oy] = k.split(',').map(Number)
      for (const [dx, dy] of N4) {
        const x = ox + dx
        const y = oy + dy
        if (!occ.has(key(x, y))) frontier.set(key(x, y), { x, y, d: Math.hypot(x, y) })
      }
    }
    const cells = [...frontier.values()]
    const minD = Math.min(...cells.map((c) => c.d))
    const water = t.card.terrains.includes('해안')
    let best = cells[0]
    let bestScore = -Infinity
    for (const c of cells) {
      if (c.d > minD + 0.45) continue // 둘레를 고르게 (원형으로)
      let score = 0
      for (const [dx, dy] of N8) {
        const near = occ.get(key(c.x + dx, c.y + dy))
        if (!near?.length) continue
        const w = dx && dy ? 0.5 : 1
        for (const a of t.card.terrains) {
          if (near.includes(a)) score += 3 * w
          else if (near.some((b) => SIMILAR[a]?.includes(b))) score += 1 * w
        }
      }
      score += (water ? 2 : -2) * (c.d - minD) // 바다는 바깥쪽, 땅은 안쪽
      score += noise(t.card.id, c.x, c.y) * 1.5 // 무작위
      if (score > bestScore) {
        bestScore = score
        best = c
      }
    }
    out.set(t.card.id, { x: best.x, y: best.y })
    occ.set(key(best.x, best.y), t.card.terrains)
  }
  return out
}

/** 한 문명의 모든 타일 자리 (도시는 가로로 나란히). origin만큼 옮겨 놓는다 (여러 문명을 한 지도에 둘 때) */
export function playerSpots(p: Player, origin: { x: number; z: number } = { x: 0, z: 0 }, mode: LayoutMode = 'rows'): TileSpot[] {
  const out: TileSpot[] = []
  let next = 0 // ring: 다음 도시 영토가 시작할 칸
  p.cities.forEach((city, i) => {
    const cells = mode === 'ring' ? ringCells(city) : null
    let ox = i * CITY_GAP
    if (cells) {
      const xs = [...cells.values()].map((c) => c.x)
      ox = i === 0 ? 0 : next - Math.min(...xs)
      next = ox + Math.max(...xs) + 1 + RING_GAP
    }
    for (const tile of city.tiles) {
      const c = cells?.get(tile.card.id) ?? tileCell(city, tile)
      out.push({ playerId: p.id, cityId: city.id, tile, gx: ox + c.x, gy: c.y, x: origin.x + (ox + c.x) * CELL, z: origin.z + c.y * CELL })
    }
  })
  return out
}

/** 섬 사이 간격 (칸) */
const ISLAND_GAP = 4

/**
 * 여러 문명의 영토를 한 지도에 섬처럼 나란히 놓는다 (한 줄에 3개까지, 넘으면 다음 줄).
 * 문명마다 섬의 가운데 좌표도 돌려준다 (카메라가 그 문명으로 날아갈 때 쓴다)
 */
export function worldSpots(players: Player[], mode: LayoutMode = 'rows'): { spots: TileSpot[]; centers: Map<number, { x: number; z: number; span: number }> } {
  const spots: TileSpot[] = []
  const centers = new Map<number, { x: number; z: number; span: number }>()
  let x = 0
  let row = 0
  let rowHeight = 0
  players.forEach((p, i) => {
    if (i > 0 && i % 3 === 0) {
      row += rowHeight + ISLAND_GAP
      rowHeight = 0
      x = 0
    }
    const local = playerSpots(p, undefined, mode)
    if (!local.length) return
    const minX = Math.min(...local.map((s) => s.gx))
    const maxX = Math.max(...local.map((s) => s.gx))
    const minY = Math.min(...local.map((s) => s.gy))
    const maxY = Math.max(...local.map((s) => s.gy))
    const origin = { x: (x - minX) * CELL, z: (row - minY) * CELL }
    const placed = playerSpots(p, origin, mode)
    spots.push(...placed)
    const c = spotsCenter(placed)
    centers.set(p.id, { ...c, span: Math.max(maxX - minX, maxY - minY) + 1 })
    x += maxX - minX + 1 + ISLAND_GAP
    rowHeight = Math.max(rowHeight, maxY - minY + 1)
  })
  return { spots, centers }
}

/** 장면의 가운데 (카메라가 바라볼 곳) */
export function spotsCenter(spots: TileSpot[]): { x: number; z: number } {
  if (!spots.length) return { x: 0, z: 0 }
  const xs = spots.map((s) => s.x)
  const zs = spots.map((s) => s.z)
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 }
}
