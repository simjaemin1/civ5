import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { WONDERS, civById, ctxOf, tileYield } from '../../engine'
import { RESOURCE_ICON, RESOURCE_IMG, fillResourceTip } from '../resourceIcons'
import type { GameState, Player } from '../../engine'
import { usePrefs } from '../prefsStore'
import { CityTag } from '../icons'
import type { BoardStore } from './boardStore'
import { describeSpot } from './describe'
import type { TileSpot } from './layout'
import { PLAYER_COLORS } from './models'
import type { Territory, TileMark } from './WorldScene'
import { WorldScene } from './WorldScene'
import { addTileFinder, setWorkerAnchor } from '../workerDrag'
import { generalTokenImage } from './workerToken'
import { Icon, Res } from '../icons'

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
  // 카메라가 보고 있는 문명 (다른 나라 영토를 보러 가면 그 나라 수도 옆에 내 장군 토큰을 세운다)
  const [viewing, setViewing] = useState<number | null>(null)
  const { prefs } = usePrefs()
  useSyncExternalStore(store.subscribe, store.getVersion)
  const active = store.active()
  const latest = useRef(active)
  latest.current = active

  useEffect(() => {
    const w = new WorldScene(host.current!)
    w.onHover = setHover
    w.onView = setViewing
    w.onTileClick = (cityId, tileId, playerId) => {
      const a = latest.current
      if (a && a.player.id === playerId) a.onTileClick?.(cityId, tileId)
    }
    w.onWorkerMove = (playerId, fromTile, toCityId, toTile) => {
      const a = latest.current
      if (a && a.player.id === playerId) a.onWorkerMove?.(fromTile, toCityId, toTile)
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
    w.tileLabels.clear()
    for (const el of host.current!.querySelectorAll<HTMLElement>('.tile-yield')) w.tileLabels.set(el.dataset.tile!, el)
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
      {active && <TileYields p={active.player} placed={active.placed} />}
      {viewing !== null && <MyGenerals me={active?.player ?? game.players[focusId]} other={game.players[viewing]} />}
      {/* 오른쪽 현황판 대신: 왼쪽 아래·오른쪽 아래의 이전·다음 버튼으로 다른 문명 영토를 차례로 본다 (사용자 요청) */}
      {players.length > 1 &&
        ([-1, 1] as const).map((d) => {
          const cur = Math.max(0, players.findIndex((p) => p.id === (viewing ?? focus)))
          const to = players[(cur + d + players.length) % players.length]
          return (
            <button key={d} className={`world-step ${d < 0 ? 'prev' : 'next'}`} onClick={() => sceneRef.current?.focus(to.id)} title={`${d < 0 ? '이전' : '다음'} 문명: ${civById(to.civId).name}`} aria-label={`${d < 0 ? '이전' : '다음'} 문명 보기`}>
              {d < 0 ? '‹' : '›'}
              <small>{civById(to.civId).name}</small>
            </button>
          )
        })}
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
            {/* 다른 나라의 일꾼·장군 수는 지도에 띄우지 않는다 (그 나라 정보창에서 본다) */}
            <b>{civById(p.civId).name}</b> <CityTag id={city.id} />
            {isActive && (
              <>
                {' '}일꾼 {city.workers}
                <small className={unplaced > 0 ? 'unplaced' : ''}> (미배치 {unplaced})</small>
              </>
            )}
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

/**
 * 다른 나라 영토를 보러 가면 일꾼 무리 자리(그 나라 수도 옆 빈 칸)에 내 장군 토큰을 세운다.
 * 다른 나라의 일꾼·장군 수는 지도에 띄우지 않는다 (그 나라 정보창에서 본다).
 */
function MyGenerals({ me, other }: { me: Player | undefined; other: Player | undefined }) {
  const color = me ? PLAYER_COLORS[me.id % PLAYER_COLORS.length] : '#888'
  const [url, setUrl] = useState<string | null>(null)
  const show = !!me && !!other && other.id !== me.id && other.cities.length > 0 && me.generals > 0
  useEffect(() => {
    if (!show) return
    let live = true
    generalTokenImage(color)
      .then((u) => live && setUrl(u))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [show, color])
  if (!show) return null
  const key = `${other.id}:${other.cities[0].id}`
  return (
    <div className="worker-tray floating">
      <section className="tray-city general-group" ref={(el) => setWorkerAnchor(key, el)}>
        <div className="tray-head" title="내가 가진 위대한 장군 (선전포고에 씁니다)">
          <Icon name="general" size={18} /> 내 장군 <b>{me.generals}</b>
        </div>
        <div className="tray-tokens">
          {Array.from({ length: me.generals }, (_, i) =>
            url ? <img key={i} className="worker3d general3d" src={url} width={62} height={62} alt="" draggable={false} /> : <Icon key={i} name="general" size={36} />,
          )}
        </div>
      </section>
    </div>
  )
}

const YIELD_ORDER = ['food', 'hammer', 'gold', 'science'] as const

/**
 * 타일별 산출 배지: 내 영토 타일마다 그 타일 산출(식량·망치·금·과학)을 타일 위에 크게 띄운다.
 * 일꾼이 올라간 타일(그리고 늘 산출하는 도시 타일)은 밝게, 빈 타일은 흐리게.
 */
function TileYields({ p, placed }: { p: Player; placed?: Set<number> }) {
  const ctx = ctxOf(p)
  return (
    <>
      {p.cities.flatMap((city) =>
        city.tiles.map((t) => {
          const y = tileYield(t.card, ctx)
          const worked = t.role === 'city' || (placed ? placed.has(t.card.id) : t.occupiedBy === undefined && city.placed.includes(t.card.id))
          const lost = t.occupiedBy !== undefined && t.occupiedBy !== p.id
          const parts = YIELD_ORDER.filter((k) => y[k] > 0)
          const res = t.card.resource
          const wonder = t.card.wonder ? WONDERS[t.card.wonder] : undefined
          if (!parts.length && !res && !wonder) return null
          return (
            <div key={t.card.id} data-tile={`${p.id}:${t.card.id}`} className={`tile-yield${worked && !lost ? ' worked' : ''}`}>
              {res && (
                // 마우스를 올리거나 (폰) 누르면 기술 연구로 늘어나는 산출을 보여 준다
                <span className="ty ty-res" onClick={(e) => e.currentTarget.classList.toggle('open')}>
                  {RESOURCE_IMG[res] ? <img className="res-glyph" src={RESOURCE_IMG[res]} alt="" /> : (RESOURCE_ICON[res] ?? '◆')}
                  <span className="res-tip" ref={(el) => {
                    if (el) fillResourceTip(el, res, p.techs)
                  }} />
                </span>
              )}
              {wonder && (
                <span className="ty ty-res" title={wonder.name}>
                  ✨
                </span>
              )}
              {parts.map((k) => (
                <span key={k} className={`ty ty-${k}`}>
                  <Res name={k} />
                  <b>{y[k]}</b>
                </span>
              ))}
            </div>
          )
        }),
      )}
    </>
  )
}
