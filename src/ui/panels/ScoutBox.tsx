import { useState } from 'react'
import { TileView } from '../TileView'
import { CityTag } from '../icons'
import { scoutedCards } from '../../engine'
import type { PanelProps } from './types'

/**
 * 정찰한 타일과 맡아둔 타일. 정찰·돌려보내기는 배치 단계에서만 하고, 맡아두기는 연구·생산 단계에서도 된다.
 * 돌려보내면 일꾼이 돌아와 그 차례에도 쓸 수 있다 (규칙서 9장).
 */
export function ScoutBox({
  game,
  player,
  dispatch,
  canScout,
  noButton,
}: PanelProps & { canScout?: { ok: boolean; why?: string; cities?: { id: number; free: number }[] }; noButton?: boolean }) {
  // 일꾼 배치 화면은 정찰 버튼 대신 정찰 칸(ScoutSlot)에 일꾼을 끌어 놓는다
  const placePhase = game.phase === 'place' && !noButton
  const listPhase = game.phase === 'place'
  // 도시가 둘 이상이면 정찰을 누를 때 어느 도시의 일꾼을 쓸지 고른다 (남는 일꾼이 없는 도시는 흐리게)
  const [asking, setAsking] = useState(false)
  if (!player.scouted && !player.held && !listPhase) return null
  const cities = canScout?.ok ? canScout.cities : undefined
  const seen = scoutedCards(player)
  return (
    <div className="row scout-box">
      {placePhase && !player.scouting && !player.held && (
        <button
          disabled={!canScout?.ok}
          onClick={() => (cities ? setAsking(!asking) : dispatch({ type: 'scout' }))}
          title={canScout?.why ?? (player.techs.includes('compass') ? '일꾼 1개로 타일 덱 맨 위 카드 2장을 봅니다 (나침반). 본 뒤에는 그 전으로 되돌릴 수 없습니다.' : '일꾼 1개로 타일 덱 맨 위 카드 1장을 봅니다. 본 뒤에는 그 전으로 되돌릴 수 없습니다.')}
        >
          🔭 정찰
        </button>
      )}
      {placePhase && cities && asking && !player.scouting && !player.held && (
        <span className="row scout-cities">
          <small>어느 도시의 일꾼으로?</small>
          {cities.map((c) => (
            <button
              key={c.id}
              disabled={c.free < 1}
              onClick={() => {
                setAsking(false)
                dispatch({ type: 'scout', cityId: c.id })
              }}
              title={c.free < 1 ? `도시 ${c.id + 1}에는 남는 일꾼이 없습니다` : `도시 ${c.id + 1}의 일꾼 1개로 정찰합니다`}
            >
              <CityTag id={c.id} /> 도시 {c.id + 1}
            </button>
          ))}
          <button onClick={() => setAsking(false)}>취소</button>
        </span>
      )}
      {placePhase && canScout?.ok && !asking && !player.scouting && !player.held && <small className="muted">일꾼 1을 사용합니다</small>}
      {placePhase && canScout && !canScout.ok && !player.scouting && !player.held && <small className="muted">{canScout.why}</small>}
      {seen.length > 0 && (
        <span className="row">
          <b>{player.held ? '덱에 돌아갈 타일:' : `정찰한 타일${seen.length > 1 ? ' (나침반: 2장 중 1장)' : ''}:`}</b>
          {seen.map((card) => (
            <span key={card.id} className="scout-pick">
              <div style={{ width: 120 }}>
                <TileView card={card} player={player} />
              </div>
              {!player.held && (
                <button onClick={() => dispatch({ type: 'holdScouted', tileId: card.id })} title="다음에 새 타일을 얻을 때 이 타일을 가져옵니다. 일꾼 1개가 묶입니다.">
                  📌 맡아두기
                </button>
              )}
            </span>
          ))}
          <small className="muted">{player.held ? '차례가 끝나면 덱에 돌아갑니다' : seen.length > 1 ? '맡아두지 않은 타일은 차례가 끝날 때 덱에 돌아갑니다' : '맡아두지 않으면 차례가 끝날 때 덱에 돌아갑니다'}</small>
        </span>
      )}
      {player.held && (
        <span className="row">
          <b>맡아둔 타일:</b>
          <div style={{ width: 120 }}>
            <TileView card={player.held} player={player} />
          </div>
          {placePhase && (
            <button onClick={() => dispatch({ type: 'releaseHeld' })} title="덱에 돌려넣고 일꾼을 돌려받습니다. 돌아온 일꾼은 이번 차례에도 쓸 수 있습니다.">
              돌려보내기 (일꾼 1개 돌아옴)
            </button>
          )}
        </span>
      )}
    </div>
  )
}
