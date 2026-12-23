import { Suspense, lazy, useState } from 'react'
import { createGame } from './engine'
import type { GameState } from './engine'
import { GameScreen } from './ui/GameScreen'
import { SetupScreen } from './ui/SetupScreen'
import type { Seat } from './ui/SetupScreen'
import { OnlineApp } from './online/OnlineApp'
import { BattleLab } from './ui/lab/BattleLab'
import { TileLab } from './ui/lab/TileLab'

// 3D 화면은 three.js가 커서 필요할 때만 불러온다
const WorldLab = lazy(() => import('./ui/world3d/WorldLab').then((m) => ({ default: m.WorldLab })))
const TileGallery = lazy(() => import('./ui/world3d/TileGallery').then((m) => ({ default: m.TileGallery })))

const SAVE_KEY = 'civ5-save-v1'

function loadSave(): { game: GameState; seats: Seat[] } | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY)
    if (!raw) return null
    const v = JSON.parse(raw)
    // 오래되었거나 깨진 저장은 무시한다 (이어하기 버튼을 숨김)
    if (!v?.game?.players || !Array.isArray(v.seats) || v.seats.length !== v.game.players.length) return null
    return v
  } catch {
    return null
  }
}

export default function App() {
  const [run, setRun] = useState<{ game: GameState; seats: Seat[]; id: number } | null>(null)
  const [online, setOnline] = useState<string | null>(() => new URLSearchParams(location.search).get('room'))
  // ?lab = 모의 전투 랩, ?lab=tile = 타일 뽑기 랩, ?lab=world = 3D 지형 시연, ?lab=tiles = 3D 타일 도감
  const [lab, setLab] = useState<'battle' | 'tile' | 'world' | 'tiles' | null>(() => {
    const q = new URLSearchParams(location.search)
    if (!q.has('lab')) return null
    const v = q.get('lab')
    return v === 'tile' || v === 'world' || v === 'tiles' ? v : 'battle'
  })
  const saved = loadSave()
  const leaveLab = () => {
    history.replaceState(null, '', '/')
    setLab(null)
  }
  if (lab === 'battle') return <BattleLab onBack={leaveLab} />
  if (lab === 'tile') return <TileLab onBack={leaveLab} />
  if (lab === 'world')
    return (
      <Suspense fallback={<p className="muted" style={{ padding: 16 }}>3D 화면 불러오는 중…</p>}>
        <WorldLab onBack={leaveLab} />
      </Suspense>
    )
  if (lab === 'tiles')
    return (
      <Suspense fallback={<p className="muted" style={{ padding: 16 }}>3D 화면 불러오는 중…</p>}>
        <TileGallery onBack={leaveLab} />
      </Suspense>
    )
  if (online !== null) return <OnlineApp initialRoom={online} onBack={() => { history.replaceState(null, '', '/'); setOnline(null) }} />
  return run ? (
    <GameScreen key={run.id} initial={run.game} seats={run.seats} onExit={() => setRun(null)} />
  ) : (
    <SetupScreen
      onStart={(seats, seed) => setRun({ game: createGame({ seed, civIds: seats.map((s) => s.civId), roundLimit: seats.some((s) => !s.ai) ? null : undefined }), seats, id: Date.now() })}
      onResume={saved ? () => setRun({ ...saved, id: Date.now() }) : undefined}
      onOnline={() => setOnline('')}
      onLab={() => setLab('battle')}
      onTileLab={() => setLab('tile')}
      onWorldLab={() => setLab('world')}
      onTileGallery={() => setLab('tiles')}
    />
  )
}
