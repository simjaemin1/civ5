import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * 칸(버튼)에 마우스를 올리거나 초점이 가면 뜨는 설명 창. 화면 위에 따로 띄워 스크롤되는 왼쪽 창에서도 잘리지 않는다.
 * 칸 오른쪽에, 자리가 없으면 왼쪽에. 부모 요소에 붙는다.
 */
export function ChipTip({ children }: { children: ReactNode }) {
  const anchor = useRef<HTMLSpanElement>(null)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => {
    const el = anchor.current?.parentElement
    if (!el) return
    const show = () => {
      const r = el.getBoundingClientRect()
      const x = r.right + 252 < window.innerWidth ? r.right + 8 : Math.max(8, r.left - 248)
      setAt({ x, y: Math.max(8, Math.min(r.top, window.innerHeight - 240)) })
    }
    const hide = () => setAt(null)
    el.addEventListener('mouseenter', show)
    el.addEventListener('mouseleave', hide)
    el.addEventListener('focus', show)
    el.addEventListener('blur', hide)
    return () => {
      el.removeEventListener('mouseenter', show)
      el.removeEventListener('mouseleave', hide)
      el.removeEventListener('focus', show)
      el.removeEventListener('blur', hide)
    }
  }, [])
  return (
    <span ref={anchor} hidden>
      {at &&
        createPortal(
          <span className="tech-chip-tip at" role="tooltip" style={{ left: at.x, top: at.y }}>
            {children}
          </span>,
          document.body,
        )}
    </span>
  )
}
