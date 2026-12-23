import type { GameState, TurnYields } from '../engine'

/**
 * 남의 차례에 미리 해 둔 내 다음 차례 계획 (사용자 요청: 일부를 동시에 진행해 판을 빠르게).
 * 일꾼 배치·정찰 예약·식량→과학 변환을 미리 정해 두면 내 차례가 왔을 때 그대로 이어진다 (그때 다시 바꿀 수 있음).
 * ready(미리 확정)면 차례가 오자마자 정찰·배치 확정까지 해서 기술 연구부터 시작한다.
 * 브라우저 저장소에 둔다 (새로 고쳐도 남음). 상태(GameState)에는 넣지 않는다.
 */
export interface TurnPlan {
  placed: number[]
  generals: number[]
  /** 정찰 예약: 이 도시의 일꾼으로 차례가 오자마자 정찰 (덱은 그때 본다) */
  scoutCity: number | null
  /** 도시별 식량→과학 (연구 단계에서 처음 값으로 쓴다) */
  foodBy: Record<number, number>
  ready: boolean
  /** 계획을 세운 라운드: 그 라운드나 다음 라운드에만 쓴다 (끝난 판의 계획이 새 판에 끼지 않게) */
  round: number
  /** 내 차례에 이 계획으로 시작한 라운드 (한 번만 자동 진행. 되돌려 배치 단계로 와도 배치는 이 계획대로) */
  usedRound?: number
}

const STORE = 'civ5-plans-v1'
let plans: Record<string, TurnPlan> = (() => {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, TurnPlan>
  } catch {
    return {}
  }
})()

export const planKey = (game: GameState, playerId: number) => `${game.players.map((p) => p.civId).join(',')}:${playerId}`

export function getPlan(key: string, round: number): TurnPlan | null {
  const p = plans[key]
  return p && (p.round === round || p.round === round - 1) ? p : null
}

export function setPlan(key: string, plan: TurnPlan | null) {
  const next = { ...plans }
  if (plan) next[key] = plan
  else delete next[key]
  plans = next
  try {
    localStorage.setItem(STORE, JSON.stringify(plans))
  } catch {
    // 저장 공간이 없어도 이번 화면에서는 쓴다
  }
}
/** 식량→과학을 반영한 산출 ("예상" 창은 늘 지금 정한 대로 보여 준다) */
export function convertFood(y: TurnYields, foodBy: Record<number, number>): TurnYields {
  let moved = 0
  const cities = y.cities.map((c) => {
    const n = Math.max(0, Math.min(c.food, foodBy[c.cityId] ?? 0))
    moved += n
    return n ? { ...c, food: c.food - n } : c
  })
  return moved ? { ...y, cities, science: y.science + moved } : y
}
