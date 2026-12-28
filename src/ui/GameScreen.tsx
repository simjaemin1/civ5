import { CityTag } from './icons'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Action, GameState } from '../engine'
import { RuleError, TURN_PHASES, actorOf, aiStep, apply, civById } from '../engine'
import { Board } from './Board'
import { CivEmblem } from './CivEmblem'
import { TechTreeButton } from './TechTreeButton'
import { CivPeek, HomeButton } from './CivInspector'
import { InfoTabs, LogPanel } from './InfoTabs'
import { SidePanel } from './SidePanel'
import { MyTurnBanner } from './MyTurnBanner'
import { usePrefs } from './prefsStore'
import { BoardStore, WorldBoardCtx } from './world3d/boardStore'
import { WorldBackdrop } from './world3d/WorldBackdrop'
import { useGameSounds } from './sounds'
import { autoSkipAction } from './autoSkip'
import type { Seat } from './SetupScreen'
import { ICON } from './format'
import { BattleReportModal } from './BattleReportModal'
import { BattlePanel } from './panels/BattlePanel'
import { DeclarePanel } from './panels/DeclarePanel'
import { PendingPanel } from './panels/PendingPanel'
import { ChoicesPanel } from './panels/ChoicesPanel'
import { CardDiscardPanel } from './panels/CardDiscardPanel'
import { DiscardPanel } from './panels/DiscardPanel'
import { ConfirmButton } from './ConfirmButton'
import { AtomicBombPanel } from './panels/AtomicBombPanel'
import { PlacePanel } from './panels/PlacePanel'
import { ProducePanel } from './panels/ProducePanel'
import { ResearchPanel } from './panels/ResearchPanel'
import { KeyTechNotice } from './KeyTechNotice'
import { TurnArrows } from './TurnArrows'
import { SetupPanel } from './panels/SetupPanel'
import { ScoutBox } from './panels/ScoutBox'
import { TilePlacer } from './panels/TilePlacer'
import { TurnSteps } from './TurnSteps'
import { useEnterHotkey, useTurnTitle } from './hooks'
import { revealsInfo, turnKey } from './gameInfo'
import { WorkerTray } from './WorkerTray'
import { useRightUndo } from './rightUndo'

const PHASE: Record<GameState['phase'], string> = {
  setup: '게임 준비',
  place: '① 일꾼 배치',
  research: '② 기술 연구',
  produce: '③ 생산',
  declare: '④ 식량 정산 → ⑤ 선전포고',
  battle: '정산: 전투',
  over: '게임 종료',
}
const WIN = { science: '과학 승리', culture: '문화 승리', conquest: '정복 승리' } as const

interface Props {
  initial: GameState
  seats: Seat[]
  onExit: () => void
}

