import { useEffect, useRef, useState } from 'react'
import type { Player, TechDef } from '../engine'
import { TECHS, prereqsMet } from '../engine'
import { rowOf } from './techRows'
import { TechCard } from './cards/TechCard'
import { cardImage } from './cards/cardImages'
import { ICON, techCardLines } from './format'

// 열(과학 비용)별이 아니라 행(계보)별로 묶는다: 기술 트리의 같은 줄 = 선행 기술을 따라 이어지는 계보 (사용자 요청)
const ROWS = [...new Set(TECHS.map((t) => rowOf(t.id)))].sort((a, b) => a - b)
const BY_ROW = new Map(ROWS.map((r) => [r, TECHS.filter((t) => rowOf(t.id) === r).sort((a, b) => a.column - b.column)]))
/** 계보 이름: 그 줄의 맨 앞(가장 싼) 기술 */
const ROW_NAME = new Map(ROWS.map((r) => [r, BY_ROW.get(r)![0].name]))
/** 위 계보부터 차례로 늘어놓은 모든 기술 (검색할 때 이 순서로 넘긴다) */
const ALL = ROWS.flatMap((r) => BY_ROW.get(r)!)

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
  const [q, setQ] = useState('')
  const [found, setFound] = useState<{ tech: TechDef; idx: number; global: number } | null>(null)
  const [missing, setMissing] = useState(false)
  const closeT = useRef(0)
  const flipT = useRef(0)
  const runT = useRef(0)
  const fan = useRef<HTMLDivElement>(null)
  const searching = useRef(false)
  const cards = col !== null ? BY_ROW.get(col)! : []

  const stateOf = (t: TechDef) => (player.techs.includes(t.id) ? 'owned' : prereqsMet(player, t) ? 'available' : 'locked')
  const open = (c: number) => {
    if (searching.current) return
    clearTimeout(closeT.current)
    if (c !== col) {
      setCol(c)
      setFocus(0)
      setFound(null)
    }
  }
  const turn = (d: number) => setFocus((f) => (cards.length ? (f + d + cards.length) % cards.length : 0))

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
      const r = rowOf(t.id)
      setCol(r)
      setFocus(BY_ROW.get(r)!.indexOf(t))
      if (k >= 1) {
        searching.current = false
        setFound({ tech: t, idx: BY_ROW.get(r)!.indexOf(t), global: i })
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

      {/* 컴퓨터도 마우스를 올리는 대신 누르면 펼쳐진다 (사용자 요청) */}
      <div className="tstack-fan" ref={fan}>
        {col === null ? (
          <p className="tstack-hint">계보를 누르면 그 계보 카드가 선행 기술 순서대로 펼쳐집니다 · 휠을 굴리거나 양 끝을 누르면 카드를 넘깁니다 · 한 번 더 누르면 닫힙니다</p>
        ) : (
          <>
            <div className="tstack-cards">
              {cards.map((t, i) => {
                // 세워 둔 덱: 모든 카드가 똑바로 선 채 80% 넘게 겹쳐 있다. 보는 카드가 맨 앞이고 뒤 카드는 위·오른쪽으로 조금씩만 보인다.
                // 넘기면 맨 앞 카드를 덱 맨 뒤로 도로 꽂아 넣는다 (뒤로 넘기면 맨 뒤 카드를 앞으로 꺼낸다)
                const n = cards.length
                const d = (i - focus + n) % n
                return (
                  <div
                    key={t.id}
                    className={`tstack-card${d === 0 ? ' focus' : ''}`}
                    style={{
                      transform: `translateX(${-75 + d * 22}px) translateY(${-d * 14}px)`,
                      zIndex: 100 - d,
                    }}
                    onClick={() => d > 0 && setFocus(i)}
                  >
                    <TechCard tech={t} width={150} state={stateOf(t) === 'owned' ? 'owned' : 'idle'} glow={glow} zoomable={d === 0} />
                  </div>
                )
              })}
            </div>
            <div className="tstack-edge left" onClick={() => turn(-1)} aria-label="이전 카드">
              ‹
            </div>
            <div className="tstack-edge right" onClick={() => turn(1)} aria-label="다음 카드">
              ›
            </div>
            {cur && (
              <div className="tstack-info">
                <b>{cur.name}</b>{' '}
                <small>
                  {ROW_NAME.get(col!)} 계보 · {cur.column}열 · {ICON.science}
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
          🔎 <b>{found.tech.name}</b> — {ROW_NAME.get(rowOf(found.tech.id))} 계보 {found.idx + 1}번째 카드 · {found.tech.column}열 ({ICON.science}
          {found.tech.cost}) · 전체 {ALL.length}장 중 {found.global + 1}번째 · <b>{stageOf(found.tech.column)} 기술</b>
        </p>
      )}

      <div className="tstack-cols">
        {ROWS.map((c) => {
          const list = BY_ROW.get(c)!
          const owned = list.filter((t) => player.techs.includes(t.id))
          return (
            <div
              key={c}
              className={`tstack-col${col === c ? ' on' : ''}`}
              onClick={() => (col === c && !searching.current ? setCol(null) : open(c))}
            >
              <div className="tstack-pile" style={{ height: 64 + Math.max(0, owned.length - 1) * 14 }}>
                {owned.length === 0 && <div className="tstack-empty">아직 없음</div>}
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
                {ROW_NAME.get(c)} 계보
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
