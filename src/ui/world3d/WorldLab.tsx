import { useEffect, useRef, useState } from 'react'
import { RESOURCES, WONDERS, aiStep, civById, createGame, ctxOf, gainCulture, tileYield } from '../../engine'
import type { GameState } from '../../engine'
import { flushPendingTiles } from '../../engine/core'
import type { TileSpot } from './layout'
import { PLAYER_COLORS } from './models'
import { WorldScene } from './WorldScene'

const CIVS = ['korea', 'egypt', 'russia']
const YIELD_LABEL: Record<string, string> = { food: '식량', hammer: '망치', science: '과학', gold: '금' }

/** AI로 모든 문명이 도시를 세울 때까지 진행한 새 게임 */
function newGame(seed: number): GameState {
  let s = createGame({ seed, civIds: CIVS })
  for (let i = 0; i < 400 && s.players.some((p) => p.cities.length === 0); i++) s = aiStep(s).state
  return s
}

/** 다음 라운드가 될 때까지 AI로 진행 */
function nextRound(s: GameState): GameState {
  const start = s.round
  for (let i = 0; i < 4000 && s.round === start && s.phase !== 'over'; i++) s = aiStep(s).state
  return s
}

/** 시연용: 문화 1을 얻어 타일 1장을 바로 영토에 붙인다 */
function gainTile(s: GameState, pid: number): GameState {
  const next = structuredClone(s)
  const p = next.players[pid]
  gainCulture(next, p, 1)
  flushPendingTiles(next, p)
  return next
}

/**
 * 3D 지형 시연: 한 문명의 영토를 3D로 보여 준다. 새로 얻은 지형은 위에서 떨어져 "쿵" 하고 붙는다.
 * 게임 규칙은 엔진 그대로이고, 화면만 3D로 그린다 (시제품).
 */
export function WorldLab({ onBack }: { onBack: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const scene = useRef<WorldScene | null>(null)
  const [game, setGame] = useState(() => newGame(Math.floor(Math.random() * 1_000_000)))
  const [pid, setPid] = useState(0)
  const [hover, setHover] = useState<TileSpot | null>(null)
  const [sound, setSound] = useState(true)

  useEffect(() => {
    const w = new WorldScene(host.current!)
    w.onHover = setHover
    scene.current = w
    return () => {
      w.dispose()
      scene.current = null
    }
  }, [])

  useEffect(() => {
    const w = scene.current
    if (!w) return
    w.sound = sound
    w.sync(game.players[pid], game.players)
  }, [game, pid, sound])

  const p = game.players[pid]
  const tiles = p.cities.reduce((n, c) => n + c.tiles.length, 0)
  const hoverText = (() => {
    if (!hover) return null
    const card = hover.tile.card
    const y = tileYield(card, ctxOf(p))
    const parts = [
      card.terrains.join('·') || '자연경관',
      card.resource ? RESOURCES[card.resource]?.name : null,
      card.wonder ? WONDERS[card.wonder]?.name : null,
      hover.tile.role === 'city' ? '도시' : null,
    ].filter(Boolean)
    const yields = Object.entries(y)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => `${YIELD_LABEL[k]} ${v}`)
      .join(' · ')
    return `${parts.join(' / ')}${yields ? ` — ${yields}` : ''}`
  })()

  return (
    <div className="lab world-lab">
      <div className="lab-bar">
        <button onClick={onBack}>← 처음 화면</button>
        <b>🗺 3D 지형 시연 (시제품)</b>
        <span className="muted">지형을 얻으면 위에서 떨어져 붙습니다. 끌어서 돌리고, 휠로 확대합니다.</span>
      </div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
        {game.players.map((x, i) => (
          <button key={i} className={i === pid ? 'primary' : ''} onClick={() => setPid(i)} style={{ borderColor: PLAYER_COLORS[i] }}>
            <span style={{ color: i === pid ? undefined : PLAYER_COLORS[i] }}>●</span> {civById(x.civId).name}
          </button>
        ))}
        <button className="primary" onClick={() => setGame((g) => gainTile(g, pid))}>
          ⬇ 지형 얻기 (문화 +1)
        </button>
        <button onClick={() => setGame((g) => nextRound(g))}>⏭ AI로 한 라운드</button>
        <button onClick={() => scene.current?.focus()}>🎯 가운데로</button>
        <button
          onClick={() => {
            setGame(newGame(Math.floor(Math.random() * 1_000_000)))
          }}
        >
          🆕 새 게임
        </button>
        <label className="muted">
          <input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /> 소리
        </label>
        <span className="muted">
          {game.round}라운드 · {civById(p.civId).name} 타일 {tiles}장 · 일꾼 {p.cities.reduce((n, c) => n + c.workers, 0)}
        </span>
      </div>
      <div className="world-stage" ref={host}>
        {hoverText && <div className="world-hover">{hoverText}</div>}
      </div>
    </div>
  )
}
