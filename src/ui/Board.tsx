import { Suspense, lazy, useContext, useEffect, useId, useState } from 'react'
import { CityTag } from './icons'
import { cityGrid } from './cityLayout'
import type { City, GameState, Player, Side } from '../engine'
import { civById } from '../engine'
import { TileView } from './TileView'
import { usePrefs } from './prefsStore'
import { WorldBoardCtx, boardHint } from './world3d/boardStore'
import type { TileBadge } from './TileView'

export interface BoardProps {
  game: GameState
  player: Player
  /** 일꾼 배치 단계에서 타일 클릭으로 토글 */
  placed?: Set<number>
  generalPlaced?: Set<number>
  onTileClick?: (cityId: number, tileId: number) => void
  /** 3D 지도에서 타일에 올린 일꾼 모형을 끌어 다른 타일로 옮길 때 */
  onWorkerMove?: (fromTile: number, toCityId: number, toTile: number) => void
  /** 3D 지도에서 올린 일꾼 모형을 허공으로 끌어 빼면 그 배치를 취소한다 */
  onWorkerRemove?: (fromTile: number) => void
  isDisabled?: (cityId: number, tileId: number) => boolean
  /** 있으면 이 함수가 true인 타일만 누를 수 있다 (도시 타일 포함). 선전포고 목표 고르기용 */
  selectable?: (cityId: number, tileId: number) => boolean
  selectedTile?: { cityId: number; tileId: number } | null
  /** 고를 수 있는 타일을 빨간 테두리로 깜빡인다 (탈환 선전포고: 빼앗긴 내 타일, 사용자 요청) */
  blinkPick?: boolean
  /** 도시 제목 옆에 붙일 글 (예: 사면 점령 2/4) */
  cityNote?: (city: City) => React.ReactNode
  /** 있으면 도시마다 타일을 끌어다 놓을 수 있다 (문화로 얻은 타일 붙이기) */
  onCityDrop?: (cityId: number) => void
}

// 3D 판은 three.js가 커서 켤 때만 불러온다
const Board3D = lazy(() => import('./world3d/Board3D').then((m) => ({ default: m.Board3D })))

/**
 * 영토 판: 설정에서 3D를 켜면 3D, 아니면 2D (둘은 같은 props로 같은 일을 한다).
 * 3D 전체 화면(WorldBoardCtx가 있음)에서는 직접 그리지 않고 props를 지도에 넘긴다
 */
export function Board(props: BoardProps) {
  const { prefs } = usePrefs()
  const world = useContext(WorldBoardCtx)
  const id = useId()
  useEffect(() => {
    world?.set(id, props)
  })
  useEffect(() => () => world?.remove(id), [world, id])
  if (world) {
    const hint = boardHint(props)
    return hint ? <p className="world-hint">{hint}</p> : null
  }
  if (!prefs.view3d) return <Board2D {...props} />
  return (
    <Suspense fallback={<Board2D {...props} />}>
      <Board3D {...props} />
    </Suspense>
  )
}

/** 도시를 가운데에 두고 위·아래·왼쪽·오른쪽 타일을 십자로 보여 준다. 나머지 타일은 아래에 나열한다. */
export function Board2D(props: BoardProps) {
  const { player } = props
  return (
    <div className="board">
      {player.cities.map((city) => (
        <CityBoard key={city.id} {...props} city={city} />
      ))}
    </div>
  )
}

