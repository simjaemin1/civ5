import { useEffect, useRef, useState } from 'react'
import type { Player, TechDef } from '../engine'
import { COLUMN_COSTS, TECHS, prereqsMet } from '../engine'
import { TechCard } from './cards/TechCard'
import { cardImage } from './cards/cardImages'
import { ICON, techCardLines } from './format'

const COLS = Array.from({ length: COLUMN_COSTS.length }, (_, i) => i + 1)
const BY_COL = new Map(COLS.map((c) => [c, TECHS.filter((t) => t.column === c)]))
/** 왼쪽 열부터 차례로 늘어놓은 모든 기술 (검색할 때 이 순서로 넘긴다) */
const ALL = COLS.flatMap((c) => BY_COL.get(c)!)

const stageOf = (col: number) => (col <= 3 ? '초반' : col <= 6 ? '중반' : col <= 8 ? '후반' : '최후반')
const norm = (s: string) => s.replace(/\s+/g, '')

/**
 * 과학기술 카드 열: 열(과학 비용)마다 카드 더미가 있고, 연구한 카드가 그 열 위로 쌓여 올라간다.
 * 열에 마우스를 올리면(폰은 누르면) 그 열 카드가 부채처럼 펼쳐지고, 휠이나 펼친 카드 왼쪽·오른쪽 끝에 마우스를 올려 두면 카드를 넘기며 효과를 읽는다.
 * 검색창에 기술 이름을 치면 왼쪽 열부터 카드를 촤라락 넘겨(앞 카드는 내려놓으며) 그 기술에서 멈추고, 몇 번째 열의 몇 번째 카드인지(얼마나 후반 기술인지) 알려 준다.
 */
