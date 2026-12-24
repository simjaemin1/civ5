/**
 * 오른쪽 "최근 기록"에 보여 줄 줄만 골라 만든다 (엔진 로그 문장에서): 현황판에서 이미 보이는 수치(인구·행복·문화)는 빼고
 * 들어가 봐야 알 수 있는 일만 남긴다 (사용자 요청).
 * - 기술 연구: "한국 기술 연구: 문자" 그대로
 * - 생산: "독일 전사 생산 (망치 3)" 그대로
 * - 불가사의 투자: "한국 피라미드에 망치 4 투자" 그대로
 * - 불가사의 완성: "한국 피라미드 완성" → "🏛 한국 피라미드 완성" (꼭 보이게)
 * 그 밖의 모든 기록은 화면 아래 로그 칸에 그대로 나온다.
 */
export function recentSummary(log: readonly string[]): string[] {
  const out: string[] = []
  for (const line of log) {
    const m = line.match(/^(\[R\d+\]) (.*)$/)
    if (!m) continue
    const [, round, body] = m
    if (/ 기술 연구: /.test(body) || / 생산 \(망치 \d+\)$/.test(body) || /에 망치 \d+ 투자$/.test(body)) {
      out.push(line)
      continue
    }
    if (/^\S+ .+ 완성$/.test(body)) out.push(`${round} 🏛 ${body}`)
  }
  return out
}

/** 보이는 순서대로 라운드 표시를 정리한다: 라운드가 바뀌는 줄에만 "[R4]"를 쓰고, 같은 라운드가 이어지면 "-" */
export function markRounds(lines: readonly string[]): { mark: string; text: string }[] {
  let prev = ''
  return lines.map((line) => {
    const m = line.match(/^(\[R\d+\]) (.*)$/)
    if (!m) return { mark: '', text: line }
    const mark = m[1] === prev ? '-' : m[1]
    prev = m[1]
    return { mark, text: m[2] }
  })
}
