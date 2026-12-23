import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { civById } from '../../engine'
import type { GameState, Player } from '../../engine'
import { usePrefs } from '../prefsStore'
import { CityTag } from '../icons'
import type { BoardStore } from './boardStore'
import { describeSpot } from './describe'
import type { TileSpot } from './layout'
import { PLAYER_COLORS } from './models'
import type { Territory, TileMark } from './WorldScene'
import { WorldScene } from './WorldScene'
import { addTileFinder } from '../workerDrag'

/** 이미 화면에 그린 적 있는 타일 (게임·문명별): 처음 보는 타일만 떨어뜨린다 */
const seenTiles = new Map<string, Set<number>>()

/**
 * 3D 전체 화면 지도: 모든 문명의 영토를 섬처럼 한 지도에 그린다.
 * 패널 속 판(Board)이 BoardStore에 적어 둔 일(일꾼 배치·목표 고르기·타일 붙이기)을 지도에서 그대로 한다.
 */
export function WorldView({ game, focusId, store }: { game: GameState; focusId: number; store: BoardStore }) {
  const host = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<WorldScene | null>(null)
  const [hover, setHover] = useState<TileSpot | null>(null)
  const [overCity, setOverCity] = useState<string | null>(null)
  const { prefs } = usePrefs()
  useSyncExternalStore(store.subscribe, store.getVersion)
  const active = store.active()
  const latest = useRef(active)
  latest.current = active

  useEffect(() => {
    const w = new WorldScene(host.current!)
    w.onHover = setHover
    w.onTileClick = (cityId, tileId, playerId) => {
      const a = latest.current
      if (a && a.player.id === playerId) a.onTileClick?.(cityId, tileId)
    }
    sceneRef.current = w
    // 일꾼 토큰을 지도 위 타일에 끌어 놓을 수 있게 한다
    const off = addTileFinder({
      at: (x, y) => {
        const s = w.tileAt(x, y)
        return s && s.tile.role !== 'city' ? { playerId: s.playerId, cityId: s.cityId, tileId: s.tile.card.id } : null
      },
      hover: (t) => w.dropHover(t?.playerId ?? null, t?.tileId ?? null),
    })
    return () => {
      off()
      w.dispose()
      sceneRef.current = null
    }
  }, [])

  const players = game.players.filter((p) => p.cities.length > 0)
  const focus = active?.player.id ?? focusId

  useEffect(() => {
    const w = sceneRef.current
    if (!w) return
    w.sound = prefs.sound
    const gameKey = game.players.map((p) => p.civId).join(',')
    const territories: Territory[] = players.map((p) => {
      if (!active || active.player.id !== p.id) return { player: p, players: game.players, declarations: game.declarations }
      const { placed, generalPlaced, isDisabled, selectable, selectedTile, onTileClick } = active
      const role = (cityId: number, tileId: number) => active.player.cities.find((c) => c.id === cityId)?.tiles.find((t) => t.card.id === tileId)?.role
      return {
        player: active.player,
        players: game.players,
        placed,
        generalPlaced,
        declarations: game.declarations,
        mark: (cityId, tileId): TileMark => {
          if (selectable) {
            if (selectedTile?.cityId === cityId && selectedTile.tileId === tileId) return 'selected'
            return selectable(cityId, tileId) ? 'selectable' : 'disabled'
          }
          return isDisabled?.(cityId, tileId) ? 'disabled' : null
        },
        clickable: (cityId, tileId) => {
          if (!onTileClick) return false
          if (selectable) return selectable(cityId, tileId)
          return role(cityId, tileId) !== 'city' && !(isDisabled?.(cityId, tileId) ?? false)
        },
      }
    })
    const known = (pid: number) => seenTiles.get(`${gameKey}:${pid}`)
    w.sync(territories, { focusId: focus, isNew: (pid, id) => !!known(pid) && !known(pid)!.has(id) })
    for (const p of players) {
      const k = `${gameKey}:${p.id}`
      seenTiles.set(k, new Set([...(seenTiles.get(k) ?? []), ...p.cities.flatMap((c) => c.tiles.map((t) => t.card.id))]))
    }
    w.cityLabels.clear()
    for (const el of host.current!.querySelectorAll<HTMLElement>('.city3d-label')) w.cityLabels.set(el.dataset.city!, el)
  })

  const hoverPlayer = hover ? game.players[hover.playerId] : null

  return (
    <div className="world-view" ref={host}>
      {hover && hoverPlayer && (
        <div className="world-hover">
          {civById(hoverPlayer.civId).name} · {describeSpot(hover, hoverPlayer)}
        </div>
      )}
      {players.map((p) => (
        <CityLabels key={p.id} p={active && active.player.id === p.id ? active.player : p} isActive={!!active && active.player.id === p.id} store={store} overCity={overCity} setOverCity={setOverCity} />
      ))}
      <div className="world-civs">
        {players.map((p) => (
          <button key={p.id} className={p.id === focus ? 'primary' : ''} onClick={() => sceneRef.current?.focus(p.id)} title={`${civById(p.civId).name} 영토로 카메라 옮기기`}>
            <span style={{ color: p.id === focus ? undefined : PLAYER_COLORS[p.id % PLAYER_COLORS.length] }}>●</span> {civById(p.civId).name}
          </button>
        ))}
      </div>
    </div>
  )
}

/** 한 문명의 도시 이름표들 (지도에서 도시 위를 따라다닌다) */
function CityLabels({ p, isActive, store, overCity, setOverCity }: { p: Player; isActive: boolean; store: BoardStore; overCity: string | null; setOverCity: (k: string | null) => void }) {
  const a = isActive ? store.active() : null
  const placed = a?.placed
  const onCityDrop = a?.onCityDrop
  const cityNote = a?.cityNote
  return (
    <>
      {p.cities.map((city) => {
        const key = `${p.id}:${city.id}`
        const onTiles = placed ? city.tiles.filter((t) => placed.has(t.card.id)).length : city.placed.length + (city.enemyPlaced?.length ?? 0) - (p.turn?.retiredWorked?.[city.id] ?? 0)
        const unplaced = Math.max(0, city.workers - onTiles)
        return (
          <div
            key={key}
            data-city={key}
            className={`city3d-label${isActive ? ' active' : ''}${onCityDrop ? ' drop-zone' : ''}${overCity === key ? ' over' : ''}`}
            style={{ borderColor: PLAYER_COLORS[p.id % PLAYER_COLORS.length] }}
            onDragOver={
              onCityDrop
                ? (e) => {
                    e.preventDefault()
                    setOverCity(key)
                  }
                : undefined
            }
            onDragLeave={onCityDrop ? () => setOverCity(null) : undefined}
            onDrop={
              onCityDrop
                ? (e) => {
                    e.preventDefault()
                    setOverCity(null)
                    onCityDrop(city.id)
                  }
                : undefined
            }
          >
            <b>{civById(p.civId).name}</b> <CityTag id={city.id} /> 일꾼 {city.workers}
            {isActive && <small className={unplaced > 0 ? 'unplaced' : ''}> (미배치 {unplaced})</small>}
            {cityNote && <small className="city-note"> {cityNote(city)}</small>}
            {onCityDrop && (
              <button className="primary" onClick={() => onCityDrop(city.id)}>
                여기에 붙이기
              </button>
            )}
          </div>
        )
      })}
    </>
  )
}