export function TechStacks({ player, glow }: { player: Player; glow?: boolean }) {
  const [col, setCol] = useState<number | null>(null)
  const [focus, setFocus] = useState(0)
  const [laid, setLaid] = useState(false)
  const [q, setQ] = useState('')
  const [found, setFound] = useState<{ tech: TechDef; idx: number; global: number } | null>(null)
  const [missing, setMissing] = useState(false)
  const closeT = useRef(0)
  const flipT = useRef(0)
  const runT = useRef(0)
  const fan = useRef<HTMLDivElement>(null)
  const searching = useRef(false)
  const cards = col !== null ? BY_COL.get(col)! : []

  const stateOf = (t: TechDef) => (player.techs.includes(t.id) ? 'owned' : prereqsMet(player, t) ? 'available' : 'locked')
  const open = (c: number) => {
    if (searching.current) return
    clearTimeout(closeT.current)
    if (c !== col) {
      setCol(c)
      setFocus(0)
      setLaid(false)
      setFound(null)
    }
  }
  const leave = () => {
    if (searching.current) return
    clearTimeout(closeT.current)
    closeT.current = window.setTimeout(() => setCol(null), 350)
  }
  const stay = () => clearTimeout(closeT.current)
  const turn = (d: number) => setFocus((f) => Math.max(0, Math.min(cards.length - 1, f + d)))
  const holdEdge = (d: number) => {
    clearInterval(flipT.current)
    turn(d)
    flipT.current = window.setInterval(() => turn(d), 380)
  }
  const releaseEdge = () => clearInterval(flipT.current)

  // 휠로 카드 넘기기 (페이지가 같이 내려가지 않게 막는다)
  const turnRef = useRef(turn)
  useEffect(() => {
    turnRef.current = turn
  })
  useEffect(() => {
    const el = fan.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      turnRef.current(e.deltaY > 0 || e.deltaX > 0 ? 1 : -1)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])
  useEffect(
    () => () => {
      clearTimeout(closeT.current)
      clearInterval(flipT.current)
      cancelAnimationFrame(runT.current)
    },
    [],
  )

  /** 검색: 왼쪽 열부터 카드를 한 장씩 넘겨 그 기술까지 간다 */
  const search = (text: string) => {
    const k = norm(text)
    cancelAnimationFrame(runT.current)
    if (!k) {
      searching.current = false
      setMissing(false)
      return
    }
    const target = ALL.findIndex((t) => norm(t.name).includes(k))
    if (target < 0) {
      setMissing(true)
      return
    }
    setMissing(false)
    setFound(null)
    searching.current = true
    // 시간 기준으로 넘긴다 (느린 컴퓨터에서도 1.6초 안에 끝나도록 그 사이 카드는 건너뛴다)
    const start = performance.now()
    const dur = Math.min(1600, 220 + target * 45)
    const frame = () => {
      const k = Math.min(1, (performance.now() - start) / dur)
      const i = Math.round(k * target)
      const t = ALL[i]
      setCol(t.column)
      setFocus(BY_COL.get(t.column)!.indexOf(t))
      setLaid(true)
      if (k >= 1) {
        searching.current = false
        setFound({ tech: t, idx: BY_COL.get(t.column)!.indexOf(t), global: i })
        return
      }
      runT.current = requestAnimationFrame(frame)
    }
    frame()
  }

  const cur = cards[focus]
  return (
    <div className="tstacks">
      <form
        className="tstack-search"
        onSubmit={(e) => {
          e.preventDefault()
          search(q)
        }}
      >
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 기술 검색 (예: 플라스틱)" aria-label="기술 검색" />
        <button type="submit">찾기</button>
        {missing && <small className="muted">그런 기술이 없습니다</small>}
      </form>

      <div className="tstack-fan" ref={fan} onMouseEnter={stay} onMouseLeave={leave}>
        {col === null ? (
          <p className="tstack-hint">열에 마우스를 올리면(폰은 누르면) 그 열 카드가 펼쳐집니다 · 휠이나 양 끝에 마우스를 두면 카드를 넘깁니다</p>
        ) : (
          <>
            <div className="tstack-cards">
              {cards.map((t, i) => {
                const d = i - focus
                const down = laid && d < 0
                return (
                  <div
                    key={t.id}
                    className={`tstack-card${d === 0 ? ' focus' : ''}${down ? ' laid' : ''}`}
                    style={{
                      transform: `translateX(calc(-50% + ${d * 96}px)) translateY(${Math.abs(d) * 12 + (down ? 70 : 0)}px) rotate(${d * 7}deg) scale(${d === 0 ? 1 : 0.78})`,
                      zIndex: 100 - Math.abs(d),
                    }}
                    onClick={() => d !== 0 && setFocus(i)}
                  >
                    <TechCard tech={t} width={150} state={stateOf(t) === 'owned' ? 'owned' : 'idle'} glow={glow} zoomable={d === 0} />
                  </div>
                )
              })}
            </div>
            <div className="tstack-edge left" onMouseEnter={() => holdEdge(-1)} onMouseLeave={releaseEdge} onClick={() => turn(-1)} aria-label="이전 카드">
              ‹
            </div>
            <div className="tstack-edge right" onMouseEnter={() => holdEdge(1)} onMouseLeave={releaseEdge} onClick={() => turn(1)} aria-label="다음 카드">
              ›
            </div>
            {cur && (
              <div className="tstack-info">
                <b>{cur.name}</b>{' '}
                <small>
                  {col}열 · {ICON.science}
                  {cur.cost} · {focus + 1}/{cards.length}번째 · {stateOf(cur) === 'owned' ? '✅ 보유' : stateOf(cur) === 'available' ? '🟠 연구 가능' : '🔒 선행 기술 필요'}
                </small>
                <ul>
                  {techCardLines(cur).map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>

      {found && (
        <p className="tstack-found">
          🔎 <b>{found.tech.name}</b> — {found.tech.column}열 ({ICON.science}
          {found.tech.cost}) {found.idx + 1}번째 카드 · 전체 {ALL.length}장 중 {found.global + 1}번째 · <b>{stageOf(found.tech.column)} 기술</b>
        </p>
      )}

      <div className="tstack-cols">
        {COLS.map((c) => {
          const list = BY_COL.get(c)!
          const owned = list.filter((t) => player.techs.includes(t.id))
          return (
            <div
              key={c}
              className={`tstack-col${col === c ? ' on' : ''}`}
              onMouseEnter={() => open(c)}
              onMouseLeave={leave}
              onClick={() => (col === c && !searching.current ? setCol(null) : open(c))}
            >
              <div className="tstack-pile" style={{ height: 64 + Math.max(0, owned.length - 1) * 14 }}>
                {owned.length === 0 && <div className="tstack-empty">빈 열</div>}
                {owned.map((t, i) => {
                  const img = cardImage('tech', t.id)
                  return (
                    <div key={t.id} className="tstack-mini" style={{ bottom: i * 14 }} title={t.name}>
                      {img ? <img src={img} alt={t.name} draggable={false} /> : <span>{t.name}</span>}
                    </div>
                  )
                })}
              </div>
              <div className="tstack-head">
                {c}열 · {ICON.science}
                {COLUMN_COSTS[c - 1]}
              </div>
              <small className="tstack-count">
                {owned.length}/{list.length}
              </small>
            </div>
          )
        })}
      </div>
    </div>
  )
}
