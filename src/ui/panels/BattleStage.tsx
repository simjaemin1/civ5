import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cardStats, civById } from '../../engine'
import type { CardInst, Player } from '../../engine'
import { UnitCard } from '../cards/UnitCard'
import { Crop } from '../cards/cardCrop'
import { unitImage } from '../cards/unitImage'
import { unitArt } from '../units/unitArt'
import { cardText } from '../format'
import { ConfirmButton } from '../ConfirmButton'
import { plannedAttacks } from '../battleView'

// 자리 그림의 크기와 놓는 자리 (사용자 그림: 평행사변형 4칸이 왼쪽 위 → 오른쪽 아래로 비스듬히, 유닛은 오른쪽 위를 바라봄)
const W = 156
const H = 104
const SKEW = -24
const STEP_X = 196
const STEP_Y = 54
const MINE = { x: 30, y: 230 }
/** 상대 줄: 내 줄의 오른쪽 위 (유닛이 바라보는 쪽). 내 1번은 상대 4번과 마주 본다 */
const ENEMY = { x: 190, y: 40 }
const FIELD_W = MINE.x + 3 * STEP_X + W + 200
const FIELD_H = MINE.y + 3 * STEP_Y + H + 20

const mineAt = (i: number) => ({ x: MINE.x + i * STEP_X, y: MINE.y + i * STEP_Y })
/** 상대 j번(1~4)의 자리: 내 1번 맞은편이 상대 4번 */
const enemyAt = (j: number) => {
  const k = 4 - j
  return { x: ENEMY.x + k * STEP_X, y: ENEMY.y + k * STEP_Y }
}

interface Props {
  me: Player
  enemy: Player
  usable: CardInst[]
  slots: (number | null)[]
  held: number | null
  setHeld: (uid: number | null) => void
  put: (uid: number, slot: number) => void
  clear: (slot: number) => void
  clickSlot: (slot: number) => void
  intel: React.ReactNode
  title: React.ReactNode
  leftWarn: string | null
  onConfirm: () => void
}

/**
 * 3D 화면의 전투 군사 배치 창 (사용자 그림): 평행사변형 자리 4칸이 비스듬히 늘어서고, 놓은 카드는 그 칸 위에 선 유닛 부대(3D 모형을 찍은 그림 `unitArt`, 없으면 기호)로 오른쪽 위(상대 쪽)를 바라본다.
 * 오른쪽 위에 상대 자리 4칸이 마주 보고(내 1번 ↔ 상대 4번), 놓은 유닛이 공격할 상대 자리로 화살표가 간다. 아래에 손에 든 카드, 오른쪽 아래 확정. 카드·유닛은 마우스·손가락으로 끌어 칸에 놓고(칸끼리 자리 바꿈), 칸 밖에 놓으면 뺀다.
 */