function CityBoard({ game, player, city, placed, generalPlaced, onTileClick, isDisabled, selectable, selectedTile, cityNote, onCityDrop, blinkPick }: BoardProps & { city: City }) {
  const [over, setOver] = useState(false)
  const badgeOf = (t: City['tiles'][number]): TileBadge => ({
    city: t.role === 'city',
    // 상대가 점령한 타일에는 이 라운드에 올려 둔 일꾼이 기록상 남아 있어도 그리지 않는다: 전투에서 지자마자 점령한 장군이 보이게
    worker: placed ? placed.has(t.card.id) : t.occupiedBy === undefined && city.placed.includes(t.card.id),
    general: generalPlaced ? generalPlaced.has(t.card.id) : city.generalPlaced?.includes(t.card.id),
    occupiedBy: t.occupiedBy !== undefined ? civById(game.players[t.occupiedBy].civId).name : undefined,
    target: targetBy(t.card.id),
  })
  // 이 도시 타일을 노리는 선전포고 (탈환은 공격 측의 원래 타일)
  const targetBy = (tileId: number) => {
    const ds = game.declarations.filter((x) => (x.kind === 'retake' ? x.attackerId : x.defenderId) === player.id && x.cityId === city.id && x.tileId === tileId)
    return ds.length ? ds.map((d) => civById(game.players[d.attackerId].civId).name).join('·') : undefined
  }
  const render = (t: City['tiles'][number] | undefined, label?: string) => {
    if (!t) return <div className="tile empty">{label ? `${label} 비어 있음` : ''}</div>
    return (
      <TileView
        card={t.card}
        player={player}
        badge={badgeOf(t)}
        selected={selectable ? selectedTile?.cityId === city.id && selectedTile.tileId === t.card.id : badgeOf(t).worker}
        disabled={selectable ? !selectable(city.id, t.card.id) : t.role === 'city' || (isDisabled?.(city.id, t.card.id) ?? false)}
        selectableMark={selectable ? selectable(city.id, t.card.id) : undefined}
        blink={!!blinkPick && !!selectable?.(city.id, t.card.id) && !(selectedTile?.cityId === city.id && selectedTile.tileId === t.card.id)}
        onClick={onTileClick && (selectable ? selectable(city.id, t.card.id) : t.role !== 'city') ? () => onTileClick(city.id, t.card.id) : undefined}
      />
    )
  }
  // 이 도시에서 아직 타일에 올리지 않은 일꾼 (배치 중이면 지금 올린 것 기준)
  // 전통으로 버린, 이미 일한 일꾼은 타일에 남아 있어도 일꾼 수에서 빠졌으므로 세지 않는다
  const onTiles = placed ? city.tiles.filter((t) => placed.has(t.card.id)).length : city.placed.length + (city.enemyPlaced?.length ?? 0) - (player.turn?.retiredWorked?.[city.id] ?? 0)
  const unplaced = Math.max(0, city.workers - onTiles)
  const side = (s: Side) => city.tiles.find((t) => t.role === 'side' && t.side === s)
  const grid = cityGrid(city, side)
  return (
    <section
      className={`city${onCityDrop ? ' drop-zone' : ''}${over ? ' over' : ''}`}
      onDragOver={
        onCityDrop
          ? (e) => {
              e.preventDefault()
              setOver(true)
            }
          : undefined
      }
      onDragLeave={onCityDrop ? () => setOver(false) : undefined}
      onDrop={
        onCityDrop
          ? (e) => {
              e.preventDefault()
              setOver(false)
              onCityDrop(city.id)
            }
          : undefined
      }
    >
      <h3>
        <CityTag id={city.id} /> 일꾼 {city.workers}
        <small className={unplaced > 0 ? 'unplaced' : ''}> (미배치 {unplaced})</small>
        {cityNote && <small className="city-note"> {cityNote(city)}</small>}
      </h3>
      <div className="city-grid" style={{ gridTemplateColumns: `repeat(${grid.cols}, minmax(84px, 118px))` }}>
        {grid.cells.map((c) => (
          <div
            key={c.key}
            style={{ gridColumn: c.col, gridRow: c.row }}
            // 일꾼 토큰을 끌어 놓을 수 있는 타일 (workerDrag가 화면 좌표로 찾는다)
            {...(c.tile && c.tile.role !== 'city' ? { 'data-drop-tile': '', 'data-player': player.id, 'data-city': city.id, 'data-tile': c.tile.card.id } : {})}
          >
            {c.tile ? render(c.tile) : render(undefined, c.label)}
          </div>
        ))}
      </div>
    </section>
  )
}
