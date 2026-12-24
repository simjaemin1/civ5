import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Player, TechDef } from '../engine'
import { MILITARY_CARDS, TECHS, WONDER_CARDS, prereqsMet } from '../engine'
import { ArrowLayer } from './ArrowLayer'
import type { Arrow } from './ArrowLayer'
import { Crop } from './cards/cardCrop'
import { cardImage } from './cards/cardImages'
import { techCardLines } from './format'
import { Res } from './icons'
import { KEY_TECHS } from './keyTechs'
import { rowOf } from './techRows'

const COLS = 10
const ROWS = Math.max(...TECHS.map((t) => rowOf(t.id))) + 1
const GAP_X = 26
const GAP_Y = 10
const HEAD_H = 26

/** 테두리 색으로 보이는 기술 종류 (사용자 요청): 정책을 고르게 해 주는 기술은 보라, 장군을 주는 기술은 빨강, 중요 기술(문자·인쇄기술)은 금빛 */
const POLICY_KINDS = new Set(['policy', 'policyChance', 'setPolicy'])
function techKinds(t: TechDef): string {
  const k: string[] = []
  if (t.effects.some((e) => POLICY_KINDS.has(e.kind))) k.push('pol')
  if (t.effects.some((e) => e.kind === 'general')) k.push('gen')
  if (t.id in KEY_TECHS) k.push('key')
  return k.map((x) => ` k-${x}`).join('')
}

/** 검색어에 맞는 기술: 기술 이름, 그 기술로 생산할 수 있는 병종·불가사의 이름, 효과 글 */
function matches(t: TechDef, q: string): boolean {
  if (t.name.includes(q)) return true
  if (MILITARY_CARDS.some((c) => c.tech === t.id && !c.uniqueOnly && c.name.includes(q))) return true
  if (WONDER_CARDS.some((w) => w.tech === t.id && w.name.includes(q))) return true
  return techCardLines(t).some((l) => l.includes(q))
}

/**
 * 기술표(기호 트리): 카드 대신 기호와 이름만 놓은 칸을 비용 열(왼쪽 → 오른쪽) × 계보 줄로 늘어놓고 선행 기술에서 선을 잇는다 (사용자 요청).
 * 마우스를 올리면(휴대폰은 누르면) 그 기술의 효과·생산 가능 병종·불가사의·선행 기술을 띄운다. 위 검색창에 치면 맞는 기술만 밝게.
 */
