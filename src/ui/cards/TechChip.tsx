import type { TechDef } from '../../engine'
import { MILITARY_CARDS, WONDER_CARDS } from '../../engine'
import { techCardLines } from '../format'
import { Res } from '../icons'
import { cardImage, registeredCards } from './cardImages'
import { KEY_TECHS } from '../keyTechs'

/** 카드 그림에서 동그란 그림(기호) 자리만 잘라 보여 준다. cx·cy·d는 카드 폭·높이에 대한 비율 */
function Crop({ src, w, h, cx, cy, d, size, alt }: { src?: string; w: number; h: number; cx: number; cy: number; d: number; size: number; alt: string }) {
  if (!src) return <span className="chip-crop none" style={{ width: size, height: size }}>{alt.slice(0, 1)}</span>
  const bw = size / d
  const bh = (bw * h) / w
  return (
    <span
      className="chip-crop"
      role="img"
      aria-label={alt}
      style={{ width: size, height: size, backgroundImage: `url(${src})`, backgroundSize: `${bw}px ${bh}px`, backgroundPosition: `${size / 2 - cx * bw}px ${size / 2 - cy * bh}px` }}
    />
  )
}

const UNIT_FILES = registeredCards('unit')
const unitImage = (id: string) => {
  const f = UNIT_FILES.find((k) => k.startsWith(`${id}.`))
  return f ? cardImage('unit', f) : undefined
}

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
      <Crop src={cardImage('tech', tech.id)} w={309} h={444} cx={0.518} cy={0.378} d={0.36} size={68} alt={tech.name} />
      <span className="tech-chip-name">{tech.name}</span>
      <span className="tech-chip-cost">
        <Res name="science" /> {tech.cost}
      </span>
      {key && <span className="tech-chip-key">✦ {lines.join(' · ')}</span>}
      {(units.length > 0 || wonders.length > 0) && (
        <span className="tech-chip-unlocks">
          {units.map((u) => (
            <span key={u.id} className="tech-chip-unlock">
              <Crop src={unitImage(u.id)} w={340} h={485} cx={0.506} cy={0.381} d={0.37} size={30} alt={u.name} />
              <small>{u.name}</small>
            </span>
          ))}
          {wonders.map((w) => (
            <span key={w.id} className="tech-chip-unlock wonder">
              <Crop src={cardImage('wonder', w.id)} w={685} h={480} cx={0.174} cy={0.75} d={0.234} size={30} alt={w.name} />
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
