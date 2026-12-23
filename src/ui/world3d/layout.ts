import { extraSlotOf } from '../../engine'
import type { City, PlacedTile, Player, Side } from '../../engine'
import { extraPosition } from '../cityLayout'

/** 타일 한 칸의 너비 (칸 사이 틈 포함) */
export const CELL = 1.08
/** 도시와 도시 사이 간격 (칸 수) */
const CITY_GAP = 5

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

/** 한 문명의 모든 타일 자리 (도시는 가로로 나란히). origin만큼 옮겨 놓는다 (여러 문명을 한 지도에 둘 때) */
export function playerSpots(p: Player, origin: { x: number; z: number } = { x: 0, z: 0 }): TileSpot[] {
  const out: TileSpot[] = []
  p.cities.forEach((city, i) => {
    const ox = i * CITY_GAP
    for (const tile of city.tiles) {
      const c = tileCell(city, tile)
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
export function worldSpots(players: Player[]): { spots: TileSpot[]; centers: Map<number, { x: number; z: number; span: number }> } {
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
    const local = playerSpots(p)
    if (!local.length) return
    const minX = Math.min(...local.map((s) => s.gx))
    const maxX = Math.max(...local.map((s) => s.gx))
    const minY = Math.min(...local.map((s) => s.gy))
    const maxY = Math.max(...local.map((s) => s.gy))
    const origin = { x: (x - minX) * CELL, z: (row - minY) * CELL }
    const placed = playerSpots(p, origin)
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
