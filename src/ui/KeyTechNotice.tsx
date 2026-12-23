import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { GameState } from '../engine'
import { TECHS, civById } from '../engine'
import { josa } from './format'
import { KEY_TECHS } from './keyTechs'


interface Notice {
  key: number
  text: string
  mine: boolean
}

/**
 * 누군가 중요 기술을 연구하면 모두에게 "한국이 문자를 연구하였습니다", 연구한 사람 화면에는 "앞으로 ○○할 수 있게 되었습니다"를 띄운다.
 * 상태의 기술 목록이 늘어난 것을 보고 띄운다 (되돌리기로 줄면 조용히 따라간다).
 * viewer: 이 화면의 주인 (핫시트는 지금 입력하는 사람, AI 차례면 마지막 사람. 사람이 없으면 -1)
 */
export function KeyTechNotice({ game, viewer }: { game: GameState; viewer: number }) {
  const seen = useRef<Map<number, Set<string>> | null>(null)
  const [list, setList] = useState<Notice[]>([])
  const n = useRef(0)
  useEffect(() => {
    const now = new Map(game.players.map((p) => [p.id, new Set(p.techs.filter((t) => t in KEY_TECHS))]))
    const before = seen.current
    seen.current = now
    if (!before) return
    const add: Notice[] = []
    for (const p of game.players) {
      const had = before.get(p.id)
      if (!had) continue
      for (const t of now.get(p.id)!) {
        if (had.has(t)) continue
        const tech = TECHS.find((x) => x.id === t)?.name ?? t
        if (p.id === viewer) add.push({ key: ++n.current, text: KEY_TECHS[t], mine: true })
        add.push({ key: ++n.current, text: `${josa(civById(p.civId).name, '이', '가')} ${josa(tech, '을', '를')} 연구하였습니다`, mine: false })
      }
    }
    if (!add.length) return
    const keys = new Set(add.map((a) => a.key))
    setTimeout(() => setList((l) => [...l, ...add]), 0)
    setTimeout(() => setList((l) => l.filter((x) => !keys.has(x.key))), 4200)
  }, [game, viewer])
  if (!list.length) return null
  return createPortal(
    <div className="key-tech-notices" aria-live="polite">
      {list.map((x) => (
        <div key={x.key} className={`key-tech-notice${x.mine ? ' mine' : ''}`}>
          {x.mine ? '📜 ' : '📣 '}
          {x.text}
        </div>
      ))}
    </div>,
    document.body,
  )
}
