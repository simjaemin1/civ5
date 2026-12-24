import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * 마우스를 올리면(휴대폰은 누르면) 뜨는 설명 창. 감싼 요소 오른쪽에, 자리가 없으면 왼쪽에 화면 위로 띄운다.
 * 누르면 고정되고, 다시 누르거나 바깥을 누르면 닫힌다.
 */
export function HoverTip({ tip, children, className }: { tip: ReactNode; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [at, setAt] = useState<{ x: number; y: number; pinned: boolean } | null>(null)
  const place = (pinned: boolean) => {
    const r = ref.current!.getBoundingClientRect()
    const x = r.right + 300 < window.innerWidth ? r.right + 8 : Math.max(8, r.left - 298)
    setAt({ x, y: Math.max(8, Math.min(r.top, window.innerHeight - 200)), pinned })
  }
  useEffect(() => {
    if (!at?.pinned) return
    const outside = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setAt(null)
    window.addEventListener('pointerdown', outside, true)
    return () => window.removeEventListener('pointerdown', outside, true)
  }, [at?.pinned])
  return (
    <span
      ref={ref}
      className={`tip-hit${className ? ` ${className}` : ''}`}
      onPointerEnter={(e) => e.pointerType === 'mouse' && !at?.pinned && place(false)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setAt((c) => (c && !c.pinned ? null : c))}
      onClick={() => (at?.pinned ? setAt(null) : place(true))}
    >
      {children}
      {at &&
        createPortal(
          <span className="tech-chip-tip at" role="tooltip" style={{ left: at.x, top: at.y }}>
            {tip}
          </span>,
          document.body,
        )}
    </span>
  )
}
