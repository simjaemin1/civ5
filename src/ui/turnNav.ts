import { useEffect, useRef, useSyncExternalStore } from 'react'

/** 3D 화면 오른쪽 아래 "다음" 화살표가 할 일: 지금 단계 패널이 알려 준다 (배치 확정·연구 넘기기·생산 끝내기·차례 끝내기) */
export interface TurnNext {
  label: string
  /** 있으면 누를 때 한 번 묻는다 */
  warn?: string | null
  disabled?: boolean
  /** 이번 단계에 할 일을 다 했다: 화살표가 빛나 눌러도 된다는 걸 보인다 (사용자 요청) */
  ready?: boolean
  run: () => void
}

let cur: TurnNext | null = null
const subs = new Set<() => void>()
const notify = () => subs.forEach((f) => f())

/** 지금 단계 패널이 매번 부른다. 글·경고·잠김이 바뀔 때만 화살표를 다시 그린다 (할 일 함수는 늘 최신으로) */
export function useTurnNext(next: TurnNext | null) {
  const mine = useRef<TurnNext | null>(null)
  useEffect(() => {
    const prev = cur
    if (next && prev && prev === mine.current && prev.label === next.label && prev.warn === next.warn && prev.disabled === next.disabled && prev.ready === next.ready) {
      prev.run = next.run
      return
    }
    cur = next ? { ...next } : null
    mine.current = cur
    notify()
  })
  useEffect(
    () => () => {
      if (cur && cur === mine.current) {
        cur = null
        notify()
      }
    },
    [],
  )
}

export function useTurnNextValue(): TurnNext | null {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    () => cur,
  )
}
