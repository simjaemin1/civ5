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

/** 한 문명의 모든 타일 자리 (도시는 가로로 나란히) */
export function playerSpots(p: Player): TileSpot[] {
  const out: TileSpot[] = []
  p.cities.forEach((city, i) => {
    const ox = i * CITY_GAP
    for (const tile of city.tiles) {
      const c = tileCell(city, tile)
      out.push({ cityId: city.id, tile, gx: ox + c.x, gy: c.y, x: (ox + c.x) * CELL, z: c.y * CELL })
    }
  })
  return out
}

/** 장면의 가운데 (카메라가 바라볼 곳) */
export function spotsCenter(spots: TileSpot[]): { x: number; z: number } {
  if (!spots.length) return { x: 0, z: 0 }
  const xs = spots.map((s) => s.x)
  const zs = spots.map((s) => s.z)
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 }
}
