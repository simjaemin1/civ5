import { createPortal } from 'react-dom'
import type { Player, TurnYields } from '../engine'
import { happiness, totalWorkers } from '../engine'
import { growthOf } from './growth'
import { CityTag, Res } from './icons'
import { usePrefs } from './prefsStore'

/**
 * "예상" 창: 이번 배치로 얻을 산출을 기호로 세로로 늘어놓는다 (식량 → 망치 → 금 → 과학).
 * 식량·망치는 도시마다, 금·과학은 문명 전체. 3D 지도 화면에서는 왼쪽 위 명령 창 바로 오른쪽에 뜬다.
 */
export function Forecast({ y, player, skip = false, corner = false, pushed = false }: { y: TurnYields; player?: Player; skip?: boolean; corner?: boolean; pushed?: boolean }) {
  const floating = usePrefs().prefs.view3d
  const many = y.cities.length > 1
  // 식량 뒤에 이 배치로 어떻게 되는지 (성장/유지/기근) 괄호로 (사용자 요청)
  const fate = (cityId: number, food: number): { text: string; cls: string } | null => {
    if (!player) return null
    const c = player.cities.find((x) => x.id === cityId)
    if (!c) return null
    const g = growthOf({ food, workers: c.workers, total: totalWorkers(player), cap: happiness(player), liberty: player.policy === 'liberty', skip })
    return g.state === 'grow' ? { text: '성장', cls: 'grow' } : g.state === 'famine' ? { text: '기근', cls: 'famine' } : g.state === 'skip' ? { text: '정산 없음', cls: 'keep' } : g.state === 'capped' ? { text: '행복 부족', cls: 'famine' } : { text: '유지', cls: 'keep' }
  }
  const box = (
    <aside className={`forecast${floating ? ' floating' : ''}${corner ? ' corner' : ''}${pushed ? ' pushed' : ''}`} aria-label="예상 산출">
      <div className="forecast-title">예상</div>
      {/* 숫자는 한 줄로 세운다: 기호 | (도시마다) 숫자 · 성장 글씨 칸 (사용자 요청) */}
      <div className="fc-grid" style={{ gridTemplateColumns: `auto repeat(${y.cities.length}, auto auto)` }}>
        {many && (
          <div className="forecast-row head">
            <span />
            {y.cities.map((c) => (
              <span key={c.cityId} className="fc-cell">
                <CityTag id={c.cityId} />
                <i />
              </span>
            ))}
          </div>
        )}
        <div className="forecast-row">
          <Res name="food" />
          {y.cities.map((c) => {
            const f = fate(c.cityId, c.food)
            return (
              <span key={c.cityId} className="fc-cell">
                <b>{c.food}</b>
                {f ? <small className={`fc-fate ${f.cls}`}>({f.text})</small> : <i />}
              </span>
            )
          })}
        </div>
        <div className="forecast-row">
          <Res name="hammer" />
          {y.cities.map((c) => (
            <span key={c.cityId} className="fc-cell">
              <b>{c.hammer}</b>
              <i />
            </span>
          ))}
        </div>
        {(['gold', 'science'] as const).map((k) => (
          <div key={k} className="forecast-row">
            <Res name={k} />
            {y.cities.map((c, i) => (
              <span key={c.cityId} className="fc-cell">
                <b>{i === 0 ? y[k] : ''}</b>
                <i />
              </span>
            ))}
          </div>
        ))}
      </div>
    </aside>
  )
  return floating ? createPortal(box, document.body) : box
}
