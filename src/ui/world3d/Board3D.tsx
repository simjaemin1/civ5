import { useEffect, useRef, useState } from 'react'
import { usePrefs } from '../prefsStore'
import { CityTag } from '../icons'
import type { BoardProps } from '../Board'
import { describeSpot } from './describe'
import type { TileSpot } from './layout'
import type { TileMark } from './WorldScene'
import { WorldScene } from './WorldScene'
import { addTileFinder } from '../workerDrag'

/**
 * 이미 화면에 그린 적 있는 타일 (게임·문명별). 판은 단계가 바뀔 때마다 새로 그려지므로,
 * 처음 보는 타일만 "새로 얻은 타일"로 보고 떨어뜨린다.
 */
const seenTiles = new Map<string, Set<number>>()

/**
 * 3D 영토 판: 2D 판(Board)과 같은 props를 받아 같은 일을 한다.
 * 일꾼 배치(타일 누르기), 선전포고 목표 고르기(selectable), 문화로 얻은 타일 붙이기(onCityDrop)를 그대로 할 수 있다.
 */
export function Board3D(props: BoardProps) {
  const { game, player, placed, generalPlaced, onTileClick, isDisabled, selectable, selectedTile, cityNote, onCityDrop, blinkPick } = props
  const host = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<WorldScene | null>(null)
  const [hover, setHover] = useState<TileSpot | null>(null)
  const [overCity, setOverCity] = useState<number | null>(null)
  const { prefs } = usePrefs()
  // 최신 props를 장면의 클릭 처리에서 쓴다 (장면은 한 번만 만든다)
  const latest = useRef(props)
  latest.current = props

  useEffect(() => {
    const w = new WorldScene(host.current!)
    w.onHover = setHover
    w.onTileClick = (cityId, tileId) => latest.current.onTileClick?.(cityId, tileId)
    sceneRef.current = w
    // 일꾼 토큰을 이 판의 타일에 끌어 놓을 수 있게 한다
    const off = addTileFinder({
      at: (x, y) => {
        const s = w.tileAt(x, y)
        return s && s.tile.role !== 'city' ? { playerId: latest.current.player.id, cityId: s.cityId, tileId: s.tile.card.id } : null
      },
      hover: (t) => w.dropHover(t ? latest.current.player.id : null, t?.tileId ?? null),
    })
    return () => {
      off()
      w.dispose()
      sceneRef.current = null
    }
  }, [])

  useEffect(() => {
    const w = sceneRef.current
    if (!w) return
    w.sound = prefs.sound
    const key = `${game.players.map((p) => p.civId).join(',')}:${player.id}`
    const known = seenTiles.get(key)
    const ids = player.cities.flatMap((c) => c.tiles.map((t) => t.card.id))
    const role = (cityId: number, tileId: number) => player.cities.find((c) => c.id === cityId)?.tiles.find((t) => t.card.id === tileId)?.role
    w.sync(
      {
        player,
        players: game.players,
        placed,
        generalPlaced,
        declarations: game.declarations,
        mark: (cityId, tileId): TileMark => {
          if (selectable) {
            if (selectedTile?.cityId === cityId && selectedTile.tileId === tileId) return 'selected'
            return selectable(cityId, tileId) ? (blinkPick ? 'blink' : 'selectable') : 'disabled'
          }
          return isDisabled?.(cityId, tileId) ? 'disabled' : null
        },
        clickable: (cityId, tileId) => {
          if (!onTileClick) return false
          if (selectable) return selectable(cityId, tileId)
          return role(cityId, tileId) !== 'city' && !(isDisabled?.(cityId, tileId) ?? false)
        },
      },
      // 이 문명을 처음 그리면 떨어뜨리지 않고, 그 뒤 새로 생긴 타일만 떨어뜨린다
      { isNew: (_pid, id) => !!known && !known.has(id) },
    )
    seenTiles.set(key, new Set([...(known ?? []), ...ids]))
    // 도시 이름표는 장면이 매 프레임 도시 위로 옮긴다
    w.cityLabels.clear()
    for (const el of host.current!.querySelectorAll<HTMLElement>('.city3d-label')) w.cityLabels.set(`${player.id}:${el.dataset.city}`, el)
  })

  return (
    <div className="board3d">
      <div className="board3d-stage" ref={host}>
        {hover && <div className="world-hover">{describeSpot(hover, player)}</div>}
        {player.cities.map((city) => {
          const onTiles = placed ? city.tiles.filter((t) => placed.has(t.card.id)).length : city.placed.length + (city.enemyPlaced?.length ?? 0) - (player.turn?.retiredWorked?.[city.id] ?? 0)
          const unplaced = Math.max(0, city.workers - onTiles)
          return (
            <div
              key={city.id}
              className={`city3d-label${onCityDrop ? ' drop-zone' : ''}${overCity === city.id ? ' over' : ''}`}
              data-city={city.id}
              onDragOver={
                onCityDrop
                  ? (e) => {
                      e.preventDefault()
                      setOverCity(city.id)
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
              <CityTag id={city.id} /> 일꾼 {city.workers}
              <small className={unplaced > 0 ? 'unplaced' : ''}> (미배치 {unplaced})</small>
              {cityNote && <small className="city-note"> {cityNote(city)}</small>}
              {onCityDrop && (
                <button className="primary" onClick={() => onCityDrop(city.id)}>
                  여기에 붙이기
                </button>
              )}
            </div>
          )
        })}
        <button className="board3d-focus" onClick={() => sceneRef.current?.focus()} title="카메라를 영토 가운데로">
          🎯
        </button>
      </div>
    </div>
  )
}
