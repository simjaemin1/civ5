import { describe, expect, it } from 'vitest'
import { growthOf } from '../growth'

const base = { total: 2, cap: 5, liberty: false, skip: false }

describe('식량 정산 미리보기 (규칙서 예시)', () => {
  it('일꾼 2, 식량 1 → 기근 (일꾼 수보다 적음)', () => {
    expect(growthOf({ ...base, food: 1, workers: 2 })).toEqual({ state: 'famine', growAt: 4, famineBelow: 2 })
  })
  it('일꾼 2, 식량 3 → 유지', () => {
    expect(growthOf({ ...base, food: 3, workers: 2 }).state).toBe('keep')
  })
  it('일꾼 2, 식량 4 → 성장 (일꾼 수 × 2 이상)', () => {
    expect(growthOf({ ...base, food: 4, workers: 2 }).state).toBe('grow')
  })
  it('일꾼 0이면 식량 0이어도 성장', () => {
    expect(growthOf({ ...base, food: 0, workers: 0, total: 0 }).state).toBe('grow')
  })
  it('행복 한도에 닿으면 식량이 넉넉해도 늘지 않는다', () => {
    expect(growthOf({ ...base, food: 9, workers: 2, total: 5 }).state).toBe('capped')
  })
  it('자유 정책이면 모자라도 잃지 않는다', () => {
    expect(growthOf({ ...base, food: 0, workers: 2, liberty: true }).state).toBe('keep')
  })
  it('전통·체제를 고른 차례에는 정산하지 않는다', () => {
    expect(growthOf({ ...base, food: 0, workers: 2, skip: true }).state).toBe('skip')
  })
})
