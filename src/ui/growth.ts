/**
 * 식량 정산 미리보기 (규칙서 5장 "식량 정산"): 연구에 쓰고 남은 식량을 일꾼 수와 비교한다.
 *  - 일꾼 수보다 적으면 일꾼 1개를 잃는다 (기근, 자유 정책이면 잃지 않는다)
 *  - 일꾼 수 × 2 이상이면 일꾼 1개를 얻는다 (성장, 행복 한도까지)
 *  - 그 사이면 그대로
 * 식량은 모아 둘 수 없으므로 이번 차례 식량만 본다.
 */
export type GrowthState = 'grow' | 'capped' | 'keep' | 'famine' | 'skip'

export interface Growth {
  state: GrowthState
  /** 이만큼 이상이면 성장 */
  growAt: number
  /** 이보다 적으면 기근 */
  famineBelow: number
}

export function growthOf(o: { food: number; workers: number; total: number; cap: number; liberty: boolean; skip: boolean }): Growth {
  const growAt = o.workers * 2
  const famineBelow = o.workers
  const state: GrowthState = o.skip
    ? 'skip'
    : o.food < o.workers
      ? o.liberty
        ? 'keep'
        : 'famine'
      : o.food >= growAt
        ? o.total < o.cap
          ? 'grow'
          : 'capped'
        : 'keep'
  return { state, growAt, famineBelow }
}
