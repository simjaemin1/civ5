/**
 * 3D 전투 장면의 자리 그림 (사용자 그림): 평행사변형 4칸이 왼쪽 위 → 오른쪽 아래로 비스듬히 늘어서고, 상대 줄은 그 오른쪽 위에서 마주 본다.
 * 전투 배치 창(`BattleStage`)과 전투 결과 장면(`BattleReportModal`)이 같이 쓴다. 내 1번은 상대 4번과 마주 본다.
 */
export const W = 156
export const H = 104
export const SKEW = -24
const STEP_X = 196
const STEP_Y = 54
const MINE = { x: 30, y: 230 }
const ENEMY = { x: 190, y: 40 }
export const FIELD_W = MINE.x + 3 * STEP_X + W + 200
export const FIELD_H = MINE.y + 3 * STEP_Y + H + 20

/** 내(아래쪽) 줄 i번째 칸(0부터) */
export const mineAt = (i: number) => ({ x: MINE.x + i * STEP_X, y: MINE.y + i * STEP_Y })
/** 상대 j번(1~4)의 자리: 내 1번 맞은편이 상대 4번 */
export const enemyAt = (j: number) => {
  const k = 4 - j
  return { x: ENEMY.x + k * STEP_X, y: ENEMY.y + k * STEP_Y }
}
export const centerOf = (pt: { x: number; y: number }) => ({ x: pt.x + W / 2, y: pt.y + H / 2 })
