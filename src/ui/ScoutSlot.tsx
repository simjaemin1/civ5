import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { Player, TileCard } from '../engine'
import { scoutedCards } from '../engine'
import { usePrefs } from './prefsStore'
import { TileView } from './TileView'
import { Worker } from './WorkerTray'
import { useWorkerToken } from './useWorkerToken'

interface Props {
  player: Player
  round: number
  canScout: { ok: boolean; why?: string }
  compass: boolean
  /** 정찰한 카드 중 이 카드를 맡아둔다 (나침반으로 2장을 봤을 때 고른다) */
  onHold: (tileId: number) => void
  /** 맡아둔 타일을 덱에 돌려보내고 일꾼을 돌려받는다 */
  onRelease: () => void
}

/**
 * 정찰 칸: 일꾼 토큰을 여기로 끌어 놓으면 그 도시의 일꾼 1개로 정찰하고, 본 타일을 맡아둔다 (나침반이면 2장 중 1장을 고른다).
 * 맡아둔 타일은 다음 차례까지 이 칸에 놓이고, 그 위의 일꾼은 검게 변해 움직이지 못한다.
 * 다음 차례가 되면 일꾼이 제 색을 되찾고, 끌어서 칸 밖으로 빼면 "이 일꾼을 돌리면 해당 타일을 기억할 수 없습니다" 확인 뒤 타일을 돌려보낸다.
 * 3D 지도 화면에서는 화면 오른쪽 위(옆 패널 왼쪽)에 떠 있다.
 */
export function ScoutSlot({ player, round, canScout, compass, onHold, onRelease }: Props) {
  const floating = usePrefs().prefs.view3d
  const url = useWorkerToken()
  const [drag, setDrag] = useState<{ x: number; y: number; id: number } | null>(null)
  const [ask, setAsk] = useState(false)
  const held = player.held
  const seen = held ? [] : scoutedCards(player)
  // 이번 차례에 정찰한 일꾼은 다음 차례까지 묶여 있다 (검게). 다음 차례에는 끌어서 돌려받을 수 있다
  const locked = player.scoutedRound === round
  const free = !held && !player.scouting
  const open = free && canScout.ok

  const worker = (canDrag: boolean) => (
    <span
      className={`scout-worker${canDrag ? ' live' : ' locked'}`}
      title={canDrag ? '끌어서 칸 밖으로 빼면 일꾼을 돌려받습니다 (맡아둔 타일은 덱으로 돌아갑니다)' : '정찰한 일꾼: 다음 차례까지 움직일 수 없습니다'}
      onPointerDown={(e) => {
        if (!canDrag || e.button !== 0) return
        e.preventDefault()
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
        setDrag({ x: e.clientX, y: e.clientY, id: e.pointerId })
      }}
      onPointerMove={(e) => drag && e.pointerId === drag.id && setDrag({ ...drag, x: e.clientX, y: e.clientY })}
      onPointerUp={(e) => {
        if (!drag || e.pointerId !== drag.id) return
        setDrag(null)
        const inside = document.elementFromPoint(e.clientX, e.clientY)?.closest('.scout-slot')
        if (!inside) setAsk(true)
      }}
      onPointerCancel={() => setDrag(null)}
    >
      <Worker url={url} size={46} />
    </span>
  )
  const card = (c: TileCard, pick: boolean) => (
    <div key={c.id} className="scout-card">
      <div style={{ width: 110 }}>
        <TileView card={c} player={player} />
      </div>
      {pick && (
        <button className="primary" onClick={() => onHold(c.id)} title="다음에 새 타일을 얻을 때 이 타일을 가져옵니다">
          📌 맡아두기
        </button>
      )}
    </div>
  )

  const slot = (
    <div className={`scout-slot${floating ? ' floating' : ''}${open ? '' : ' off'}${held || seen.length ? ' has-tile' : ''}`} {...(open ? { 'data-drop-scout': '' } : {})}>
      <div className="scout-slot-title">🔭 정찰</div>
      {held ? (
        <>
          <div className="scout-held">
            {card(held, false)}
            {worker(!locked)}
          </div>
          <small>{locked ? '맡아둔 타일 · 일꾼은 다음 차례까지 쉽니다' : '맡아둔 타일 · 일꾼을 끌어 빼면 돌려받습니다'}</small>
        </>
      ) : seen.length ? (
        <>
          <div className="scout-held">
            <div className="row scout-cards">{seen.map((c) => card(c, true))}</div>
            {worker(false)}
          </div>
          <small>{seen.length > 1 ? '나침반: 2장 중 맡아둘 1장을 고르세요' : '📌 맡아두기를 누르면 이 타일을 맡아둡니다'}</small>
        </>
      ) : (
        <small>{player.scouting ? '정찰에 일꾼 1개를 썼습니다' : canScout.ok ? `일꾼을 끌어 놓으면 덱 맨 위 ${compass ? '2장' : '1장'}을 보고 맡아둡니다` : canScout.why}</small>
      )}
      {drag &&
        createPortal(
          <div className="token-ghost" style={{ left: drag.x, top: drag.y }}>
            <Worker url={url} size={64} />
          </div>,
          document.body,
        )}
      {ask &&
        createPortal(
          <div className="scout-ask-back" onPointerDown={(e) => e.target === e.currentTarget && setAsk(false)}>
            <div className="scout-ask" role="alertdialog" aria-label="맡아둔 타일 확인">
              <p>
                🔭 <b>이 일꾼을 돌리면 해당 타일을 기억할 수 없습니다.</b>
              </p>
              <div className="row">
                <button
                  className="primary"
                  autoFocus
                  onClick={() => {
                    setAsk(false)
                    onRelease()
                  }}
                >
                  확인
                </button>
                <button onClick={() => setAsk(false)}>취소</button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
  return floating ? createPortal(slot, document.body) : slot
}
