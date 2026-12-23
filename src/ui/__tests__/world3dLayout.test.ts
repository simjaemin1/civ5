import { describe, expect, it } from 'vitest'
import { aiStep, createGame, gainCulture } from '../../engine'
import type { GameState } from '../../engine'
import { flushPendingTiles } from '../../engine/core'
import { CELL, playerSpots } from '../world3d/layout'

function withCities(): GameState {
  let s = createGame({ seed: 7, civIds: ['korea', 'egypt'] })
  for (let i = 0; i < 300 && s.players.some((p) => p.cities.length === 0); i++) s = aiStep(s).state
  return s
}

describe('3D 지형 시연: 타일 자리', () => {
  it('도시가 가운데, 4면은 십자, 추가 타일은 2D 판과 같은 자리 (겹치는 칸 없음)', () => {
    const s = structuredClone(withCities())
    const p = s.players[0]
    gainCulture(s, p, 6)
    flushPendingTiles(s, p)
    const spots = playerSpots(p)
    expect(spots.length).toBe(p.cities[0].tiles.length)
    const city = spots.find((x) => x.tile.role === 'city')!
    expect([city.gx, city.gy]).toEqual([0, 0])
    const dir = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] } as const
    for (const x of spots.filter((x) => x.tile.role === 'side')) expect([x.gx, x.gy]).toEqual(dir[x.tile.side!])
    // 모서리 네 칸을 먼저 채운다
    const extras = spots.filter((x) => x.tile.role === 'extra').map((x) => `${x.gx},${x.gy}`)
    expect(extras.slice(0, 4).sort()).toEqual(['-1,-1', '-1,1', '1,-1', '1,1'])
    expect(new Set(spots.map((x) => `${x.gx},${x.gy}`)).size).toBe(spots.length)
    for (const x of spots) expect([x.x, x.z]).toEqual([x.gx * CELL, x.gy * CELL])
  })
})
