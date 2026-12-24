import { TECHS } from '../engine'

/** 도표의 줄 배치: 줄이 시작되는 기술(선행 기술 없음)이 어느 줄에 놓이는지. 이어지는 기술은 선행 기술과 같은 줄에 놓인다. */
export const ROOT_ROW: Record<string, number> = {
  agriculture: 0, civil_service: 0,
  writing: 1, education: 1,
  archery: 2, rifling: 2,
  sailing: 3, ballistics: 3,
  animal_husbandry: 4, atomic_theory: 4,
  mining: 5, combined_arms: 5,
  bronze_working: 6,
}
const APOLLO_ROW = 3

/** 기술이 놓이는 도표의 줄 (계보): 선행 기술이 하나면 그 기술과 같은 줄 */
export function rowOf(id: string): number {
  const t = TECHS.find((x) => x.id === id)!
  if (t.prereqs && t.prereqs.length > 1) return APOLLO_ROW // 여러 줄이 모이는 기술은 가운데
  if (t.prereqs && t.prereqs.length === 1) return rowOf(t.prereqs[0])
  return ROOT_ROW[id] ?? 0
}
