import { useEffect, useMemo, useRef, useState } from 'react'
import { MyTurnBanner } from '../ui/MyTurnBanner'
import type { Action, GameView } from '../engine'
import { TURN_PHASES, actorOf, civById, turnKey } from '../engine'
import { Board } from '../ui/Board'
import { BattleReportModal } from '../ui/BattleReportModal'
import { CivEmblem } from '../ui/CivEmblem'
import { TechTreeButton } from '../ui/TechTreeButton'
import { CivPeek, HomeButton } from '../ui/CivInspector'
import { InfoTabs, LogPanel } from '../ui/InfoTabs'
import { SidePanel } from '../ui/SidePanel'
import { TurnSteps } from '../ui/TurnSteps'
import { autoSkipAction } from '../ui/autoSkip'
import { ICON } from '../ui/format'
import { useEnterHotkey, useTurnTitle } from '../ui/hooks'
import { CityTag } from '../ui/icons'
import { usePrefs } from '../ui/prefsStore'
import { BoardStore, WorldBoardCtx } from '../ui/world3d/boardStore'
import { WorldBackdrop } from '../ui/world3d/WorldBackdrop'
import { useGameSounds } from '../ui/sounds'
import { KeyTechNotice } from '../ui/KeyTechNotice'
import { TurnArrows } from '../ui/TurnArrows'
import { BattlePanel } from '../ui/panels/BattlePanel'
import { ChoicesPanel } from '../ui/panels/ChoicesPanel'
import { DeclarePanel } from '../ui/panels/DeclarePanel'
import { CardDiscardPanel } from '../ui/panels/CardDiscardPanel'
import { DiscardPanel } from '../ui/panels/DiscardPanel'
import { ConfirmButton } from '../ui/ConfirmButton'
import { PendingPanel } from '../ui/panels/PendingPanel'
import { AtomicBombPanel } from '../ui/panels/AtomicBombPanel'
import { PlacePanel } from '../ui/panels/PlacePanel'
import { ProducePanel } from '../ui/panels/ProducePanel'
import { ResearchPanel } from '../ui/panels/ResearchPanel'
import { ScoutBox } from '../ui/panels/ScoutBox'
import { SetupPanel } from '../ui/panels/SetupPanel'
import { TilePlacer } from '../ui/panels/TilePlacer'
import { BattleWatch } from './TurnWatch'
import type { OnlineRoom } from './useOnlineRoom'

const PHASE: Record<GameView['phase'], string> = {
  setup: '게임 준비',
  place: '① 일꾼 배치',
  research: '② 기술 연구',
  produce: '③ 생산',
  declare: '④ 선전포고 → ⑤ 식량 정산',
  battle: '정산: 전투',
  over: '게임 종료',
}
const WIN = { science: '과학 승리', culture: '문화 승리', conquest: '정복 승리' } as const

/** 지금 내가 입력해야 하는가. 전투 배치는 양쪽이 동시에 내므로 actorOf만으로는 모른다 */
function isMyTurn(game: GameView): boolean {
  const me = game.viewer
  const b = game.battle
  if (game.phase === 'battle' && b) {
    if (b.step === 'arrange') return (me === b.decl.attackerId || me === b.decl.defenderId) && !b.slots[me]
    return b.chooseQueue[0]?.playerId === me
  }
  return actorOf(game) === me
}

interface Props {
  online: OnlineRoom
  onExit: () => void
}