export function TechWeb({ player, fit, glow }: { player: Player; fit: { width: number; height: number }; glow?: boolean }) {
  const [q, setQ] = useState('')
  const [tip, setTip] = useState<{ id: string; x: number; y: number; pinned: boolean } | null>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const query = q.trim()
  const hits = query ? TECHS.filter((t) => matches(t, query)) : []
  // 표 전체가 스크롤 없이 창에 들어가는 칸 크기
  const cellW = Math.max(96, Math.floor((fit.width - 72 - (COLS - 1) * GAP_X) / COLS))
  const cellH = Math.max(40, Math.min(70, Math.floor((fit.height - 46 - HEAD_H - ROWS * GAP_Y) / ROWS)))
  const icon = Math.min(cellH - 8, Math.round(cellW * 0.42))
  const arrows: Arrow[] = TECHS.flatMap((t) =>
    (t.prereqs ?? []).map((pre) => ({ from: pre, to: t.id, color: player.techs.includes(pre) ? '#3a9a3e' : '#a08c6a' })),
  )
  const show = (t: TechDef, el: HTMLElement, pinned: boolean) => {
    const r = el.getBoundingClientRect()
    const x = r.right + 300 < window.innerWidth ? r.right + 8 : Math.max(8, r.left - 298)
    setTip({ id: t.id, x, y: Math.max(8, Math.min(r.top, window.innerHeight - 280)), pinned })
  }
  // 바깥을 누르거나 Esc면 고정된 설명을 닫는다
  useEffect(() => {
    if (!tip?.pinned) return
    const outside = (e: PointerEvent) => {
      const el = (e.target as HTMLElement).closest?.('[data-slot]')
      if (!el) setTip(null)
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setTip(null)
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('keydown', key)
    }
  }, [tip?.pinned])
  // 검색하면 첫 번째로 맞는 기술의 설명을 띄운다 (Enter)
  const openFirst = () => {
    const t = hits[0]
    const el = t && wrap.current?.querySelector<HTMLElement>(`[data-slot="${t.id}"]`)
    if (t && el) show(t, el, true)
  }
  // 검색하면 맞는 기술에 불이 들어오고, 첫 번째 기술의 설명을 바로 띄운다 (사용자 요청)
  const first = hits[0]?.id
  useEffect(() => {
    if (!first) return
    const el = wrap.current?.querySelector<HTMLElement>(`[data-slot="${first}"]`)
    const t = TECHS.find((x) => x.id === first)
    if (el && t) show(t, el, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first, query])
  const tipTech = tip && TECHS.find((t) => t.id === tip.id)
  return (
    <div className="techweb" ref={wrap}>
      <div className="techweb-search">
        <input
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setTip(null)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter') openFirst()
            else if (e.key === 'Escape') setQ('')
          }}
          placeholder="🔍 기술 검색 (기술·병종·불가사의 이름, 효과)"
          aria-label="기술 검색"
        />
        <span className="techweb-legend" aria-label="테두리 색">
          <span className="lg pol">정책</span>
          <span className="lg gen">장군</span>
          <span className="lg key">문자·인쇄기술</span>
        </span>
        {query && <small className="muted">{hits.length ? `${hits.length}개 · Enter로 첫 번째 설명` : '맞는 기술이 없습니다'}</small>}
      </div>
      <ArrowLayer arrows={arrows}>
        <div
          className="techweb-grid"
          style={{ gridTemplateColumns: `repeat(${COLS}, ${cellW}px)`, gridTemplateRows: `${HEAD_H}px repeat(${ROWS}, ${cellH}px)`, columnGap: GAP_X, rowGap: GAP_Y }}
        >
          {Array.from({ length: COLS }, (_, i) => (
            <span key={i} className="techweb-head" style={{ gridColumn: i + 1, gridRow: 1 }}>
              <Res name="science" /> {TECHS.find((t) => t.column === i + 1)?.cost}
            </span>
          ))}
          {TECHS.map((t) => {
            const owned = player.techs.includes(t.id)
            const state = owned ? 'owned' : prereqsMet(player, t) ? 'available' : 'locked'
            const hit = query ? hits.includes(t) : null
            return (
              <button
                type="button"
                key={t.id}
                data-slot={t.id}
                className={`techweb-node ${state}${glow && state === 'available' ? ' glow' : ''}${hit === false ? ' dim' : hit ? ' hit' : ''}${t.id in KEY_TECHS ? ' key' : ''}${techKinds(t)}${tip?.id === t.id ? ' on' : ''}`}
                style={{ gridColumn: t.column, gridRow: rowOf(t.id) + 2 }}
                onPointerEnter={(e) => e.pointerType === 'mouse' && !tip?.pinned && show(t, e.currentTarget, false)}
                onPointerLeave={(e) => e.pointerType === 'mouse' && setTip((c) => (c && !c.pinned ? null : c))}
                onClick={(e) => (tip?.id === t.id && tip.pinned ? setTip(null) : show(t, e.currentTarget, true))}
              >
                <Crop src={cardImage('tech', t.id)} id={t.id} kind="tech" size={icon} alt={t.name} />
                <span className="techweb-name">{t.name}</span>
              </button>
            )
          })}
        </div>
      </ArrowLayer>
      {tipTech && tip && createPortal(<TechTip tech={tipTech} player={player} at={tip} />, document.body)}
    </div>
  )
}

/** 기술 설명 창: 효과 전체, 생산할 수 있게 되는 병종·불가사의, 선행 기술, 필요 과학 */
function TechTip({ tech, player, at }: { tech: TechDef; player: Player; at: { x: number; y: number } }) {
  const lines = techCardLines(tech)
  const units = MILITARY_CARDS.filter((c) => c.tech === tech.id && !c.uniqueOnly)
  const wonders = WONDER_CARDS.filter((w) => w.tech === tech.id)
  const pre = (tech.prereqs ?? []).map((id) => TECHS.find((t) => t.id === id)?.name).filter(Boolean)
  const key = tech.id in KEY_TECHS
  const owned = player.techs.includes(tech.id)
  return (
    <span className="tech-chip-tip at techweb-tip" role="tooltip" style={{ left: at.x, top: at.y }}>
      <span className="techweb-tip-head">
        <Crop src={cardImage('tech', tech.id)} id={tech.id} kind="tech" size={48} alt={tech.name} />
        <b>{tech.name}</b>
        <span className="techweb-tip-cost">
          <Res name="science" /> {tech.cost}
        </span>
      </span>
      {owned && <span className="techweb-tip-owned">✔ 연구함</span>}
      {lines.length ? lines.map((l, i) => <span key={i} className={key ? 'key-line' : undefined}>· {l}</span>) : <span className="muted">효과 없음</span>}
      {units.length > 0 && <span>⚔ 병종: {units.map((u) => u.name).join(', ')}</span>}
      {wonders.length > 0 && <span>🏛 불가사의: {wonders.map((w) => w.name).join(', ')}</span>}
      <span className="muted">{pre.length ? `선행: ${pre.join(', ')}` : '선행 기술 없음'}</span>
    </span>
  )
}
