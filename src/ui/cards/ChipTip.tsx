import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

// 한 번에 설명 창 하나만: 새로 열면 다른 것은 닫는다
const CLOSE = 'civ5-chiptip-close'

/**
 * 부모 요소(기호와 이름 자리)를 누르면 뜨는 설명 창 (컴퓨터도 마우스를 올리는 대신 누르면, 사용자 요청).
 * 누른 것이 바깥 칸(기술 연구·생산 버튼)까지 가지 않게 막는다. 한 번 더 누르거나 다른 곳을 누르면 닫힌다.
 * 화면 위에 따로 띄워 스크롤되는 왼쪽 창에서도 잘리지 않는다. 칸 오른쪽에, 자리가 없으면 왼쪽에.
 */
export function ChipTip({ children }: { children: ReactNode }) {
  const anchor = useRef<HTMLSpanElement>(null)
  const tip = useRef<HTMLSpanElement>(null)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => {
    const el = anchor.current?.parentElement
    if (!el) return
    el.classList.add('tip-hit')
    const toggle = (e: MouseEvent) => {
      e.stopPropagation()
      e.preventDefault()
      setAt((cur) => {
        if (cur) return null
        window.dispatchEvent(new CustomEvent(CLOSE, { detail: el }))
        const r = el.getBoundingClientRect()
        const x = r.right + 252 < window.innerWidth ? r.right + 8 : Math.max(8, r.left - 248)
        return { x, y: Math.max(8, Math.min(r.top, window.innerHeight - 240)) }
      })
    }
    const other = (e: Event) => {
      if ((e as CustomEvent).detail !== el) setAt(null)
    }
    const outside = (e: PointerEvent) => {
      const t = e.target as Node
      if (!el.contains(t) && !tip.current?.contains(t)) setAt(null)
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setAt(null)
    el.addEventListener('click', toggle)
    window.addEventListener(CLOSE, other)
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', key)
    return () => {
      el.removeEventListener('click', toggle)
      window.removeEventListener(CLOSE, other)
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('keydown', key)
    }
  }, [])
  return (
    <span ref={anchor} hidden>
      {at &&
        createPortal(
          <span ref={tip} className="tech-chip-tip at" role="tooltip" style={{ left: at.x, top: at.y }}>
            {children}
          </span>,
          document.body,
        )}
    </span>
  )
}
