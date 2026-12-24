import { CityTag } from '../icons'
import { Overlay } from '../Overlay'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { usePrefs } from '../prefsStore'
import type { Placement } from '../../engine'
import { apply, civById, computeYields, declarationTargets, happiness, totalWorkers, RuleError } from '../../engine'
import { convertFood, getPlan, planKey, setPlan } from '../planStore'
import type { TurnPlan } from '../planStore'
import { growthOf } from '../growth'
import { Board } from '../Board'
import { TileView } from '../TileView'
import { RecallBox } from './RecallBox'
import { deckSize } from '../gameInfo'
import type { PanelProps } from './types'
import { useTurnNext } from '../turnNav'
import { ConfirmButton } from '../ConfirmButton'
import { Help } from '../prefs'
import { WorkerTray } from '../WorkerTray'
import { useRightUndo } from '../rightUndo'
import { Forecast } from '../Forecast'
import { ScoutSlot } from '../ScoutSlot'
import type { TrayPlace } from '../WorkerTray'

/**
 * 지난 차례 배치 중 지금도 유효한 것을 그대로 올려 둔다.
 *  - 일꾼: 내 도시의 타일(도시 타일 제외)이고 상대에게 빼앗기지 않았으며, 도시별 일꾼 수와 묶인 일꾼 수를 넘지 않는 만큼
 *  - 스웨덴의 장군: 같은 조건의 타일, 가진 장군 수만큼
 *  - 몽골의 상대 타일 일꾼: 내 장군이 아직 올라가 있는 타일
 */
function rememberedPlacement(game: PanelProps['game'], player: PanelProps['player'], plan?: TurnPlan | null): { placed: Set<number>; generals: Set<number>; enemy: Placement[] } {
  const placed = new Set<number>()
  const generals = new Set<number>()
  const enemy: Placement[] = []
  let want = 0
  // 미리 해 둔 계획이 있으면 지난 배치 대신 그 배치를 쓴다 (정찰 예약이 있으면 그 도시 일꾼 1개를 비워 둔다)
  const planScout = plan && plan.scoutCity !== null && !(player.held || player.scouting) ? plan.scoutCity : null
  let free = Math.max(0, totalWorkers(player) - player.busyWorkers - (player.held || player.scouting ? 1 : 0) - (planScout !== null ? 1 : 0))
  let generalsLeft = player.civId === 'sweden' ? player.generals : 0
  for (const c of player.cities) {
    let room = c.workers - ((player.scouting || player.held) && player.scoutCity === c.id ? 1 : 0) - (planScout === c.id ? 1 : 0) // 정찰에 쓴 이 도시의 일꾼
    // 몽골: 내 장군이 올라간 상대 타일
    for (const e of c.lastEnemyPlaced ?? []) {
      want++
      const owner = game.players[e.playerId]
      const t = owner?.cities.find((x) => x.id === e.cityId)?.tiles.find((x) => x.card.id === e.tileId)
      if (!t || t.role === 'city' || t.occupiedBy !== player.id || room <= 0 || free <= 0) continue
      enemy.push({ cityId: c.id, tileId: e.tileId, enemy: { playerId: e.playerId, cityId: e.cityId } })
      room--
      free--
    }
    for (const id of plan ? plan.placed.filter((x) => c.tiles.some((t) => t.card.id === x)) : (c.lastPlaced ?? [])) {
      want++
      const t = c.tiles.find((x) => x.card.id === id)
      if (!t || t.role === 'city' || (t.occupiedBy !== undefined && t.occupiedBy !== player.id)) continue
      if (room <= 0 || free <= 0) continue
      placed.add(id)
      room--
      free--
    }
    // 스웨덴: 장군은 일꾼과 따로(가진 장군 수만큼)
    for (const id of plan ? plan.generals.filter((x) => c.tiles.some((t) => t.card.id === x)) : (c.lastGeneralPlaced ?? [])) {
      want++
      const t = c.tiles.find((x) => x.card.id === id)
      if (!t || t.role === 'city' || (t.occupiedBy !== undefined && t.occupiedBy !== player.id) || placed.has(id) || generalsLeft <= 0) continue
      generals.add(id)
      generalsLeft--
    }
  }
  return { placed, generals, enemy }
}

