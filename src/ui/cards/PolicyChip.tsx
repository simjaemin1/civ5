import type { PolicyId } from '../../engine'
import { POLICIES } from '../../engine'
import { cardImage } from './cardImages'
import { Crop } from './cardCrop'
import { ChipTip } from './ChipTip'

/** 띠에 적는 짧은 효과 (자세한 규칙 글은 기호에 마우스를 올리면 뜬다. 규칙은 POLICIES의 desc 그대로) */
const SHORT: Record<PolicyId, string[]> = {
  tradition: ['고른 차례 식량 정산 없음', '일꾼 3 버리면 문화 +2'],
  aesthetics: ['고를 때마다 문화 +1'],
  despotism: ['고를 때마다 장군 +1', '시행 중 선전포고에 일꾼 불필요'],
  regime: ['고른 차례 식량 정산 없음', '일꾼 +4 (행복 넘으면 버림)'],
  liberty: ['시행 중 식량이 모자라도 일꾼 유지'],
  rationalism: ['시행 중 매 차례 과학 +4'],
  equality: ['시행 중 매 턴 문화 3당 관광 +1'],
  diplomacy: ['시행 중 행복 +2'],
}

interface Props {
  policy: PolicyId
  active?: boolean
  /** 이 사람에게 맞춘 한 줄 (예: "일꾼 2개라 문화 2는 못 받음") */
  note?: string
  onClick: () => void
}

/** 3D 화면 정책 고르기: 기술 연구 창처럼 띠 한 줄 (왼쪽 기호·이름, 오른쪽 짧은 효과) (사용자 요청) */
export function PolicyChip({ policy, active, note, onClick }: Props) {
  const def = POLICIES[policy]
  return (
    <button type="button" className={`tech-chip tech-row policy-row${active ? ' active' : ''}`} onClick={onClick}>
      <span className="tr-id">
        <Crop src={cardImage('policy', policy)} id={policy} kind="policy" size={64} alt={`${def.name} 정책`} />
        <span className="tech-chip-name">{def.name}</span>
        <ChipTip>
          <b>{def.name} 정책</b>
          <span>· {def.desc}</span>
        </ChipTip>
      </span>
      <span className="tr-body">
        {SHORT[policy].map((l) => (
          <span key={l} className="policy-line">
            {l}
          </span>
        ))}
        {note && <small className="muted">{note}</small>}
      </span>
      {active && <span className="tr-cost policy-now">시행 중</span>}
    </button>
  )
}