export function GameScreen({ initial, seats, onExit }: Props) {
  const [game, setGame] = useState(initial)
  const [history, setHistory] = useState<GameState[]>([])
  // 되돌릴 수 없는 지점: 무작위 결과를 보여 준 행동 직전 상태들 (이 상태와 그 이전으로는 차례 안 되돌리기 불가)
  // 차례 순서에서 고른 문명의 시점 (지금 사람이 바뀌면 풀린다)
  const [peek, setPeek] = useState<{ id: number; self: number } | null>(null)
  // AI 차례 동안 사람 한 명이 다음 차례를 미리 준비하는 창 (일꾼 배치·정찰 예약·식량→과학)
  const [planOn, setPlanOn] = useState(false)
  const [locked, setLocked] = useState<ReadonlySet<GameState>>(() => new Set())
  const [error, setError] = useState('')
  const [revealed, setRevealed] = useState('')
  const [autoNote, setAutoNote] = useState('')
  const { prefs, set: setPrefs } = usePrefs()
  // 3D 전체 화면: 지도가 바탕이 되고 패널은 그 위에 뜬다. 패널 속 판은 지도로 넘어간다
  const world = prefs.view3d
  const worldStore = useMemo(() => new BoardStore(), [])
  const [mapOnly, setMapOnly] = useState(false)
  const speed = prefs.aiSpeed
  const [saveFailed, setSaveFailed] = useState(false)
  // 전투 결과 장면: 아직 확인하지 않은 가장 최근 전투가 있으면 띄운다 (되돌리기·불러오기로 줄어들면 다시 띄우지 않는다)
  // 한 번에 전투가 여러 개 끝나도 하나씩 차례로 보여 준다 (가장 오래된 것부터)
  const reports = game.battleReports ?? []
  const [seenBattle, setSeenBattle] = useState(() => (reports.length ? reports[reports.length - 1].seq : 0))
  // 되돌리기로 전투 전으로 돌아가면 다시 치를 전투가 같은 번호를 받으므로, 본 번호도 함께 되돌린다 (안 그러면 장면이 영영 안 뜬다)
  const lastSeq = reports.at(-1)?.seq ?? 0
  if (lastSeq < seenBattle) setSeenBattle(lastSeq)
  // 오른쪽 "지난 전투"에서 고른 전투를 다시 본다
  const [replaySeq, setReplaySeq] = useState<number | null>(null)
  const pendingReport = seats.some((s) => !s.ai) ? (reports.find((r) => r.seq > seenBattle) ?? reports.find((r) => r.seq === replaySeq) ?? null) : null

  const actor = actorOf(game)
  const actorSeat = seats[actor]
  const humans = seats.filter((s) => !s.ai).length
  const over = game.phase === 'over'
  const player = game.players[actor]
  // 핫시트에서 "나"는 지금 입력하는 사람. AI 차례에는 마지막으로 입력한 사람 기준으로 위협을 강조한다.
  const [lastHuman, setLastHuman] = useState(() => seats.findIndex((x) => !x.ai))
  if (!actorSeat.ai && lastHuman !== actor) setLastHuman(actor)
  const viewer = !actorSeat.ai || lastHuman < 0 ? actor : lastHuman
  useGameSounds(game, viewer)

  // 비공개 정보(손에 든 타일, 군사 카드)가 있으므로 사람 자리가 바뀌면 가림막을 보여 준다
  const curtainKey = `${actor}:${game.round}:${game.battle ? `${game.battle.decl.attackerId}-${game.battle.decl.defenderId}-${game.battle.step}` : game.phase === 'battle' ? 'b' : 't'}`
  const curtain = humans > 1 && !actorSeat.ai && !over && revealed !== curtainKey

  // 되돌린 직후에는 자동 넘기기를 멈춘다 (되돌리자마자 다시 넘어가지 않게)
  const autoPaused = useRef(false)
  const dispatch = useCallback(
    (a: Action) => {
      autoPaused.current = false
      setError('')
      try {
        const next = apply(game, a)
        setAutoNote('')
        setHistory((h) => [...h.slice(-99), game])
        if (revealsInfo(game, next)) setLocked((l) => new Set(l).add(game))
        setGame(next)
      } catch (e) {
        setError(e instanceof RuleError ? e.message : String(e))
      }
    },
    [game],
  )

  // AI 자리는 자동으로 진행한다
  useEffect(() => {
    if (over || !actorSeat.ai || pendingReport) return
    const t = setTimeout(() => {
      try {
        setGame((g) => aiStep(g).state)
      } catch (e) {
        setError(String(e))
      }
    }, speed)
    return () => clearTimeout(t)
  }, [game, over, actorSeat.ai, speed, pendingReport])

  // 자동 저장
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem('civ5-save-v1', JSON.stringify({ game, seats }))
        setSaveFailed(false)
      } catch {
        setSaveFailed(true) // 저장 공간이 없거나 막힌 환경: 이어하기가 안 된다고 알린다
      }
    }, 600)
    return () => clearTimeout(t)
  }, [game, seats])

  // 할 일 없는 단계 자동 넘기기 (설정)
  useEffect(() => {
    if (!prefs.autoSkip || autoPaused.current || over || actorSeat.ai || curtain || pendingReport) return
    const skip = autoSkipAction(game, player)
    if (!skip) return
    const t = setTimeout(() => {
      dispatch(skip.action)
      setAutoNote(skip.reason)
    }, 250)
    return () => clearTimeout(t)
  }, [game, prefs.autoSkip, over, actorSeat.ai, curtain, pendingReport, player, dispatch])

  useTurnTitle(over ? '게임 종료' : actorSeat.ai ? `${civById(player.civId).name} 진행 중…` : `▶ ${civById(player.civId).name} 차례`)
  useEnterHotkey()

  /** history[index] 상태로 돌아간다 (그 뒤 기록은 버린다) */
  const restore = (index: number, curtainAgain: boolean) => {
    autoPaused.current = true
    setGame(history[index])
    const kept = history.slice(0, index)
    setHistory(kept)
    setLocked((l) => new Set([...l].filter((g) => kept.includes(g))))
    setError('')
    setAutoNote('')
    if (curtainAgain) setRevealed('') // 되돌린 자리가 다른 사람 차례일 수 있으니 가림막을 다시 띄운다
  }
  // 이번 차례에 한 행동들: 같은 차례 열쇠를 가진 기록이 끝에서부터 이어진 만큼 (AI 행동은 기록에 없다)
  const key = actorSeat.ai || curtain ? null : turnKey(game)
  let turnStart = history.length
  let lockedInTurn = false
  while (key && turnStart > 0 && turnKey(history[turnStart - 1]) === key) {
    if (locked.has(history[turnStart - 1])) {
      lockedInTurn = true
      break
    }
    turnStart--
  }
  const turnHistory = history.slice(turnStart)
  const undoInTurn = () => turnHistory.length && restore(history.length - 1, false)
  // PC 우클릭 = 한 단계 되돌리기 (패널 안에서 먼저 취소할 것이 없을 때)
  useRightUndo(() => {
    if (!turnHistory.length || actorSeat.ai || curtain || over) return false
    restore(history.length - 1, false)
    return true
  }, 0)
  const jumpInTurn = (i: number) => restore(turnStart + i, false)

  const yields = player.turn?.yields
  const picked = peek && peek.self === player.id ? peek.id : null
  // AI 내정 차례에는 따로 고르지 않아도 그 AI의 시점 화면을 본다
  const peekId = picked ?? (actorSeat.ai && !over && TURN_PHASES.includes(game.phase) ? actor : null)
  const skipsFood = !!player.turn?.skipFoodSettle
  // 사람 한 명 + AI: AI 차례 동안 다음 차례를 미리 준비할 수 있다
  const planner = humans === 1 && lastHuman >= 0 ? game.players[lastHuman] : null
  const canPlan = !!planner && actorSeat.ai && !over && TURN_PHASES.includes(game.phase) && planner.cities.length > 0 && !planner.eliminated
  const planning = planOn && canPlan

  let main: React.ReactNode
  if (over) {
    main = (
      <div className="panel banner">
        <h2>
          {game.winner ? `🏆 ${civById(game.players[game.winner.playerId].civId).name} — ${WIN[game.winner.type]}` : '🤝 승부 없음 (무승부)'}
        </h2>
        <p>라운드 {game.round}에서 게임이 끝났습니다.</p>
      </div>
    )
  } else if (actorSeat.ai) {
    main = (
      <div className="panel waiting">
        <h3>
          🤖 {civById(player.civId).name} (AI) — {PHASE[game.phase]} 진행 중…
        </h3>
        <div className="log small">
          {game.log.slice(-6).reverse().map((l, i) => (
            <div key={i}>{l.replace(/^\[R\d+\] /, '')}</div>
          ))}
        </div>
        <small className="muted">오른쪽에서 차례 순서·선전포고·불가사의 경쟁을 볼 수 있고, 내 차례가 오면 탭 제목에 ▶ 표시가 붙습니다.</small>
      </div>
    )
  } else if (curtain) {
    main = (
      <div className="panel curtain">
        <h2>{civById(player.civId).name} 차례</h2>
        <p>다른 사람이 보지 않게 하고 준비되면 누르세요. (손에 든 타일·군사 카드는 비공개 정보입니다.)</p>
        <button className="primary" onClick={() => setRevealed(curtainKey)}>
          화면 보기
        </button>
      </div>
    )
  } else if (player.pendingTiles?.length && ['place', 'research', 'produce', 'declare'].includes(game.phase)) {
    // 문화로 얻은 타일을 먼저 붙인다
    main = <TilePlacer game={game} player={player} dispatch={dispatch} />
  } else if (game.phase === 'setup') {
    main = <SetupPanel game={game} player={player} dispatch={dispatch} />
  } else if (game.phase === 'battle' && game.battle) {
    main = <BattlePanel key={`${game.round}:${game.battle.decl.attackerId}:${game.battle.decl.tileId}:${game.battle.step}:${actor}`} game={game} player={player} dispatch={dispatch} />
  } else if (game.phase === 'place') {
    main = <PlacePanel key={`${player.id}-${game.round}`} game={game} player={player} dispatch={dispatch} />
  } else if (game.phase === 'research') {
    main = (
      <>
        <PendingPanel game={game} player={player} dispatch={dispatch} />
        <ChoicesPanel game={game} player={player} dispatch={dispatch} />
        <ScoutBox game={game} player={player} dispatch={dispatch} />
        {/* 3D 화면: 정책을 고르는 동안은 같은 왼쪽 자리를 정책 창이 쓴다 */}
        {!(world && (player.pendingPolicies > 0 || player.policyOffer)) && <ResearchPanel game={game} player={player} dispatch={dispatch} />}
      </>
    )
  } else if (game.phase === 'produce') {
    main = (
      <>
        <PendingPanel game={game} player={player} dispatch={dispatch} />
        <ChoicesPanel game={game} player={player} dispatch={dispatch} />
        <ScoutBox game={game} player={player} dispatch={dispatch} />
        {/* 정책을 골라야 하면 정책 창만 먼저 띄우고, 정책을 다 고른 뒤에 생산 창이 나온다 (사용자 요청, 2D·3D 모두) */}
        {!(player.pendingPolicies > 0 || player.policyOffer) && <ProducePanel game={game} player={player} dispatch={dispatch} />}
      </>
    )
  } else if (game.phase === 'declare') {
    main = player.pendingDiscard ? <DiscardPanel game={game} player={player} dispatch={dispatch} /> : <DeclarePanel game={game} player={player} dispatch={dispatch} />
  }

  if (player.pendingCardDiscard?.length && game.phase !== 'battle' && game.phase !== 'over') main = <CardDiscardPanel game={game} player={player} dispatch={dispatch} />

  const placingTile = !!player.pendingTiles?.length && !actorSeat.ai
  const showBoard = !over && !curtain && !placingTile && game.phase !== 'setup' && game.phase !== 'place' && game.phase !== 'battle'

  return (
    <WorldBoardCtx.Provider value={world ? worldStore : null}>
    <div className={`game${world ? ' world-mode' : ''}${world && mapOnly ? ' map-only' : ''}${world && ((game.phase === 'place' && !actorSeat.ai && !curtain && !over) || planning) ? ' placing' : ''}`}>
      {world && <WorldBackdrop game={game} focusId={planning ? planner!.id : (peekId ?? player.id)} store={worldStore} />}
      {/* 사람 1명 + AI: AI 차례가 끝나고 내 차례가 오면 화면 가운데 알림 (사람이 여럿이면 가림막이 대신 알린다) */}
      {humans === 1 && <MyTurnBanner mine={!actorSeat.ai && !over && TURN_PHASES.includes(game.phase)} turnKey={`${game.round}:${actor}`} />}
      {pendingReport && (
        <BattleReportModal
          key={pendingReport.seq}
          game={game}
          report={pendingReport}
          viewerId={
            viewer === pendingReport.attackerId || viewer === pendingReport.defenderId
              ? viewer
              : seats[pendingReport.attackerId].ai
                ? pendingReport.defenderId
                : pendingReport.attackerId
          }
          onClose={() => {
            setSeenBattle((n) => Math.max(n, pendingReport.seq))
            setReplaySeq(null)
          }}
          lossSound={!seats[pendingReport.attackerId].ai || !seats[pendingReport.defenderId].ai}
        />
      )}
      <header className="top">
        <div>
          <b>라운드 {game.round}</b> · {PHASE[game.phase]} ·{' '}
          <span className="who">{civById(player.civId).name}</span>
          {actorSeat.ai ? ' 🤖' : ' 👤'}
        </div>
        <div className="row">
          {yields && !actorSeat.ai && game.phase !== 'battle' && (
            <span className="yields">
              {yields.cities.map((c) => (
                <span key={c.cityId}>
                  <CityTag id={c.cityId} /> {ICON.food}
                  {c.food} {ICON.hammer}
                  {c.hammer}{' '}
                </span>
              ))}
              {ICON.science}
              {yields.science} {ICON.gold}
              {yields.gold}
            </span>
          )}
          <InfoTabs game={game} viewer={player.id} />
          {world && (
            <button onClick={() => setMapOnly((v) => !v)} title="패널을 접고 3D 지도만 봅니다">
              {mapOnly ? '📋 패널 보기' : '🗺 지도만 보기'}
            </button>
          )}
          <details className="settings">
            <summary>⚙ 설정</summary>
            <div className="settings-menu">
            <label title="패널의 안내문을 보이거나 숨깁니다">
              <input type="checkbox" checked={prefs.help} onChange={(e) => setPrefs({ help: e.target.checked })} /> 안내문
            </label>
            <label title="선전포고·문화로 새 타일·새 시대·새 정책·새 기술 효과음">
              <input type="checkbox" checked={prefs.sound} onChange={(e) => setPrefs({ sound: e.target.checked })} /> 효과음
            </label>
            <label title="연구·생산에서 고를 것이 전혀 없으면 자동으로 넘깁니다">
              <input type="checkbox" checked={prefs.autoSkip} onChange={(e) => setPrefs({ autoSkip: e.target.checked })} /> 할 일 없으면 넘기기
            </label>
            <label title="화면 전체를 3D 지도로 바꿉니다 (시제품). 지도에서 타일을 눌러 일꾼 배치·선전포고도 그대로 할 수 있습니다">
              <input type="checkbox" checked={prefs.view3d} onChange={(e) => setPrefs({ view3d: e.target.checked })} /> 3D 전체 화면 (시제품)
            </label>
            <label>
              AI 속도{' '}
              <select value={speed} onChange={(e) => setPrefs({ aiSpeed: Number(e.target.value) })}>
                <option value={30}>매우 빠름</option>
                <option value={150}>빠름</option>
                <option value={300}>보통</option>
                <option value={800}>느림</option>
              </select>
            </label>
              <button disabled={history.length === 0} onClick={() => restore(history.length - 1, true)} title="규칙 검증용: 다른 사람·AI 차례를 넘어 마지막 사람 행동 전으로 돌아갑니다. 상대에게 공개된 정보도 되돌아갑니다.">
                ↶ 차례를 넘어 되돌리기 (검증용)
              </button>
              <button className="settings-exit" onClick={onExit}>나가기</button>
            </div>
          </details>
          <TechTreeButton player={game.players[viewer]} players={game.order.map((id) => game.players[id])} />
          {/* 다른 문명 현황을 보는 중에도 내 문명 기호 그대로 (사용자 요청) */}
          <CivEmblem player={game.players[viewer]} />
        </div>
      </header>
      {error && <div className="error banner-error">⚠ {error}</div>}
      {saveFailed && <div className="error banner-error">⚠ 자동 저장에 실패했습니다 (브라우저 저장 공간이 없거나 막힘). 창을 닫으면 이어하기를 할 수 없습니다.</div>}
      {autoNote && <div className="notice">⏭ {autoNote}</div>}
      {skipsFood && !actorSeat.ai && <div className="notice">📜 이번 차례는 식량 정산을 하지 않습니다 (전통/체제). 일꾼 수는 그대로입니다.</div>}
      <div className="game-body">
        <div className="main">
          {/* 3D 화면에서는 단계 막대를 두지 않는다 (사용자 요청: 명령 블록 없애기). 되돌리기는 위 막대의 ↶ 버튼·우클릭 */}
          {world ? null : key && !over ? (
            <TurnSteps game={game} phases={turnHistory.map((h) => h.phase)} locked={lockedInTurn} onJump={jumpInTurn} onUndo={undoInTurn} />
          ) : (
            !over && !curtain && TURN_PHASES.includes(game.phase) && <TurnSteps game={game} phases={[]} who={civById(player.civId).name} />
          )}
          {canPlan && !planning && (
            <button className="plan-open" onClick={() => setPlanOn(true)} title="AI 차례 동안 다음 차례의 일꾼 배치·정찰·식량→과학을 정해 둡니다">
              🗓 다음 차례 미리 준비
            </button>
          )}
          {planning ? (
            <>
              <button className="plan-open" onClick={() => setPlanOn(false)}>✕ 미리 준비 닫기 (다른 문명 보기)</button>
              <PlacePanel key={`plan-${planner!.id}`} game={game} player={planner!} dispatch={dispatch} plan />
            </>
          ) : peekId !== null ? (
            <CivPeek game={game} id={peekId} actor={actor} me={player.id} onNext={() => (actor === player.id || !TURN_PHASES.includes(game.phase) ? setPeek(null) : setPeek({ id: actor, self: player.id }))} />
          ) : (
            <>
          {!over && !curtain && !actorSeat.ai && game.phase !== 'setup' && game.phase !== 'battle' && player.wonders.includes('great_wall') && !player.greatWallUsed && (
            <div className="panel row">
              <ConfirmButton className="" warn="만리장성은 게임 중 한 번만 쓸 수 있습니다." onClick={() => dispatch({ type: 'useGreatWall' })} title="내 영토 위의 상대 장군을 모두 돌려보냅니다 (게임 중 1회)">
                🧱 만리장성 사용 (상대 장군 모두 돌려보냄, 1회)
              </ConfirmButton>
            </div>
          )}
          {!over && !curtain && !actorSeat.ai && game.phase !== 'setup' && game.phase !== 'battle' && <AtomicBombPanel game={game} player={player} dispatch={dispatch} />}
          {main}
          {showBoard && <Board game={game} player={player} />}
          {actorSeat.ai && !over && <Board game={game} player={player} />}
          {/* 일꾼 토큰 모음 (배치 단계에는 PlacePanel이 끌 수 있는 토큰으로 띄운다) */}
          {/* 3D 선전포고 차례에는 일꾼 토큰 자리에 장군 토큰이 선다 (WorldView MyGenerals) */}
          {!over && !curtain && !actorSeat.ai && !placingTile && !['setup', 'place', 'battle'].includes(game.phase) && !(world && game.phase === 'declare') && (
            <WorkerTray
              player={player}
              yields={
                yields
                  ? { ...yields, cities: yields.cities.map((c) => ({ ...c, food: c.food - (player.turn?.foodByCity?.[c.cityId] ?? 0) })) }
                  : null
              }
            />
          )}
            </>
          )}
        </div>
        <SidePanel game={game} seats={seats} actor={actor} viewer={viewer} onView={(id) => (id === actor && !actorSeat.ai && TURN_PHASES.includes(game.phase) ? setPeek(null) : setPeek({ id, self: player.id }))} viewing={peekId} onShowBattle={setReplaySeq} />
        <KeyTechNotice game={game} viewer={seats[viewer]?.ai ? -1 : viewer} />
        {world && key && !over && !curtain && <TurnArrows onBack={undoInTurn} backCount={turnHistory.length} />}
      </div>
      {picked !== null && <HomeButton onHome={() => setPeek(null)} myTurn={!actorSeat.ai && !over} />}
      {!world && <LogPanel game={game} />}
    </div>
    </WorldBoardCtx.Provider>
  )
}
