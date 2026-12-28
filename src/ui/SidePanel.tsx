import type { GameState } from '../engine'
import { WONDER_CARDS, civById, culture, happiness, totalWorkers, tourism } from '../engine'
import { declTileName, roundBids } from './gameInfo'
import { markRounds, recentSummary } from './recentLog'
import { Icon } from './icons'
import { CivCard } from './cards/CivCard'
import { SearchBox } from './SearchBox'
import { ICON, josa, policyName } from './format'

const civName = (game: GameState, pid: number) => civById(game.players[pid].civId).name
const KIND = { normal: '선전포고', retake: '탈환', city: '도시 공격' } as const

/** 이번 라운드 차례 순서: 끝남 · 지금 · 남음. onView를 주면 문명을 눌러 메인 칸에 그 문명의 영토·현황을 띄운다 (지금 내정 중인 문명은 화면 쪽에서 내정 화면으로 보낸다) */
export function TurnOrder({ game, seats, actor, onView, viewing }: { game: GameState; seats: { ai: boolean }[]; actor: number; onView?: (id: number) => void; viewing?: number | null }) {
  const live = game.order.filter((id) => !game.players[id].eliminated)
  const inTurns = game.phase !== 'battle' && game.phase !== 'over'
  return (
    <section className="side-sec">
      <h4>라운드 {game.round} 차례 순서</h4>
      <ol className="turn-order">
        {game.order.map((id, idx) => {
          const p = game.players[id]
          const state = p.eliminated ? 'out' : !inTurns ? 'done' : idx < game.turnIdx ? 'done' : id === actor ? 'now' : 'next'
          return (
            <li
              key={id}
              className={`${state}${onView ? ' clickable' : ''}${viewing === id ? ' viewing' : ''}`}
              onClick={onView && (() => onView(id))}
              onKeyDown={onView && ((e) => (e.key === 'Enter' || e.key === ' ') && onView(id))}
              tabIndex={onView ? 0 : undefined}
              role={onView ? 'button' : undefined}
              title={onView ? (state === 'now' ? `${civName(game, id)} — 지금 내정 중: 눌러서 내정 화면 보기` : `${civName(game, id)} 현황 보기 (영토·직전 차례 산출·기술)`) : undefined}
            >
              <span className="who">
                {state === 'now' ? '▶ ' : state === 'done' ? '✓ ' : ''}
                {civName(game, id)} {seats[id]?.ai ? '🤖' : '👤'}
                {viewing === id && <small className="tag">보는 중</small>}
              </span>
              <span className="muted nums">
                {ICON.culture} 문화 {culture(p)} · 관광 {tourism(p)} · <Icon name="worker" size={14} />
                {totalWorkers(p)}/{p.cities.length ? happiness(p) : '-'} · <Icon name="general" size={14} />
                {p.generals} · 군사 {p.military.length} · 기술 {p.techs.length} · {policyName(p.policy)}
              </span>
            </li>
          )
        })}
      </ol>
      {!inTurns && game.phase === 'battle' && <small className="muted">모든 문명의 내정이 끝나 정산 중입니다.</small>}
      {live.length < game.order.length && <small className="muted">탈락한 문명은 흐리게 표시합니다.</small>}
    </section>
  )
}

/** 이번 라운드에 걸린 선전포고. 보는 사람이 목표이면 강조한다 (규칙: 받은 쪽은 자기 차례에 대비할 수 있다). */
/** 가장 최근 라운드에 치른 전투: 누르면 전투 장면을 다시 본다 */
export function RecentBattles({ game, onShow }: { game: GameState; onShow: (seq: number) => void }) {
  const reports = game.battleReports ?? []
  const last = reports.at(-1)
  if (!last) return null
  const list = reports.filter((r) => r.round === last.round)
  return (
    <section className="side-sec">
      <h4>⚔ 라운드 {last.round} 전투</h4>
      <div className="battle-replays">
        {list.map((r) => (
          <button key={r.seq} onClick={() => onShow(r.seq)} title="전투 장면 다시 보기">
            ▶ {civName(game, r.attackerId)} vs {civName(game, r.defenderId)} — {r.winner === 'attacker' ? '공격' : '수비'} 승
          </button>
        ))}
      </div>
    </section>
  )
}

