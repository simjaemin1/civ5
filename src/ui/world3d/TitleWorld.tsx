import { useEffect, useRef } from 'react'
import { CIVS, aiStep, createGame } from '../../engine'
import type { GameState } from '../../engine'
import { WorldScene } from './WorldScene'

/** 배경 세계를 이 라운드까지 키운다 (그 뒤로는 카메라만 돈다) */
const GROW_TO = 26
/** 카메라가 다음 문명의 섬으로 옮겨 가는 간격(ms) */
const TOUR_MS = 15000

/** 무작위 문명 n개 */
function pickCivs(n: number): string[] {
  const ids = CIVS.map((c) => c.id)
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
  }
  return ids.slice(0, n)
}

/**
 * 시작 화면 배경: AI끼리 새 게임을 조금씩 진행하면서 문명들의 섬이 자라나는 3D 지도.
 * 화면이 멈추지 않게 한 번에 몇 ms씩만 진행하고, 카메라는 천천히 돌며 섬을 하나씩 둘러본다. 손으로는 움직일 수 없다.
 */
export function TitleWorld() {
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const w = new WorldScene(host.current!)
    w.ambient()
    let s: GameState = createGame({ seed: Math.floor(Math.random() * 1_000_000), civIds: pickCivs(5) })
    let focusIdx = 0
    let timer = 0
    const shown = () => s.players.filter((p) => p.cities.length > 0)
    const sync = () => {
      const ps = shown()
      if (!ps.length) return
      w.sync(
        ps.map((p) => ({ player: p, players: s.players })),
        { focusId: ps[focusIdx % ps.length].id },
      )
    }
    const grow = () => {
      const t0 = performance.now()
      const before = s.round
      while (performance.now() - t0 < 8 && s.round < GROW_TO && s.phase !== 'over') s = aiStep(s).state
      if (s.round !== before) sync()
      if (s.round < GROW_TO && s.phase !== 'over') timer = window.setTimeout(grow, 30)
    }
    timer = window.setTimeout(grow, 300)
    const tour = window.setInterval(() => {
      const ps = shown()
      if (ps.length < 2) return
      focusIdx = (focusIdx + 1) % ps.length
      w.focus(ps[focusIdx].id)
      sync()
    }, TOUR_MS)
    return () => {
      clearTimeout(timer)
      clearInterval(tour)
      w.dispose()
    }
  }, [])

  return <div className="title-world" ref={host} />
}
