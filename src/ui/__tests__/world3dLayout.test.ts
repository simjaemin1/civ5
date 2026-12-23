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

describe('3D 전체 화면', () => {
  it('여러 문명의 영토는 섬처럼 떨어져 놓이고 칸이 겹치지 않는다', async () => {
    const { worldSpots } = await import('../world3d/layout')
    const s = withCities()
    const w = worldSpots(s.players)
    expect(w.centers.size).toBe(2)
    const cells = w.spots.map((x) => `${Math.round(x.x / CELL)},${Math.round(x.z / CELL)}`)
    expect(new Set(cells).size).toBe(cells.length)
    const a = w.spots.filter((x) => x.playerId === 0).map((x) => x.x)
    const b = w.spots.filter((x) => x.playerId === 1).map((x) => x.x)
    expect(Math.min(...b)).toBeGreaterThan(Math.max(...a) + CELL) // 섬 사이에 바다가 있다
  })

  it('지도는 누를 수 있는 판을 먼저 따르고, 그 판이 사라지면 남은 판을 따른다', async () => {
    const { BoardStore } = await import('../world3d/boardStore')
    const s = withCities()
    const store = new BoardStore()
    const plain = { game: s, player: s.players[1] }
    const placing = { game: s, player: s.players[0], onTileClick: () => {} }
    store.set('a', placing)
    store.set('b', plain)
    expect(store.active()).toBe(placing)
    store.remove('a')
    expect(store.active()).toBe(plain)
    store.remove('b')
    expect(store.active()).toBeNull()
  })
})

describe('3D 원형 배치 (컴퓨터)', () => {
  it('첫 5타일은 십자 그대로, 추가 타일은 겹치지 않고 사방으로 고르게 퍼지며 앞의 자리는 움직이지 않는다', async () => {
    const { ringCells } = await import('../world3d/layout')
    const s = structuredClone(withCities())
    const p = s.players[0]
    gainCulture(s, p, 6)
    flushPendingTiles(s, p)
    const city = p.cities[0]
    const before = ringCells(city)
    gainCulture(s, p, 12)
    flushPendingTiles(s, p)
    const after = ringCells(city)
    expect(after.size).toBe(city.tiles.length)
    for (const [id, c] of before) expect(after.get(id)).toEqual(c) // 새 타일이 와도 그대로
    const dir = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] } as const
    for (const t of city.tiles) {
      const c = after.get(t.card.id)!
      if (t.role === 'city') expect([c.x, c.y]).toEqual([0, 0])
      if (t.role === 'side') expect([c.x, c.y]).toEqual(dir[t.side!])
    }
    const cells = [...after.values()]
    expect(new Set(cells.map((c) => `${c.x},${c.y}`)).size).toBe(cells.length)
    // 아래로만 길어지지 않고 위·아래·왼쪽·오른쪽으로 고르게 (원형)
    const n = city.tiles.length
    const r = Math.sqrt(n / Math.PI) + 1.5
    for (const c of cells) expect(Math.hypot(c.x, c.y)).toBeLessThanOrEqual(r)
    expect(Math.min(...cells.map((c) => c.y))).toBeLessThan(-1)
    expect(Math.max(...cells.map((c) => c.y))).toBeGreaterThan(1)
  })

  it('도시가 여럿이어도 영토가 겹치지 않는다', async () => {
    const { worldSpots } = await import('../world3d/layout')
    const s = withCities()
    const w = worldSpots(s.players, 'ring')
    const cells = w.spots.map((x) => `${Math.round(x.x / CELL)},${Math.round(x.z / CELL)}`)
    expect(new Set(cells).size).toBe(cells.length)
  })
})
