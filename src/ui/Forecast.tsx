import { createPortal } from 'react-dom'
import type { TurnYields } from '../engine'
import { CityTag, Res } from './icons'
import { usePrefs } from './prefsStore'

/**
 * "예상" 창: 이번 배치로 얻을 산출을 기호로 세로로 늘어놓는다 (식량 → 망치 → 금 → 과학).
 * 식량·망치는 도시마다, 금·과학은 문명 전체. 3D 지도 화면에서는 왼쪽 위 명령 창 바로 오른쪽에 뜬다.
 */
export function Forecast({ y }: { y: TurnYields }) {
  const floating = usePrefs().prefs.view3d
  const many = y.cities.length > 1
  const box = (
    <aside className={`forecast${floating ? ' floating' : ''}`} aria-label="예상 산출">
      <div className="forecast-title">예상</div>
      {many && (
        <div className="forecast-row head">
          <span />
          {y.cities.map((c) => (
            <span key={c.cityId}>
              <CityTag id={c.cityId} />
            </span>
          ))}
        </div>
      )}
      <div className="forecast-row">
        <Res name="food" />
        {y.cities.map((c) => (
          <b key={c.cityId}>{c.food}</b>
        ))}
      </div>
      <div className="forecast-row">
        <Res name="hammer" />
        {y.cities.map((c) => (
          <b key={c.cityId}>{c.hammer}</b>
        ))}
      </div>
      <div className="forecast-row">
        <Res name="gold" />
        <b className="wide">{y.gold}</b>
      </div>
      <div className="forecast-row">
        <Res name="science" />
        <b className="wide">{y.science}</b>
      </div>
    </aside>
  )
  return floating ? createPortal(box, document.body) : box
}
