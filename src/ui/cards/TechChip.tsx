import type { TechDef } from '../../engine'
import { MILITARY_CARDS, WONDER_CARDS } from '../../engine'
import { techCardLines } from '../format'
import { Res } from '../icons'
import { cardImage } from './cardImages'
import { Crop } from './cardCrop'
import { anyUnitImage } from './unitImage'
import { KEY_TECHS } from '../keyTechs'

interface Props {
  tech: TechDef
  state: 'available' | 'reach' | 'off'
  onClick: () => void
}

/**
 * 연구 창(3D 화면)의 기술 한 개: 카드 대신 기호·이름·과학 비용, 생산할 수 있게 되는 병종과 불가사의만 보인다.
 * 마우스를 올리면 카드의 모든 효과(행복 증가, 산출 증가 등)를 설명 창으로 띄운다 (사용자 요청).
 */
export function TechChip({ tech, state, onClick }: Props) {
  const units = MILITARY_CARDS.filter((c) => c.tech === tech.id && !c.uniqueOnly)
  const wonders = WONDER_CARDS.filter((w) => w.tech === tech.id)
  const lines = techCardLines(tech)
  // 중요 기술(문자·인쇄기술): 설명 글자를 금빛으로 눈에 띄게 (사용자 결정)
  const key = tech.id in KEY_TECHS
  return (
    <button type="button" className={`tech-chip ${state}${key ? ' key' : ''}`} disabled={state === 'off'} onClick={onClick}>
      <Crop src={cardImage('tech', tech.id)} kind="tech" size={68} alt={tech.name} />
      <span className="tech-chip-name">{tech.name}</span>
      <span className="tech-chip-cost">
        <Res name="science" /> {tech.cost}
      </span>
      {key && <span className="tech-chip-key">✦ {lines.join(' · ')}</span>}
      {(units.length > 0 || wonders.length > 0) && (
        <span className="tech-chip-unlocks">
          {units.map((u) => (
            <span key={u.id} className="tech-chip-unlock">
              <Crop src={anyUnitImage(u.id)} kind="unit" size={30} alt={u.name} />
              <small>{u.name}</small>
            </span>
          ))}
          {wonders.map((w) => (
            <span key={w.id} className="tech-chip-unlock wonder">
              <Crop src={cardImage('wonder', w.id)} kind="wonder" size={30} alt={w.name} />
              <small>{w.name}</small>
            </span>
          ))}
        </span>
      )}
      <span className="tech-chip-tip" role="tooltip">
        <b>{tech.name}</b>
        {lines.length ? lines.map((l, i) => <span key={i} className={key ? 'key-line' : undefined}>· {l}</span>) : <span className="muted">효과 없음</span>}
      </span>
    </button>
  )
}
