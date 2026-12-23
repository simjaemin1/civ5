import { useEffect, useRef } from 'react'

/**
 * PC 우클릭 = 직전 동작 취소. 화면에 떠 있는 것 중 가장 나중에 등록한 곳이 먼저 받는다
 * (도시 건설 → 직전 자리 바꾸기, 일꾼 배치 → 직전에 올리거나 내린 일꾼, 그 밖 → 한 단계 되돌리기).
 * 처리하면 true. 지도를 우클릭으로 끌어 옮긴 경우와 글 입력칸, 손가락(길게 누르기)은 취소하지 않는다.
 */
type Undo = () => boolean

const stack: { current: Undo; priority: number }[] = []
let installed = false
let down: { x: number; y: number } | null = null

function toast() {
  const el = document.createElement('div')
  el.className = 'undo-toast'
  el.textContent = '↶ 취소'
  document.body.appendChild(el)
  setTimeout(() => el.remove(), 700)
}

function install() {
  if (installed) return
  installed = true
  const typing = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest('input, textarea, select, [contenteditable]')
  document.addEventListener('pointerdown', (e) => {
    down = e.pointerType === 'mouse' && e.button === 2 ? { x: e.clientX, y: e.clientY } : null
  }, true)
  document.addEventListener('pointerup', (e) => {
    const d = down
    down = null
    if (!d || e.button !== 2 || typing(e.target)) return
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) return // 우클릭으로 지도를 끌어 옮겼다
    // 우선순위가 높은 것(패널)부터, 같으면 나중에 등록한 것부터
    const order = stack.map((x, i) => ({ x, i })).sort((a, b) => b.x.priority - a.x.priority || b.i - a.i)
    for (const { x } of order) {
      if (x.current()) {
        toast()
        return
      }
    }
  }, true)
  document.addEventListener('contextmenu', (e) => {
    if (!typing(e.target) && stack.length) e.preventDefault() // 브라우저 메뉴 대신 취소
  })
}

/** 우클릭 취소를 받는다. fn은 늘 최신 것을 부른다. priority 0 = 화면 전체의 "한 단계 되돌리기" (패널이 못 받을 때만) */
export function useRightUndo(fn: Undo, priority = 1) {
  const ref = useRef(fn)
  useEffect(() => {
    ref.current = fn
  })
  useEffect(() => {
    install()
    const entry = { current: () => ref.current(), priority }
    stack.push(entry)
    return () => {
      const i = stack.indexOf(entry)
      if (i >= 0) stack.splice(i, 1)
    }
  }, [priority])
}
