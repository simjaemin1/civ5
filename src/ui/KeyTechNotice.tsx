import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { GameState } from '../engine'
import { TECHS, WONDER_CARDS, civById } from '../engine'
import { josa } from './format'
import { KEY_TECHS } from './keyTechs'


interface Notice {
  key: number
  text: string
  mine: boolean
  undo?: boolean
  wonder?: boolean
}

/**
 * 누군가 중요 기술을 연구하면 모두에게 "한국이 문자를 연구하였습니다", 연구한 사람 화면에는 "앞으로 ○○할 수 있게 되었습니다"를 띄운다.
 * 상태의 기술 목록이 늘어난 것을 보고 띄운다. "뒤로"로 줄면 모두에게 "한국이 문자 연구를 취소하였습니다" (사용자 요청).
 * 불가사의를 완성해도 모두에게 "한국이 피라미드를 완성하였습니다" (사용자 요청. 효과음은 sounds.ts가 낸다: 지은 사람은 wonderMine, 나머지는 wonderOther).
 * viewer: 이 화면의 주인 (핫시트는 지금 입력하는 사람, AI 차례면 마지막 사람. 사람이 없으면 -1)
 */
export function KeyTechNotice({ game, viewer }: { game: GameState; viewer: number }) {
  const seen = useRef<Map<number, Set<string>> | null>(null)
  const at = useRef<{ round: number; turnIdx: number } | null>(null)
  const owners = useRef<Record<string, number> | null>(null)
  const [list, setList] = useState<Notice[]>([])
  const n = useRef(0)
  useEffect(() => {
    const now = new Map(game.players.map((p) => [p.id, new Set(p.techs.filter((t) => t in KEY_TECHS))]))
    const before = seen.current
    const was = at.current
    const ownersBefore = owners.current
    owners.current = game.wonderOwners
    seen.current = now
    at.current = { round: game.round, turnIdx: game.turnIdx }
    // 다른 게임(불러오기 등)으로 바뀌었으면 알리지 않고 새로 센다
    if (!before || before.size !== now.size || game.players.some((p) => !before.has(p.id))) return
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
      // 취소 알림은 같은 판·같은 차례에 "뒤로"로 연구 단계에 돌아왔을 때만 (방을 새로 만든 판 등 다른 판과 비교하지 않는다)
      const undo = game.phase === 'research' && game.order[game.turnIdx] === p.id && was?.round === game.round && was.turnIdx === game.turnIdx
      for (const t of undo ? had : []) {
        if (now.get(p.id)!.has(t)) continue
        const tech = TECHS.find((x) => x.id === t)?.name ?? t
        add.push({ key: ++n.current, text: `${josa(civById(p.civId).name, '이', '가')} ${tech} 연구를 취소하였습니다`, mine: false, undo: true })
      }
    }
    // 불가사의 완성 (같은 판에서 주인이 새로 생긴 것만)
    for (const [id, owner] of Object.entries(game.wonderOwners)) {
      if (!ownersBefore || ownersBefore[id] !== undefined || owner === undefined) continue
      const p = game.players[owner]
      if (!p) continue
      const name = WONDER_CARDS.find((w) => w.id === id)?.name ?? id
      add.push({ key: ++n.current, text: `${josa(civById(p.civId).name, '이', '가')} ${josa(name, '을', '를')} 완성하였습니다`, mine: owner === viewer, wonder: true })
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
        <div key={x.key} className={`key-tech-notice${x.mine ? ' mine' : ''}${x.undo ? ' undo' : ''}${x.wonder ? ' wonder' : ''}`}>
          {x.undo ? '↩ ' : x.wonder ? '🏛 ' : x.mine ? '📜 ' : '📣 '}
          {x.text}
        </div>
      ))}
    </div>,
    document.body,
  )
}