export function BattleStage(p: Props) {
  const { usable, slots, held } = p
  const [hover, setHover] = useState<number | null>(null)
  // 마우스·손가락으로 끌기 (사용자 요청): 손의 카드나 칸 위 유닛을 끌어 다른 칸에 놓으면 그 칸으로(있던 유닛과 자리 바꿈), 칸 위 유닛을 칸 밖에 놓으면 뺀다
  const [drag, setDrag] = useState<{ uid: number; from: number | null; img?: string; x: number; y: number; moved: boolean } | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const justDragged = useRef(false)
  const slotAt = (x: number, y: number): number | null => {
    const el = document.elementFromPoint(x, y)?.closest('[data-bs-slot]')
    return el ? Number(el.getAttribute('data-bs-slot')) - 1 : null
  }
  const beginDrag = (e: React.PointerEvent, uid: number, from: number | null, img?: string) => {
    if (e.button !== 0) return
    start.current = { x: e.clientX, y: e.clientY }
    setDrag({ uid, from, img, x: e.clientX, y: e.clientY, moved: false })
  }
  const { put, clear } = p
  useEffect(() => {
    if (!drag) return
    const move = (e: PointerEvent) => {
      const s0 = start.current
      const moved = drag.moved || (!!s0 && Math.hypot(e.clientX - s0.x, e.clientY - s0.y) > 6)
      setDrag((d) => (d ? { ...d, x: e.clientX, y: e.clientY, moved } : d))
      if (moved) setHover(slotAt(e.clientX, e.clientY))
    }
    const up = (e: PointerEvent) => {
      if (drag.moved) {
        const at = slotAt(e.clientX, e.clientY)
        if (at !== null) put(drag.uid, at)
        else if (drag.from !== null) clear(drag.from)
        justDragged.current = true // 끌기 뒤에 따라오는 클릭은 무시
        setTimeout(() => (justDragged.current = false), 0)
      }
      setDrag(null)
      setHover(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [drag, put, clear])
  const placed = new Set(slots.filter((x): x is number => x !== null))
  const inst = (uid: number | null) => (uid === null ? undefined : usable.find((c) => c.uid === uid))
  const attacks = slots.flatMap((uid, i) => {
    const c = inst(uid)
    return c ? plannedAttacks(c, i + 1).map((a) => ({ ...a, from: i })) : []
  })
  const center = (pt: { x: number; y: number }) => ({ x: pt.x + W / 2, y: pt.y + H / 2 })
  return createPortal(
    <div className="battle-stage" role="dialog" aria-label="전투 군사 배치">
      <div className="bs-head">
        {p.title}
        {p.intel}
      </div>
      <div className="bs-field" style={{ width: FIELD_W, height: FIELD_H }}>
        {/* 상대 자리 (비공개: 빈 칸으로, 내 유닛이 노리는 칸은 붉게) */}
        {[4, 3, 2, 1].map((j) => {
          const at = enemyAt(j)
          const hit = attacks.some((a) => a.enemySlot === j)
          return (
            <div key={`e${j}`} className={`bs-tile enemy${hit ? ' hit' : ''}`} style={{ left: at.x, top: at.y, width: W, height: H, transform: `skewX(${SKEW}deg)` }}>
              <span className="bs-label">
                {civById(p.enemy.civId).name} {j}번
              </span>
            </div>
          )
        })}
        {/* 공격 화살표: 내 칸 → 노리는 상대 칸 */}
        <svg className="bs-arrows" width={FIELD_W} height={FIELD_H} aria-hidden="true">
          <defs>
            <marker id="bs-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="#ff5a3c" />
            </marker>
          </defs>
          {attacks
            .filter((a) => a.enemySlot !== null)
            .map((a, k) => {
              const s = center(mineAt(a.from))
              const e = center(enemyAt(a.enemySlot!))
              return <line key={k} x1={s.x} y1={s.y - 30} x2={e.x} y2={e.y + 8} markerEnd="url(#bs-head)" />
            })}
        </svg>
        {/* 내 자리 4칸 */}
        {slots.map((uid, i) => {
          const at = mineAt(i)
          const c = inst(uid)
          const st = c ? cardStats(c) : null
          const img = c ? unitImage(c) : undefined
          const art = c ? unitArt(c) : undefined
          return (
            <div
              key={i}
              className={`bs-tile mine${held !== null ? ' target' : ''}${c ? ' filled' : ''}${hover === i ? ' over' : ''}`}
              data-bs-slot={i + 1}
              style={{ left: at.x, top: at.y, width: W, height: H, transform: `skewX(${SKEW}deg)` }}
              role="button"
              tabIndex={0}
              onClick={() => !justDragged.current && p.clickSlot(i)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && p.clickSlot(i)}
            >
              <span className="bs-label">{i + 1}번</span>
              {/* 칸 위에 선 유닛: 기울기를 되돌려 똑바로 세우고 오른쪽 위를 바라보게 */}
              {c && st && (
                <span
                  className={`bs-unit${held === c.uid ? ' held' : ''}${drag?.moved && drag.uid === c.uid ? ' dragging' : ''}`}
                  style={{ transform: `skewX(${-SKEW}deg)` }}
                  title={cardText(c)}
                  onPointerDown={(e) => beginDrag(e, c.uid, i, art)}
                >
                  {art ? (
                    <img className="bs-model" src={art} alt={st.name} draggable={false} />
                  ) : (
                    <span className="bs-figure">
                      <Crop src={img} kind="unit" size={78} alt={st.name} />
                      <span className="bs-face" aria-hidden="true">➚</span>
                    </span>
                  )}
                  <span className="bs-name">{st.name}</span>
                  <span className="bs-stats">
                    ♥{st.hp ?? '-'} 🛡{st.def}
                  </span>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    className="bs-remove"
                    title="빼기"
                    aria-label="빼기"
                    onClick={(e) => {
                      e.stopPropagation()
                      p.clear(i)
                    }}
                  >
                    ✕
                  </button>
                </span>
              )}
            </div>
          )
        })}
      </div>
      {/* 손에 든 카드: 눌러 집고 칸을 누르거나, 끌어다 칸에 놓는다 */}
      <div className="bs-hand">
        {usable.length === 0 && <p className="muted">쓸 수 있는 카드가 없습니다.</p>}
        {usable.map((c) => (
          <div key={c.uid} className="bs-hand-card" onPointerDown={(e) => beginDrag(e, c.uid, placed.has(c.uid) ? slots.indexOf(c.uid) : null, unitArt(c) ?? unitImage(c))}>
            <UnitCard
              card={c}
              width={92}
              selected={held === c.uid}
              dim={placed.has(c.uid)}
              onClick={() => !justDragged.current && p.setHeld(held === c.uid ? null : c.uid)}
              title={cardText(c)}
            />
            <small>{placed.has(c.uid) ? `${slots.indexOf(c.uid) + 1}번` : '\u00a0'}</small>
          </div>
        ))}
      </div>
      {drag?.moved && (
        <div className={`bs-ghost${hover === null && drag.from !== null ? ' remove' : ''}`} style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          {drag.img ? <img src={drag.img} alt="" /> : <span>⚔</span>}
        </div>
      )}
      <ConfirmButton className="bs-confirm" hotkey warn={p.leftWarn} onClick={p.onConfirm}>
        ›<small>배치 확정 ({placed.size}장)</small>
      </ConfirmButton>
    </div>,
    document.body,
  )
}
