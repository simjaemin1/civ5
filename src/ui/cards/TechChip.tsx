import type { Player, TechDef } from '../../engine'
import { MILITARY_CARDS, RESOURCES, TECHS, WONDER_CARDS, prereqsMet } from '../../engine'
import { techCardLines } from '../format'
import { Icon, Res } from '../icons'
import { RESOURCE_ICON, RESOURCE_IMG } from '../resourceIcons'
import { cardImage } from './cardImages'
import { Crop } from './cardCrop'
import { anyUnitImage } from './unitImage'
import { KEY_TECHS } from '../keyTechs'
import { ChipTip } from './ChipTip'

interface Props {
  tech: TechDef
  state: 'available' | 'reach' | 'off'
  onClick: () => void
  /** 연구하는 사람 (이걸 배우면 다음에 열리는 기술을 띠 오른쪽에 보인다) */
  player?: Player
  /** 기호 크기 (기술이 많으면 작게 해서 연구 창이 스크롤 없이 한 화면에 들어가게) */
  size?: number
}

/**
 * 연구 창(3D 화면)의 기술 한 개: 카드 대신 기호·이름·과학 비용, 생산할 수 있게 되는 병종과 불가사의만 보인다.
 * 기호를 누르면 카드의 모든 효과(행복 증가, 산출 증가 등)를 설명 창으로 띄운다 (사용자 요청).
 */
export function TechChip({ tech, state, onClick, player, size = 64 }: Props) {
  const units = MILITARY_CARDS.filter((c) => c.tech === tech.id && !c.uniqueOnly)
  const wonders = WONDER_CARDS.filter((w) => w.tech === tech.id)
  const lines = techCardLines(tech)
  // 중요 기술(문자·인쇄기술): 설명 글자를 금빛으로 눈에 띄게 (사용자 결정)
  const key = tech.id in KEY_TECHS
  // 이 기술을 배우면 새로 연구할 수 있게 되는 기술 (사용자 요청: 다음에 배울 수 있는 기술을 오른쪽에)
  const after = player ? { ...player, techs: [...player.techs, tech.id] } : null
  const next = player && after ? TECHS.filter((t) => t.id !== tech.id && !prereqsMet(player, t) && prereqsMet(after, t)) : []
  // 얻는 것: 사치 자원(그 타일이 있으면 행복 +1), 산출이 느는 자원, 보유하는 동안 행복 (사용자 요청: 자원 기호 + "행복 +1")
  // 내 영토에 그 자원 타일이 있어 실제로 받는 것만 보인다 (사용자 요청). 전체 효과는 기호를 누르면
  const owned = new Set(player ? player.cities.flatMap((c) => c.tiles.map((t) => t.card.resource).filter((r): r is string => !!r)) : Object.keys(RESOURCES))
  const lux = Object.entries(RESOURCES).filter(([id, r]) => r.luxuryTech === tech.id && owned.has(id))
  // 같은 보너스(예: 밀·바나나·사슴 식량 +1)는 한 줄로 묶는다
  const boosts: { ids: [string, string][]; b: { yield: Partial<Record<'food' | 'hammer' | 'gold' | 'science', number>> } }[] = []
  for (const [id, r] of Object.entries(RESOURCES).filter(([id]) => owned.has(id)))
    for (const b of (r.boosts ?? []).filter((x) => x.tech === tech.id)) {
      const same = boosts.find((g) => JSON.stringify(g.b.yield) === JSON.stringify(b.yield))
      if (same) same.ids.push([id, r.name])
      else boosts.push({ ids: [[id, r.name]], b })
    }
  const happy = tech.effects.reduce((n, e) => n + (e.kind === 'happiness' ? e.amount : 0), 0)
  return (
    <button
      type="button"
      className={`tech-chip tech-row ${state}${key ? ' key' : ''}`}
      aria-disabled={state === 'off'}
      onClick={() => state !== 'off' && onClick()}
    >
      {/* 왼쪽: 기호와 그 아래 이름. 나머지 설명은 오른쪽에 (사용자 요청: 카드 모양으로 만들지 않는다) */}
      <span className="tr-id">
        <Crop src={cardImage('tech', tech.id)} id={tech.id} kind="tech" size={size} alt={tech.name} />
        <span className="tech-chip-name">{tech.name}</span>
        {/* 정확한 전체 효과는 기호(와 이름)를 누를 때만 (사용자 요청) */}
        <ChipTip>
          <b>{tech.name}</b>
          {lines.length ? lines.map((l, i) => <span key={i} className={key ? 'key-line' : undefined}>· {l}</span>) : <span className="muted">효과 없음</span>}
        </ChipTip>
      </span>
      <span className="tr-body">
      {key && <span className="tech-chip-key">✦ {lines.join(' · ')}</span>}
      {(lux.length > 0 || boosts.length > 0 || happy > 0) && (
        <span className="tech-chip-gains">
          {lux.length > 0 && (
            <span className="tech-chip-gain">
              {lux.map(([id, r]) => <ResMark key={id} id={id} name={r.name} />)}
              <small>
                <Icon name="happy" size={16} title="행복" /> 행복 +1
              </small>
            </span>
          )}
          {boosts.map(({ ids, b }) => (
            <span key={ids[0][0]} className="tech-chip-gain">
              {ids.map(([id, name]) => <ResMark key={id} id={id} name={name} />)}
              <small>
                {(['food', 'hammer', 'gold', 'science'] as const)
                  .filter((k) => (b.yield[k] ?? 0) !== 0)
                  .map((k) => (
                    <span key={k} className="gain-y">
                      <Res name={k} />+{b.yield[k]}
                    </span>
                  ))}
              </small>
            </span>
          ))}
          {happy > 0 && (
            <span className="tech-chip-gain">
              <small>
                <Icon name="happy" size={16} title="행복" /> 행복 +{happy}
              </small>
            </span>
          )}
        </span>
      )}
      {(units.length > 0 || wonders.length > 0) && (
        <span className="tech-chip-unlocks">
          {units.map((u) => (
            <span key={u.id} className="tech-chip-unlock">
              <Crop src={anyUnitImage(u.id)} kind="unit" size={38} alt={u.name} />
              <small>{u.name}</small>
            </span>
          ))}
          {wonders.map((w) => (
            <span key={w.id} className="tech-chip-unlock wonder">
              <Crop src={cardImage('wonder', w.id)} kind="wonder" size={38} alt={w.name} />
              <small>{w.name}</small>
            </span>
          ))}
        </span>
      )}
      </span>
      {next.length > 0 && (
        <span className="tr-next" title="이 기술을 배우면 연구할 수 있게 되는 기술">
          <small>다음 ▸</small>
          {next.map((t) => (
            <span key={t.id} className="tr-next-item">
              <Crop src={cardImage('tech', t.id)} id={t.id} kind="tech" size={30} alt={t.name} />
              <small>{t.name}</small>
            </span>
          ))}
        </span>
      )}
      {/* 과학 비용은 띠 맨 오른쪽 (사용자 요청) */}
      <span className="tech-chip-cost tr-cost">
        <Res name="science" /> {tech.cost}
      </span>
    </button>
  )
}

/** 자원 기호 하나 (그림이 있으면 그림, 없으면 그림 문자). 마우스를 올리면 이름 */
function ResMark({ id, name }: { id: string; name: string }) {
  const img = RESOURCE_IMG[id]
  return img ? <img className="res-mark" src={img} alt={name} title={name} /> : <span className="res-mark" title={name}>{RESOURCE_ICON[id] ?? '◆'}</span>
}
