import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { WONDERS, civById, ctxOf, tileYield } from '../../engine'
import { RESOURCE_ICON, RESOURCE_IMG, fillResourceTip } from '../resourceIcons'
import type { GameState, Player } from '../../engine'
import { usePrefs } from '../prefsStore'
import type { BoardStore } from './boardStore'
import { describeSpot } from './describe'
import type { TileSpot } from './layout'
import { PLAYER_COLORS } from './models'
import type { Territory, TileMark } from './WorldScene'
import { WorldScene } from './WorldScene'
import { addTileFinder, getGeneralDrop, hoverTile, showTargets, subscribeGeneralDrop, tileAt } from '../workerDrag'
import type { TileTarget } from '../workerDrag'
import { tokenDock } from '../tokenDock'
import { createPortal } from 'react-dom'
import { generalTokenImage } from './workerToken'
import { civEmblem } from '../civEmblems'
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
    w.onWorkerRemove = (playerId, fromTile) => {
      const a = latest.current
      if (a && a.player.id === playerId) a.onWorkerRemove?.(fromTile)
    }
    sceneRef.current = w
    // 일꾼 토큰을 지도 위 타일에 끌어 놓을 수 있게 한다
    const off = addTileFinder({
      at: (x, y) => {
        const s = w.tileAt(x, y)
        // 도시 타일도 돌려준다 (장군은 도시를 공격할 수 있다. 일꾼은 받는 쪽에서 도시 타일을 거른다)
        return s ? { playerId: s.playerId, cityId: s.cityId, tileId: s.tile.card.id } : null
      },
      hover: (t) => w.dropHover(t?.playerId ?? null, t?.tileId ?? null),
      targets: (l, c) => w.showTargets(l, c),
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
      const { placed, generalPlaced, isDisabled, selectable, selectedTile, onTileClick, blinkPick } = active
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
            return selectable(cityId, tileId) ? (blinkPick ? 'blink' : 'selectable') : 'disabled'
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
    // 실제로 장면에 그린 타일만 본 것으로 적는다 (패널의 판이 아직 옛 상태를 넘겨주는 사이에 새 타일을 먼저 적어 버리면 떨어지는 효과가 빠진다)
    for (const t of territories) {
      const k = `${gameKey}:${t.player.id}`
      seenTiles.set(k, new Set([...(seenTiles.get(k) ?? []), ...t.player.cities.flatMap((c) => c.tiles.map((x) => x.card.id))]))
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
      {(() => {
        // 내 선전포고 차례: 일꾼 토큰 자리(화면 오른쪽 아래)에 장군 토큰을 세운다 (사용자 요청). 목표 상대의 판을 보고 있어도 나는 차례 주인
        const owner = game.players[focusId]
        const declaring = !!owner && game.phase === 'declare' && game.order[game.turnIdx] === owner.id
        const me = declaring ? owner : (active?.player ?? owner)
        const other = viewing !== null ? game.players[viewing] : declaring ? me : undefined
        return other && <MyGenerals me={me} other={other} declaring={declaring} />
      })()}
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
            {/* 나라 이름·도시 기호 대신 나라 기호 (사용자 요청) */}
            {civEmblem(p.civId) ? <img className="city3d-emblem" src={civEmblem(p.civId)} alt={civById(p.civId).name} title={civById(p.civId).name} draggable={false} /> : <b>{civById(p.civId).name}</b>}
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
function MyGenerals({ me, other, declaring = false }: { me: Player | undefined; other: Player | undefined; declaring?: boolean }) {
  const color = me ? PLAYER_COLORS[me.id % PLAYER_COLORS.length] : '#888'
  const [url, setUrl] = useState<string | null>(null)
  // 선전포고 차례에는 남은 장군(일꾼으로 쓴 장군 제외)을 내 영토에도 세운다
  const count = me ? (declaring ? me.generals - me.generalWorkers : me.generals) : 0
  // 선전포고 차례: 장군 토큰을 끌어 목표 타일에 놓는다 (집으면 목표 테두리가 켜짐)
  const gd = useSyncExternalStore(subscribeGeneralDrop, getGeneralDrop)
  const live = declaring && !!gd
  const [drag, setDrag] = useState<{ x: number; y: number; pointerId: number } | null>(null)
  const same = (a: TileTarget, b: TileTarget) => a.playerId === b.playerId && a.tileId === b.tileId
  const hit = (x: number, y: number) => {
    const t = tileAt(x, y)
    return t && gd?.targets.find((g) => same(g, t))
  }
  const start = (e: React.PointerEvent) => {
    if (!live || e.button !== 0) return
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    setDrag({ x: e.clientX, y: e.clientY, pointerId: e.pointerId })
    showTargets(gd!.targets)
  }
  const move = (e: React.PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return
    setDrag({ ...drag, x: e.clientX, y: e.clientY })
    hoverTile(hit(e.clientX, e.clientY) ?? null)
  }
  const end = (e: React.PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return
    const t = hit(e.clientX, e.clientY)
    hoverTile(null)
    showTargets(null)
    setDrag(null)
    if (t) gd?.drop(t)
  }
  const cancel = () => {
    hoverTile(null)
    showTargets(null)
    setDrag(null)
  }
  const show = !!me && !!other && (other.id !== me.id || declaring) && other.cities.length > 0 && count > 0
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
  return createPortal(
    <div className="worker-tray floating generals">
      <section className="tray-city general-group">
        <div className="tray-head" title="내가 가진 위대한 장군 (선전포고에 씁니다)">
          <Icon name="general" size={18} /> 내 장군 <b>{count}</b>
        </div>
        <div className="tray-tokens">
          {Array.from({ length: count }, (_, i) => {
            const img = url ? <img className="worker3d general3d" src={url} width={62} height={62} alt="" draggable={false} /> : <Icon name="general" size={36} />
            return live ? (
              <button key={i} className="token free general-token" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={cancel} title="끌어서 선전포고할 타일에 놓으세요">
                {img}
              </button>
            ) : (
              <span key={i}>{img}</span>
            )
          })}
        </div>
        {drag && url && createPortal(<div className="token-ghost general-ghost" style={{ left: drag.x, top: drag.y }}><img src={url} width={72} height={72} alt="" /></div>, document.body)}
      </section>
    </div>,
    tokenDock(),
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