/** 일꾼 배치 단계: 타일을 눌러 일꾼을 올리고, 산출 미리보기를 보고 확정한다. */
export function PlacePanel({ game, player, dispatch, plan: planMode = false }: PanelProps & { plan?: boolean }) {
  // planMode: 남의 차례에 내 다음 차례를 미리 준비한다 (배치·정찰 예약·식량→과학을 저장해 두고 차례가 오면 이어 감)
  const pkey = planKey(game, player.id)
  // 미리 해 둔 계획(아직 쓰지 않은 것)이 있으면 그 배치를, 없으면 지난 차례의 배치를 올려 둔다. 타일을 빼앗겼거나 일꾼이 줄었으면 그만큼만 돌아온다.
  const [stored] = useState(() => {
    const p = getPlan(pkey, game.round)
    if (!planMode) return p && (p.usedRound === undefined || p.usedRound === game.round) ? p : null
    if (p && p.usedRound === undefined) return p
    // 처음 미리 준비할 때는 이번 차례에 올린 배치에서 시작한다
    return { placed: player.cities.flatMap((c) => c.placed), generals: player.cities.flatMap((c) => c.generalPlaced ?? []), scoutCity: null, foodBy: {}, ready: false, round: game.round }
  })
  const [initial] = useState(() => rememberedPlacement(game, player, stored))
  const [foodBy, setFoodBy] = useState<Record<number, number>>(() => stored?.foodBy ?? {})
  const canFood = player.techs.includes('writing')
  const floating = usePrefs().prefs.view3d
  const [planScoutCity, setPlanScoutCity] = useState<number | null>(() => (planMode ? (stored?.scoutCity ?? null) : null))
  const [ready, setReady] = useState(() => !!stored?.ready)
  const [placed, setPlaced] = useState<Set<number>>(initial.placed)
  const [generals, setGenerals] = useState<Set<number>>(initial.generals)
  const [enemy, setEnemy] = useState<Placement[]>(initial.enemy)
  const [mode, setMode] = useState<'worker' | 'general'>('worker')
  // 우클릭으로 직전에 올리거나 내린 것을 취소한다
  const [past, setPast] = useState<{ placed: Set<number>; generals: Set<number>; enemy: Placement[] }[]>([])
  const save = () => setPast([...past, { placed, generals, enemy }])
  useRightUndo(() => {
    if (!past.length) return false
    const last = past[past.length - 1]
    setPlaced(last.placed)
    setGenerals(last.generals)
    setEnemy(last.enemy)
    setPast(past.slice(0, -1))
    return true
  })
  // 몽골: 일꾼을 올리려고 누른 점령 타일 (어느 도시의 일꾼을 쓸지 묻는 창)
  const [askEnemy, setAskEnemy] = useState<{ playerId: number; cityId: number; tileId: number } | null>(null)
  const civ = civById(player.civId)

  const cityOf = (tileId: number) => player.cities.find((c) => c.tiles.some((t) => t.card.id === tileId))!
  // 미리 준비 중 정찰 예약: 그 도시 일꾼 1개를 비워 둔다
  const planScout = planMode && planScoutCity !== null && !(player.scouting || player.held) ? planScoutCity : null
  const reserved = player.busyWorkers + (player.held ? 1 : player.scouting ? 1 : 0) + (planScout !== null ? 1 : 0)
  const used = placed.size + enemy.length
  const total = totalWorkers(player)
  // 도시별로 타일에 올릴 수 있는 일꾼: 정찰(맡아둔 타일)에 그 도시 일꾼을 썼으면 1 적다
  const cap = (c: { id: number; workers: number }) => c.workers - (((player.scouting || player.held) && player.scoutCity === c.id) || planScout === c.id ? 1 : 0)
  const onCityOf = (cityId: number) => [...placed].filter((id) => cityOf(id).id === cityId).length + enemy.filter((e) => e.cityId === cityId).length

  const placements: Placement[] = useMemo(
    () => [
      ...[...placed].map((tileId) => ({ cityId: cityOf(tileId).id, tileId })),
      ...[...generals].map((tileId) => ({ cityId: cityOf(tileId).id, tileId, general: true })),
      ...enemy,
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [placed, generals, enemy],
  )

  const preview = useMemo(() => {
    if (planMode) {
      // 남의 차례: 엔진 행동 없이 내 도시에 이 배치를 올렸을 때의 산출만 계산한다
      const q = structuredClone(player)
      for (const c of q.cities) {
        const has = (id: number) => c.tiles.some((t) => t.card.id === id)
        c.placed = [...placed].filter(has)
        c.generalPlaced = [...generals].filter(has)
        c.enemyPlaced = []
      }
      return { ok: true as const, y: computeYields(q), skip: false }
    }
    try {
      const turn = apply(game, { type: 'placeWorkers', placements }).players[player.id].turn!
      return { ok: true as const, y: turn.yields, skip: !!turn.skipFoodSettle }
    } catch (e) {
      return { ok: false as const, msg: e instanceof RuleError ? e.message : String(e) }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, placements, player.id, planMode])

  const toggle = (cityId: number, tileId: number) => {
    const city = player.cities.find((c) => c.id === cityId)!
    if (mode === 'general') {
      const next = new Set(generals)
      if (next.has(tileId)) next.delete(tileId)
      else if (next.size < player.generals && !placed.has(tileId)) next.add(tileId)
      save()
      setGenerals(next)
      return
    }
    const next = new Set(placed)
    if (next.has(tileId)) next.delete(tileId)
    else {
      if (onCityOf(cityId) < cap(city) && used + reserved < total && !generals.has(tileId)) next.add(tileId)
    }
    if (next.size !== placed.size) save()
    setPlaced(next)
  }

  // 정찰 칸에 일꾼을 놓아 정찰하면 본 타일을 바로 맡아둔다 (나침반으로 2장을 봤으면 정찰 칸에서 고른다)
  const autoHold = useRef(false)
  useEffect(() => {
    if (!autoHold.current || !player.scouting || player.held) return
    if (player.scoutedExtra) {
      autoHold.current = false
      return
    }
    if (player.scouted) {
      autoHold.current = false
      dispatch({ type: 'holdScouted', tileId: player.scouted.id })
    }
  }, [player.scouting, player.held, player.scouted, player.scoutedExtra, dispatch])

  // 미리 준비: 바꿀 때마다 저장해 둔다 (차례가 오면 이 배치·정찰 예약·식량→과학으로 시작)
  useEffect(() => {
    if (!planMode) return
    setPlan(pkey, { placed: [...placed], generals: [...generals], scoutCity: planScoutCity, foodBy, ready, round: game.round })
  }, [planMode, pkey, game.round, placed, generals, planScoutCity, foodBy, ready])

  // 내 차례 시작: 미리 정찰을 예약해 뒀으면 바로 정찰하고, 미리 확정해 뒀으면 배치 확정까지 해서 기술 연구부터 시작한다
  // (같은 상태에서 두 번 보내지 않는다: 개발 모드에서 효과가 두 번 돌아도 한 번만)
  const autoRun = useRef(!planMode && !!stored && stored.usedRound === undefined)
  useEffect(() => {
    if (!planMode && stored && stored.usedRound === undefined) setPlan(pkey, { ...stored, usedRound: game.round })
  }, [planMode, stored, pkey, game.round])
  const autoSent = useRef<unknown>(null)
  useEffect(() => {
    if (!autoRun.current || !stored || autoSent.current === game) return
    if (stored.scoutCity !== null && canScout.ok && !player.held && !player.scouting) {
      autoSent.current = game
      autoHold.current = true
      dispatch({ type: 'scout', ...(player.cities.length > 1 ? { cityId: stored.scoutCity } : {}) })
      return
    }
    if (!stored.ready || player.scoutedExtra) {
      autoRun.current = false // 미리 확정하지 않았거나, 나침반으로 2장 중 맡아둘 1장을 직접 고른다
      return
    }
    if (player.scouting && !player.held) return // 맡아두기를 기다린다
    autoRun.current = false
    autoSent.current = game
    if (preview.ok) dispatch({ type: 'placeWorkers', placements })
  })

  /** 3D 지도에서 올린 일꾼을 다른 타일로 끌어 옮긴다 (옮긴 일꾼은 가장 나중에 올린 일꾼이 된다) */
  const moveWorker = (fromTile: number, toCityId: number, toTile: number) => {
    if (!placed.has(fromTile) || placed.has(toTile) || generals.has(toTile)) return
    const to = player.cities.find((c) => c.id === toCityId)
    const tile = to?.tiles.find((x) => x.card.id === toTile)
    if (!to || !tile || tile.role === 'city') return
    if (tile.occupiedBy !== undefined && tile.occupiedBy !== player.id) return
    // 다른 도시로 옮기면 그 도시의 일꾼 한도를 본다
    if (cityOf(fromTile).id !== toCityId && onCityOf(toCityId) >= cap(to)) return
    save()
    setPlaced(new Set([...[...placed].filter((id) => id !== fromTile), toTile]))
  }

  /** 3D 지도에서 올린 일꾼을 허공으로 끌어 빼면 그 일꾼을 내린다 (사용자 요청) */
  const removeWorker = (fromTile: number) => {
    if (!placed.has(fromTile)) return
    save()
    setPlaced(new Set([...placed].filter((id) => id !== fromTile)))
  }

  // 일꾼 토큰 모음(화면 한쪽): 토큰을 끌어 타일에 놓거나, 올린 토큰을 눌러 가장 나중에 올린 일꾼부터 내린다
  const tray: TrayPlace = {
    free: (cityId) => {
      const c = player.cities.find((x) => x.id === cityId)!
      return Math.max(0, Math.min(cap(c) - onCityOf(cityId), total - reserved - used))
    },
    onTiles: onCityOf,
    targets: (cityId) =>
      (player.cities.find((c) => c.id === cityId)?.tiles ?? [])
        .filter((x) => x.role !== 'city' && !placed.has(x.card.id) && !generals.has(x.card.id) && (x.occupiedBy === undefined || x.occupiedBy === player.id))
        .map((x) => ({ playerId: player.id, cityId, tileId: x.card.id })),
    drop: (cityId, t) => {
      const tile = player.cities.find((c) => c.id === cityId)?.tiles.find((x) => x.card.id === t.tileId)
      if (!tile || tile.role === 'city' || placed.has(t.tileId) || generals.has(t.tileId)) return
      if (tile.occupiedBy !== undefined && tile.occupiedBy !== player.id) return
      const city = player.cities.find((c) => c.id === cityId)!
      if (onCityOf(cityId) < cap(city) && used + reserved < total) {
        save()
        setPlaced(new Set([...placed, t.tileId]))
      }
    },
    recall: (cityId) => {
      const last = [...placed].reverse().find((id) => cityOf(id).id === cityId)
      if (last !== undefined) {
        save()
        setPlaced(new Set([...placed].filter((id) => id !== last)))
      } else {
        const e = [...enemy].reverse().find((x) => x.cityId === cityId)
        if (e) {
          save()
          setEnemy(enemy.filter((x) => x !== e))
        }
      }
    },
    scout: (cityId) => {
      if (!canScout.ok) return
      if (planMode) {
        setPlanScoutCity(cityId)
        return
      }
      autoHold.current = true // 정찰한 타일은 기본으로 맡아둔다 (사용자 결정. 나침반이면 2장 중 고른다)
      dispatch({ type: 'scout', ...(player.cities.length > 1 ? { cityId } : {}) })
    },
    scoutCity: player.scoutCity ?? undefined,
  }

  // 놀고 있는 일꾼이 있는데 빈 타일도 있으면 확정 전에 한 번 묻는다
  const freeTiles = player.cities.reduce(
    (n, c) =>
      n +
      Math.min(
        cap(c) - onCityOf(c.id),
        c.tiles.filter((t) => t.role !== 'city' && !placed.has(t.card.id) && !generals.has(t.card.id) && (t.occupiedBy === undefined || t.occupiedBy === player.id)).length,
      ),
    0,
  )
  const idle = Math.min(total - reserved - used, Math.max(0, freeTiles))
  const left = total - reserved - used
  // 선전포고(내정 5단계)에는 타일에 올리지 않은 일꾼 1개가 필요하다. 일꾼을 다 올리면 그 단계가 열리지 않는다.
  // 스웨덴: 이번에 타일에 올리려는 장군은 선전포고에 쓸 수 없다
  const freeGenerals = player.generals - generals.size
  const targets = declarationTargets(game, player).filter((t) => t.kind === 'retake' || freeGenerals >= 1)
  const canWar = targets.length > 0
  const retakeOnly = canWar && targets.every((t) => t.kind === 'retake')
  const warHint = !canWar
    ? null
    : left >= 1
      ? `${retakeOnly ? '탈환 ' : ''}선전포고하려면 타일에 올리지 않은 일꾼 1개를 남겨 두세요 (지금 남는 일꾼 ${left}${retakeOnly ? '' : `, 장군 ${freeGenerals}`}).`
      : `일꾼을 모두 올리면 이번 차례에는 선전포고할 수 없습니다. ${retakeOnly ? '탈환 ' : ''}선전포고하려면 일꾼 1개를 남기세요.`
  const idleWarn =
    idle <= 0
      ? null
      : canWar && left === 1
        ? null // 선전포고용으로 1개 남긴 것으로 본다
        : `일꾼 ${idle}개가 놀고 있습니다${canWar ? ' (선전포고에는 1개면 충분)' : ''}. 빈 타일에 올리지 않으면 산출이 없습니다.`
  // 이 배치로는 성장하지 못하거나 기근인데, 이 도시 일꾼을 식량이 많은 타일로 옮기면 성장하거나 기근을 피할 수 있으면 확정 전에 묻는다 (사용자 요청)
  const growthWarn = useMemo(() => {
    if (planMode || !preview.ok || preview.skip) return null
    const happy = happiness(player)
    const liberty = player.policy === 'liberty'
    const foodOf = (pl: Placement[], cityId: number): number | null => {
      try {
        return apply(game, { type: 'placeWorkers', placements: pl }).players[player.id].turn!.yields.cities.find((y) => y.cityId === cityId)?.food ?? 0
      } catch {
        return null
      }
    }
    let grow = false
    let famine = false
    for (const c of player.cities) {
      const now = preview.y.cities.find((y) => y.cityId === c.id)?.food ?? 0
      const g = growthOf({ food: now, workers: c.workers, total, cap: happy, liberty, skip: false })
      if (g.state !== 'keep' && g.state !== 'famine') continue
      if (g.state === 'keep' && total >= happy) continue
      // 이 도시의 일반 일꾼만 빼고 다시 놓아 본다 (장군·몽골의 상대 타일 일꾼은 그대로)
      const others = placements.filter((p) => p.cityId !== c.id || p.general || p.enemy)
      const base = foodOf(others, c.id)
      if (base === null) continue
      const mine = placements.length - others.length
      const k = Math.min(cap(c) - enemy.filter((e) => e.cityId === c.id).length, mine + Math.max(0, idle))
      const gains = c.tiles
        .filter((t) => t.role !== 'city' && (t.occupiedBy === undefined || t.occupiedBy === player.id) && !generals.has(t.card.id))
        .map((t) => (foodOf([...others, { cityId: c.id, tileId: t.card.id }], c.id) ?? base) - base)
        .sort((a, b) => b - a)
      const best = base + gains.slice(0, Math.max(0, k)).reduce((a, b) => a + b, 0)
      if (g.state === 'famine' && best >= c.workers) famine = true
      else if (g.state === 'keep' && best >= c.workers * 2) grow = true
    }
    return famine ? '인구 감소를 피할 수 있는 배치가 있습니다! 정말 이렇게 배치하시겠습니까?' : grow ? '인구 성장이 가능한 배치가 있습니다! 정말 이렇게 배치하시겠습니까?' : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, placements, game, player, idle])
  const confirmWarn = [growthWarn, idleWarn].filter(Boolean).join(' ') || null
  // 3D 화면 오른쪽 아래 "다음" 화살표: 배치 확정
  useTurnNext({ label: '배치 확정', warn: confirmWarn, disabled: planMode || !preview.ok, ready: idle === 0, run: () => dispatch({ type: 'placeWorkers', placements }) })
  const canScout =
    planMode && (player.held || player.scouting)
      ? { ok: false, why: '정찰 칸에 일꾼이 있습니다' }
      : planMode && planScoutCity !== null
        ? { ok: false, why: '정찰을 예약했습니다' }
    : deckSize(game) === 0
      ? { ok: false, why: '타일 덱이 비어 정찰할 수 없습니다' }
      : player.scoutedRound === game.round && !planMode
        ? { ok: false, why: '정찰은 한 차례에 1장만 볼 수 있습니다 (이번 차례에 이미 봤습니다)' }
      : left < 1
        ? { ok: false, why: '정찰하려면 올린 일꾼을 1개 내리세요' }
        : { ok: true, cities: player.cities.length > 1 ? player.cities.map((c) => ({ id: c.id, free: Math.min(left, cap(c) - onCityOf(c.id)) })) : undefined }

  // 몽골: 내 장군이 올라간 상대 타일
  const enemyTiles =
    civ.id === 'mongolia'
      ? game.players.flatMap((o) =>
          o.cities.flatMap((c) => c.tiles.filter((t) => t.occupiedBy === player.id && t.role !== 'city').map((t) => ({ o, c, t }))),
        )
      : []

  // 몽골: 점령 타일을 누르면 어느 도시의 일꾼을 쓸지 묻고, 이미 일꾼이 있으면 내린다 (장군이 다시 보인다)
  const freeIn = (cityId: number) => {
    const c = player.cities.find((x) => x.id === cityId)!
    return Math.min(cap(c) - onCityOf(cityId), total - reserved - used)
  }
  const clickEnemy = (src: { playerId: number; cityId: number; tileId: number }) => {
    if (enemy.some((e) => e.tileId === src.tileId)) {
      save()
      setEnemy(enemy.filter((e) => e.tileId !== src.tileId))
    }
    else setAskEnemy(src)
  }
  const putEnemy = (src: { playerId: number; cityId: number; tileId: number }, cityId: number) => {
    setAskEnemy(null)
    if (freeIn(cityId) <= 0) return
    save()
    setEnemy([...enemy, { cityId, tileId: src.tileId, enemy: { playerId: src.playerId, cityId: src.cityId } }])
  }

  // 미리 준비: "예상" 창은 식량→과학까지 반영한 지금 정한 대로
  const shownY = preview.ok ? (planMode && canFood ? convertFood(preview.y, foodBy) : preview.y) : null
  const planScoutBox = planMode && (
    <div className={`scout-slot${floating ? ' floating' : ''}${canScout.ok ? '' : ' off'}`} {...(canScout.ok ? { 'data-drop-scout': '' } : {})}>
      <div className="scout-slot-title">🔭 정찰</div>
      {planScoutCity !== null ? (
        <>
          <small>
            {player.cities.length > 1 ? <><CityTag id={planScoutCity} /> 도시 {planScoutCity + 1}의 </> : ''}일꾼 1개로 내 차례가 오자마자 정찰합니다
          </small>
          <button onClick={() => setPlanScoutCity(null)}>예약 취소</button>
        </>
      ) : (
        <small>{canScout.ok ? '일꾼을 끌어 놓으면 내 차례가 오자마자 정찰합니다' : canScout.why}</small>
      )}
    </div>
  )
  // 3D 화면 내 차례: 왼쪽 위 명령 블록을 두지 않는다 (사용자 요청). 배치 확정은 오른쪽 아래 "다음", 정찰 칸·예상 창·일꾼 토큰은 화면에 따로 뜬다
  const bare = floating && !planMode
  const body = (
      <>
        {!bare && <h3>{planMode ? '🗓 다음 차례 미리 준비' : '일꾼 배치'}</h3>}
        {planMode && (
          <p className="plan-note">
            다른 문명의 차례 동안 다음 차례의 일꾼 배치·정찰·식량→과학을 정해 둡니다. 내 차례가 오면 그대로 이어지고, 그때 다시 바꿀 수 있습니다.
          </p>
        )}
        {!bare && <div className="worker-summary">
          <span className={`chip total${total - reserved - used > 0 ? ' warn' : ''}`}>
            전체 일꾼 <b>{total}</b> · 미배치 <b>{Math.max(0, total - reserved - used)}</b>
          </span>
          {player.cities.length > 1 && player.cities.map((c) => {
            return (
              <span key={c.id} className="chip">
                <CityTag id={c.id} /> 일꾼 {c.workers} · 미배치 {Math.max(0, cap(c) - onCityOf(c.id))}
                {(player.scouting || player.held) && player.scoutCity === c.id ? ' · 정찰 1' : ''}
              </span>
            )
          })}
          <button
            onClick={() => {
              save()
              setPlaced(new Set())
              setGenerals(new Set())
              setEnemy([])
            }}
            disabled={placed.size + generals.size + enemy.length === 0}
          >
            모두 내리기
          </button>
          <button
            onClick={() => {
              save()
              setPlaced(new Set(initial.placed))
              setGenerals(new Set(initial.generals))
              setEnemy(initial.enemy)
            }}
          >
            지난 배치로
          </button>
        </div>}
        {!bare && <Help>타일을 눌러 일꾼을 올립니다. 도시 타일은 일꾼 없이도 항상 산출합니다.</Help>}
        {civ.id === 'sweden' && (
          <p>
            배치 모드:{' '}
            <label>
              <input type="radio" checked={mode === 'worker'} onChange={() => setMode('worker')} /> 일꾼
            </label>{' '}
            <label>
              <input type="radio" checked={mode === 'general'} onChange={() => setMode('general')} /> 위대한 장군 (스웨덴, 보유 {player.generals})
            </label>
          </p>
        )}
        {planMode ? (floating ? createPortal(planScoutBox, document.body) : planScoutBox) : <ScoutSlot
          player={player}
          round={game.round}
          canScout={canScout}
          compass={player.techs.includes('compass')}
          onHold={(tileId) => dispatch({ type: 'holdScouted', tileId })}
          onRelease={() => dispatch({ type: 'releaseHeld' })}
        />}
        {!planMode && <RecallBox game={game} player={player} dispatch={dispatch} />}
        {planMode && canFood && preview.ok && (
          <div className="plan-food">
            {preview.y.cities.map((c) => (
              <label key={c.cityId}>
                {player.cities.length > 1 && <CityTag id={c.cityId} />} 식량→과학{' '}
                <input type="range" min={0} max={c.food} value={Math.min(c.food, foodBy[c.cityId] ?? 0)} onChange={(e) => setFoodBy({ ...foodBy, [c.cityId]: Number(e.target.value) })} />{' '}
                <b>{Math.min(c.food, foodBy[c.cityId] ?? 0)}</b>
              </label>
            ))}
          </div>
        )}
        {warHint && !bare && <p className="war-hint">⚔ {warHint}</p>}
        {bare ? shownY && <Forecast y={shownY} player={player} skip={preview.ok && preview.skip} corner /> : <div className="row place-confirm">
          {shownY ? <Forecast y={shownY} player={player} skip={preview.ok && preview.skip} /> : <span className="error">{preview.ok ? '' : preview.msg}</span>}
          {planMode ? (
            <button className={`confirm-btn${ready ? ' primary' : ''}`} onClick={() => setReady(!ready)} title="켜 두면 내 차례가 오자마자 정찰·배치 확정까지 하고 기술 연구부터 시작합니다">
              {ready ? '✅ 미리 확정됨 (연구부터 시작)' : '미리 확정하기'}
            </button>
          ) : <ConfirmButton className="primary confirm-btn" hotkey disabled={!preview.ok} warn={confirmWarn} onClick={() => dispatch({ type: 'placeWorkers', placements })}>
            배치 확정
          </ConfirmButton>}
        </div>}
      </>
  )
  return (
    <>
      {bare ? body : <div className="panel">{body}</div>}
      <Board
        game={game}
        player={player}
        placed={placed}
        generalPlaced={generals}
        onTileClick={toggle}
        onWorkerMove={moveWorker}
        onWorkerRemove={removeWorker}
        isDisabled={(_, tileId) => {
          const t = player.cities.flatMap((c) => c.tiles).find((x) => x.card.id === tileId)
          return !!t && t.occupiedBy !== undefined && t.occupiedBy !== player.id
        }}
      />
      {!planMode && enemyTiles.length > 0 && (
        <section className="panel enemy-tiles">
          <h3>점령 중인 상대 타일</h3>
          <Help>내 장군이 올라간 상대 타일입니다. 누르면 어느 도시의 일꾼을 쓸지 고릅니다. 다시 누르면 내립니다.</Help>
          <div className="row">
            {enemyTiles.map(({ o, c, t }) => {
              const on = enemy.find((e) => e.tileId === t.card.id)
              const src = { playerId: o.id, cityId: c.id, tileId: t.card.id }
              return (
                <div key={t.card.id} className="enemy-tile">
                  <TileView card={t.card} player={player} badge={{ worker: !!on, occupiedBy: civ.name }} selected={!!on} onClick={() => clickEnemy(src)} hint={`${civById(o.civId).name}의 ${t.card.terrains.join('·')} 타일`} />
                  <small className="cell-label">
                    {civById(o.civId).name}
                    {on ? <> · <CityTag id={on.cityId} /> 일꾼</> : ''}
                  </small>
                </div>
              )
            })}
          </div>
        </section>
      )}
      {/* 일꾼 토큰 모음: 화면 아래쪽에 붙어 있다 (판을 내려 봐도 따라온다) */}
      <WorkerTray player={player} yields={shownY ?? player.turn?.yields ?? null} place={tray} />
      {askEnemy && (
        <Overlay>
        <div className="modal-backdrop" onClick={() => setAskEnemy(null)} role="dialog" aria-modal="true" aria-label="일꾼을 쓸 도시">
          <div className="zoom pick-city" onClick={(e) => e.stopPropagation()}>
            <b>어느 도시의 일꾼을 사용하시겠습니까?</b>
            <div className="row">
              {player.cities.map((c) => {
                const free = Math.max(0, freeIn(c.id))
                return (
                  <button key={c.id} className="primary" disabled={free <= 0} onClick={() => putEnemy(askEnemy, c.id)}>
                    <CityTag id={c.id} /> 도시 {c.id + 1} <small>(남은 일꾼 {free})</small>
                  </button>
                )
              })}
            </div>
            <button onClick={() => setAskEnemy(null)}>취소</button>
          </div>
        </div>
        </Overlay>
      )}
    </>
  )
}
