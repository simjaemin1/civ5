import { createPortal } from 'react-dom'
import { usePrefs } from './prefsStore'

/**
 * 정찰 칸: 일꾼 토큰을 여기로 끌어 놓으면 그 도시의 일꾼 1개로 정찰한다 (타일 덱 맨 위 1장, 나침반이면 2장).
 * 3D 지도 화면에서는 화면 오른쪽 위(옆 패널 왼쪽)에 떠 있다.
 */
export function ScoutSlot({ canScout, busy, compass }: { canScout: { ok: boolean; why?: string }; busy: boolean; compass: boolean }) {
  const floating = usePrefs().prefs.view3d
  const slot = (
    <div className={`scout-slot${floating ? ' floating' : ''}${canScout.ok && !busy ? '' : ' off'}`} {...(canScout.ok && !busy ? { 'data-drop-scout': '' } : {})}>
      <div className="scout-slot-title">🔭 정찰</div>
      <small>{busy ? '정찰에 일꾼 1개를 썼습니다' : canScout.ok ? `일꾼을 끌어 놓으면 덱 맨 위 ${compass ? '2장' : '1장'}을 봅니다` : canScout.why}</small>
    </div>
  )
  return floating ? createPortal(slot, document.body) : slot
}
