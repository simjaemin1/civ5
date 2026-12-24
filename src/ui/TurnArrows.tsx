import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useTurnNextValue } from './turnNav'

/**
 * 3D 화면 왼쪽 아래 "뒤로"(이번 차례의 마지막 행동 되돌리기)와 오른쪽 아래 "다음"(지금 단계를 마치고 다음 행동으로) 화살표 (사용자 요청).
 * 다음 화살표가 할 일은 지금 단계 패널이 useTurnNext로 알려 준다.
 */
export function TurnArrows({ onBack, backCount }: { onBack: () => void; backCount: number }) {
  const next = useTurnNextValue()
  const [ask, setAsk] = useState<string | null>(null)
  return (
    <>
      <button className="world-step prev" disabled={backCount === 0} onClick={onBack} title="이번 차례에 한 마지막 행동을 되돌립니다 (PC: 우클릭)" aria-label="뒤로">
        ‹<small>뒤로{backCount > 0 ? ` (${backCount})` : ''}</small>
      </button>
      <button
        className={`world-step next${next?.ready && !next.disabled ? ' ready' : ''}`}
        disabled={!next || next.disabled}
        onClick={() => {
          if (!next) return
          if (next.warn) setAsk(next.warn)
          else next.run()
        }}
        title={next?.label ?? '지금은 넘길 단계가 없습니다'}
        aria-label="다음"
      >
        ›<small>{next?.label ?? '다음'}</small>
      </button>
      {ask &&
        createPortal(
          <div className="scout-ask-back" onPointerDown={(e) => e.target === e.currentTarget && setAsk(null)}>
            <div className="scout-ask" role="alertdialog" aria-label="다음 단계 확인">
              <p>⚠ {ask}</p>
              <div className="row">
                <button
                  className="primary"
                  autoFocus
                  onClick={() => {
                    setAsk(null)
                    next?.run()
                  }}
                >
                  그래도 진행
                </button>
                <button onClick={() => setAsk(null)}>취소</button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
