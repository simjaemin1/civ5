import { useEffect, useRef, useState } from 'react'

/**
 * 내 차례가 시작되면 화면 가운데에 "내 차례가 되었습니다"를 크게 잠깐 띄운다 (사용자 요청).
 * 남의 차례를 보다가 `mine`이 true가 될 때만 뜬다 (처음 화면을 열었을 때·같은 차례(`turnKey`) 안의 단계 변화에는 뜨지 않음).
 * 화면을 가리지 않도록 누르기는 그대로 통과하고, 2초쯤 뒤 사라진다.
 */
export function MyTurnBanner({ mine, turnKey }: { mine: boolean; turnKey: string }) {
  const [show, setShow] = useState<string | null>(null)
  // 남의 차례를 본 뒤 내 차례로 넘어왔을 때만 띄운다 (이어하기·접속 직후 이미 내 차례면 띄우지 않음)
  const sawOther = useRef(false)
  const lastShown = useRef<string | null>(null)
  useEffect(() => {
    if (!mine) {
      sawOther.current = true
      return
    }
    if (!sawOther.current || lastShown.current === turnKey) return
    lastShown.current = turnKey
    setShow(turnKey)
    const t = setTimeout(() => setShow(null), 2200)
    return () => clearTimeout(t)
  }, [mine, turnKey])
  if (!show) return null
  return (
    <div key={show} className="myturn-banner" role="status" aria-live="assertive">
      <span>▶ 내 차례가 되었습니다</span>
    </div>
  )
}