export function Threats({ game, viewer }: { game: GameState; viewer: number }) {
  const list = game.declarations
  return (
    <section className="side-sec">
      <h4>⚔ 이번 라운드 선전포고 ({list.length})</h4>
      {list.length === 0 && <small className="muted">아직 없습니다.</small>}
      <ul className="plain">
        {list.map((d, i) => {
          const mine = d.defenderId === viewer
          const by = d.attackerId === viewer
          return (
            <li key={i} className={mine ? 'threat' : by ? 'mine' : ''}>
              <b>{civName(game, d.attackerId)}</b> → <b>{civName(game, d.defenderId)}</b> · {KIND[d.kind]} · {declTileName(game, d)}
              {mine && <span className="tag">나를 노림</span>}
            </li>
          )
        })}
      </ul>
      {game.battle && (
        <small className="muted">
          지금 전투: {civName(game, game.battle.decl.attackerId)} vs {civName(game, game.battle.decl.defenderId)}
        </small>
      )}
    </section>
  )
}

export function WonderRace({ game, viewer }: { game: GameState; viewer: number }) {
  const active = WONDER_CARDS.filter((w) => game.wonderOwners[w.id] === undefined).filter(
    (w) => game.investments.some((x) => x.wonderId === w.id) || Object.values(game.wonderProgress[w.id] ?? {}).some((n) => n > 0),
  )
  return (
    <section className="side-sec">
      <h4>🏛 불가사의 경쟁</h4>
      {active.length === 0 && <small className="muted">진행 중인 불가사의가 없습니다.</small>}
      <ul className="plain">
        {active.map((w) => {
          const { bids, top, tied } = roundBids(game, w.id)
          const prog = game.wonderProgress[w.id] ?? {}
          return (
            <li key={w.id}>
              <b>{w.name}</b> <small className="muted">진척도 필요 {w.progressNeeded}</small>
              <div className="muted small">
                진척도: {game.order.filter((id) => (prog[id] ?? 0) > 0).map((id) => `${civName(game, id)} ${prog[id]}`).join(' · ') || '없음'}
              </div>
              {bids.length > 0 && (
                <div className="small">
                  이번 라운드 투자:{' '}
                  {bids.map((b, i) => (
                    <span key={i} className={b.hammers === top && !tied ? 'lead' : ''}>
                      {i > 0 ? ' · ' : ''}
                      {civName(game, b.playerId)}
                      {b.playerId === viewer ? '(나)' : ''} {ICON.hammer}{b.hammers}
                    </span>
                  ))}
                  {tied && <span className="muted"> (공동 1위 → 아무도 못 얻음)</span>}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** 오른쪽 "최근 기록": 기술 연구·생산·불가사의 투자·완성만 (현황판에 보이는 인구·행복·문화 변화는 빼고, 나머지는 아래 로그 칸에) */
export function RecentLog({ game, lines = 12 }: { game: GameState; lines?: number }) {
  const rows = recentSummary(game.log).slice(-lines).reverse()
  // 불가사의는 라운드 끝 정산에서 완성되므로, 그 라운드와 바로 다음 라운드 동안 맨 위에 따로 띄운다
  const built = game.log
    .map((l) => l.match(/^\[R(\d+)\] (\S+) (.+) 완성$/))
    .filter((m): m is RegExpMatchArray => !!m && Number(m[1]) >= game.round - 1)
  return (
    <section className="side-sec">
      <h4>최근 기록</h4>
      {built.map((m, i) => (
        <div key={i} className="wonder-built">
          🏛 {josa(m[2], '이', '가')} <b>{josa(m[3], '을', '를')}</b> 완성했습니다
        </div>
      ))}
      <div className="log small">
        {rows.length === 0 && <span className="muted">아직 없습니다.</span>}
        {markRounds(rows).map((l, i) => (
          <div key={i}>
            <span className="log-r">{l.mark}</span> {l.text}
          </div>
        ))}
      </div>
    </section>
  )
}

export function SidePanel({ game, seats, actor, viewer, onView, viewing, onShowBattle }: { game: GameState; seats: { ai: boolean }[]; actor: number; viewer: number; onView?: (id: number) => void; viewing?: number | null; onShowBattle?: (seq: number) => void }) {
  return (
    <aside className="side">
      <SearchBox />
      <div className="side-civ">
        {/* 다른 문명 현황을 보는 중에도 내 문명 카드 그대로 (그 문명의 시점으로 바꾸지 않는다, 사용자 요청) */}
        <CivCard civId={game.players[viewer].civId} width={376} />
      </div>
      <TurnOrder game={game} seats={seats} actor={actor} onView={onView} viewing={viewing} />
      <Threats game={game} viewer={viewer} />
      {onShowBattle && <RecentBattles game={game} onShow={onShowBattle} />}
      <WonderRace game={game} viewer={viewer} />
      <RecentLog game={game} />
    </aside>
  )
}