export function OnlineGameScreen({ online, onExit }: Props) {
  const { view: game, room, you, send, error, undo, seq } = online
  // 접속한 시점까지의 전투는 이미 본 것으로 치고, 그 뒤에 끝난 전투부터 장면을 보여 준다 (렌더 때마다 새로 계산하면 영영 안 뜬다)
  const [seenBattle, setSeenBattle] = useState<number>(() => online.view?.battleReports?.at(-1)?.seq ?? 0)
  const [autoNote, setAutoNote] = useState('')
  // 오른쪽 "지난 전투"에서 고른 전투를 다시 본다
  const [replaySeq, setReplaySeq] = useState<number | null>(null)
  const { prefs, set: setPrefs } = usePrefs()
  // 3D 전체 화면: 지도가 바탕이 되고 패널은 그 위에 뜬다
  const world = prefs.view3d
  const worldStore = useMemo(() => new BoardStore(), [])
  const [mapOnly, setMapOnly] = useState(false)
  useGameSounds(game, game?.viewer)
  // 되돌린 직후에는 자동 넘기기를 멈춘다 (되돌리자마자 다시 넘어가지 않게). 같은 상태에 두 번 보내지 않게 보낸 seq를 기억한다
  const autoPaused = useRef(false)
  const autoSentSeq = useRef(-1)

  const mine = !!game && isMyTurn(game)
  const over = game?.phase === 'over'
  const me = game ? game.players[game.viewer] : null
  // 차례 순서에서 고른 문명의 시점 (내 문명이 바뀌면 풀린다)
  const [peek, setPeek] = useState<{ id: number; self: number } | null>(null)
  const [follow, setFollow] = useState<number | null>(null)
  // 남의 차례에 내 다음 차례를 미리 준비하는 창 (일꾼 배치·정찰 예약·식량→과학)
  const [planOn, setPlanOn] = useState(false)
  const actorName = game ? civById(game.players[actorOf(game)].civId).name : ''
  useTurnTitle(!game ? '접속 중' : over ? '게임 종료' : mine ? '▶ 내 차례' : `${actorName} 차례 기다리는 중`)
  useEnterHotkey()

  const dispatch = (a: Action, auto = false) => {
    if (!auto) autoPaused.current = false
    if (!auto) setAutoNote('')
    send({ type: 'action', action: a })
  }
  const undoTurn = (steps: number) => {
    autoPaused.current = true
    setAutoNote('')
    send({ type: 'undoTurn', steps })
  }

  // 할 일 없는 단계 자동 넘기기 (설정)
  useEffect(() => {
    if (!game || !me || !prefs.autoSkip || autoPaused.current || !mine || over || autoSentSeq.current === seq) return
    const skip = autoSkipAction(game, me)
    if (!skip) return
    const t = setTimeout(() => {
      autoSentSeq.current = seq
      send({ type: 'action', action: skip.action })
      setAutoNote(skip.reason)
    }, 250)
    return () => clearTimeout(t)
  }, [game, me, prefs.autoSkip, mine, over, seq, send])

  if (!game || !room || !you || !me) return <p className="muted">게임 정보를 받는 중…</p>
  const picked = peek && peek.self === me.id ? peek.id : null
  // 남의 내정 차례에는 따로 고르지 않아도 그 문명의 시점 화면을 따라 본다 (follow).
  // 차례가 넘어가면 생산 결과를 닫을 때까지 그 문명에 머물렀다가 다음 문명으로, 내 차례면 내정 화면으로 넘어간다.
  const turnPhase = !over && TURN_PHASES.includes(game.phase)
  const followId = turnPhase ? (follow ?? (mine ? null : actorOf(game))) : null
  if (!turnPhase && follow !== null) setFollow(null)
  else if (turnPhase && follow === null && !mine) setFollow(actorOf(game))
  const peekId = picked ?? followId
  const followNext = () => setFollow(mine ? null : actorOf(game))

  // 전투 결과: 한 번에 여러 개 끝나도 오래된 것부터 하나씩. 접속한 시점까지의 전투는 이미 본 것으로 친다
  const reports = game.battleReports ?? []
  // 되돌리기로 전투 전으로 돌아가면 다시 치를 전투가 같은 번호를 받으므로, 본 번호도 함께 되돌린다
  const lastSeq = reports.at(-1)?.seq ?? 0
  if (lastSeq < seenBattle) setSeenBattle(lastSeq)
  const pendingReport = reports.find((r) => r.seq > seenBattle) ?? reports.find((r) => r.seq === replaySeq) ?? null

  const actor = actorOf(game)
  const actorPlayer = game.players[actor]
  const seats = room.seats

  let main: React.ReactNode
  if (over) {
    main = (
      <div className="panel banner">
        <h2>{game.winner ? `🏆 ${civById(game.players[game.winner.playerId].civId).name} — ${WIN[game.winner.type]}` : '🤝 승부 없음 (무승부)'}</h2>
        <p>라운드 {game.round}에서 게임이 끝났습니다.</p>
      </div>
    )
  } else if (!mine && game.phase === 'battle' && game.battle) {
    main = (
      <>
        <div className="panel waiting" data-testid="waiting">
          <h3>⏳ 전투 정산 기다리는 중…</h3>
          {seats[actor] && !seats[actor].ai && !seats[actor].connected && <p className="error">접속이 끊겨 있습니다. 돌아올 때까지 기다립니다.</p>}
        </div>
        <BattleWatch game={game} viewer={me.id} />
      </>
    )
  } else if (!mine) {
    // 남의 내정 차례에는 아래에서 그 문명의 시점 화면을 보여 준다 (watchId)
    main = null
  } else if (me.pendingTiles?.length && ['place', 'research', 'produce', 'declare'].includes(game.phase)) {
    main = <TilePlacer game={game} player={me} dispatch={dispatch} />
  } else if (game.phase === 'setup') {
    main = <SetupPanel game={game} player={me} dispatch={dispatch} />
  } else if (game.phase === 'battle' && game.battle) {
    main = <BattlePanel key={`${game.round}:${game.battle.decl.attackerId}:${game.battle.decl.tileId}:${game.battle.step}`} game={game} player={me} dispatch={dispatch} />
  } else if (game.phase === 'place') {
    main = <PlacePanel key={`${me.id}-${game.round}`} game={game} player={me} dispatch={dispatch} />
  } else if (game.phase === 'research') {
    main = (
      <>
        <PendingPanel game={game} player={me} dispatch={dispatch} />
        <ChoicesPanel game={game} player={me} dispatch={dispatch} />
        <ScoutBox game={game} player={me} dispatch={dispatch} />
        {/* 3D 화면: 정책을 고르는 동안은 같은 왼쪽 자리를 정책 창이 쓴다 (핫시트와 같게) */}
        {!(world && (me.pendingPolicies > 0 || me.policyOffer)) && <ResearchPanel game={game} player={me} dispatch={dispatch} />}
      </>
    )
  } else if (game.phase === 'produce') {
    main = (
      <>
        <PendingPanel game={game} player={me} dispatch={dispatch} />
        <ChoicesPanel game={game} player={me} dispatch={dispatch} />
        <ScoutBox game={game} player={me} dispatch={dispatch} />
        {/* 정책을 골라야 하면 정책 창만 먼저 띄우고, 정책을 다 고른 뒤에 생산 창이 나온다 (사용자 요청, 핫시트와 같게) */}
        {!(me.pendingPolicies > 0 || me.policyOffer) && <ProducePanel game={game} player={me} dispatch={dispatch} />}
      </>
    )
  } else if (game.phase === 'declare') {
    main = me.pendingDiscard ? <DiscardPanel game={game} player={me} dispatch={dispatch} /> : <DeclarePanel game={game} player={me} dispatch={dispatch} />
  }

  const yields = me.turn?.yields
  if (me.pendingCardDiscard?.length && game.phase !== 'battle' && game.phase !== 'over') main = <CardDiscardPanel game={game} player={me} dispatch={dispatch} />

  const placingTile = !!me.pendingTiles?.length
  const canPlan = !mine && !over && TURN_PHASES.includes(game.phase) && me.cities.length > 0 && !me.eliminated
  const planning = planOn && canPlan
  const showBoard = !over && mine && !placingTile && game.phase !== 'setup' && game.phase !== 'place' && game.phase !== 'battle'
  const inTurn = mine && !over && turnKey(game) !== null

  return (
    <WorldBoardCtx.Provider value={world ? worldStore : null}>
    <div className={`game${world ? ' world-mode' : ''}${world && mapOnly ? ' map-only' : ''}${world && planning ? ' placing' : ''}`}>
      {world && <WorldBackdrop game={game} focusId={planning ? me.id : (peekId ?? me.id)} store={worldStore} />}
      {/* 다른 문명 차례가 끝나고 내 차례가 오면 화면 가운데 알림 */}
      <MyTurnBanner mine={mine && !over && TURN_PHASES.includes(game.phase)} turnKey={`${game.round}:${me.id}`} />
      {pendingReport && <BattleReportModal key={pendingReport.seq} game={game} report={pendingReport} viewerId={game.viewer} lossSound={pendingReport.attackerId === game.viewer || pendingReport.defenderId === game.viewer} onClose={() => { setSeenBattle((n) => Math.max(n, pendingReport.seq)); setReplaySeq(null) }} />}
      <header className="top">
        <div>
          <b>라운드 {game.round}</b> · {PHASE[game.phase]} · <span className="who">{civById(actorPlayer.civId).name}</span>
          {mine && !over ? ' 👈 내 차례' : ''}
        </div>
        <div className="row">
          <span data-testid="conn" style={{ opacity: 0.85 }}>
            방 {room.id} · {online.status === 'open' ? '🟢 연결됨' : '🔴 다시 연결 중…'}
          </span>
          {world && (
            <button onClick={() => setMapOnly((v) => !v)} title="패널을 접고 3D 지도만 봅니다">
              {mapOnly ? '📋 패널 보기' : '🗺 지도만 보기'}
            </button>
          )}
          {yields && mine && game.phase !== 'battle' && (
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
          <InfoTabs game={game} viewer={me.id} />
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
              {you.host && (
                <>
                  <button
                    onClick={() => {
                      autoPaused.current = true
                      send({ type: 'undo' })
                    }}
                    title="방장 전용: 차례를 넘어 마지막 사람 행동 하나를 되돌립니다 (상대에게 공개된 정보도 되돌아갑니다)"
                  >
                    ↶ 차례를 넘어 되돌리기 (방장)
                  </button>
                  <button onClick={() => confirm('방을 폭파할까요? 모두 쫓겨나고 기록이 지워집니다.') && send({ type: 'closeRoom' })}>💣 방 폭파</button>
                </>
              )}
              <button className="settings-exit" onClick={onExit}>나가기</button>
            </div>
          </details>
          <TechTreeButton player={me} players={game.order.map((id) => game.players[id])} />
          <CivEmblem player={game.players[peekId ?? me.id]} />
        </div>
      </header>
      {error && (
        <div className="error banner-error" data-testid="error">
          ⚠ {error}
        </div>
      )}
      {autoNote && <div className="notice">⏭ {autoNote}</div>}
      {me.turn?.skipFoodSettle && mine && <div className="notice">📜 이번 차례는 식량 정산을 하지 않습니다 (전통/체제). 일꾼 수는 그대로입니다.</div>}
      <div className="game-body">
        <div className="main">
          {/* 3D 화면에서는 단계 막대를 두지 않는다 (사용자 요청). 되돌리기는 위 막대의 ↶ 버튼 */}
          {world ? null : inTurn ? (
            <TurnSteps game={game} phases={undo.phases} locked={undo.locked} onUndo={() => undoTurn(1)} onJump={(i) => undoTurn(undo.phases.length - i)} />
          ) : (
            !over && TURN_PHASES.includes(game.phase) && <TurnSteps game={game} phases={[]} who={actorName} />
          )}
          {canPlan && !planning && (
            <button className="plan-open" onClick={() => setPlanOn(true)} title="다른 문명의 차례 동안 다음 차례의 일꾼 배치·정찰·식량→과학을 정해 둡니다">
              🗓 다음 차례 미리 준비
            </button>
          )}
          {planning ? (
            <>
              <button className="plan-open" onClick={() => setPlanOn(false)}>✕ 미리 준비 닫기 (다른 문명 보기)</button>
              <PlacePanel key={`plan-${me.id}`} game={game} player={me} dispatch={dispatch} plan />
            </>
          ) : peekId !== null ? (
            <CivPeek game={game} id={peekId} actor={actor} me={me.id} follow={picked === null} onNext={picked === null ? followNext : () => (actor === me.id || !TURN_PHASES.includes(game.phase) ? setPeek(null) : setPeek({ id: actor, self: me.id }))} />
          ) : (
            <>
          {mine && !over && game.phase !== 'setup' && game.phase !== 'battle' && me.wonders.includes('great_wall') && !me.greatWallUsed && (
            <div className="panel row">
              <ConfirmButton className="" warn="만리장성은 게임 중 한 번만 쓸 수 있습니다." onClick={() => dispatch({ type: 'useGreatWall' })} title="내 영토 위의 상대 장군을 모두 돌려보냅니다 (게임 중 1회)">
                🧱 만리장성 사용 (상대 장군 모두 돌려보냄, 1회)
              </ConfirmButton>
            </div>
          )}
          {mine && !over && game.phase !== 'setup' && game.phase !== 'battle' && <AtomicBombPanel game={game} player={me} dispatch={dispatch} />}
          {main}
          {showBoard && <Board game={game} player={me} />}
          {!mine && !over && game.phase === 'battle' && me.cities.length > 0 && <Board game={game} player={me} />}
            </>
          )}
        </div>
        <SidePanel game={game} seats={seats} actor={actor} viewer={me.id} onView={(id) => (id === actor && id === me.id && TURN_PHASES.includes(game.phase) ? setPeek(null) : setPeek({ id, self: me.id }))} viewing={peekId} onShowBattle={setReplaySeq} />
        <KeyTechNotice game={game} viewer={me.id} />
        {world && inTurn && <TurnArrows onBack={() => undoTurn(1)} backCount={undo.phases.length} />}
      </div>
      {picked !== null && <HomeButton onHome={() => setPeek(null)} myTurn={mine && !over} />}
      {!world && <LogPanel game={game} />}
    </div>
    </WorldBoardCtx.Provider>
  )
}
