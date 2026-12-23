import { Suspense, lazy } from 'react'
import type { GameState } from '../../engine'
import type { BoardStore } from './boardStore'

// three.js가 커서 3D 전체 화면을 켤 때만 불러온다
const WorldView = lazy(() => import('./WorldView').then((m) => ({ default: m.WorldView })))

/** 3D 전체 화면의 바탕 지도 (패널들은 그 위에 뜬다) */
export function WorldBackdrop(props: { game: GameState; focusId: number; store: BoardStore }) {
  return (
    <div className="world-bg">
      <Suspense fallback={<div className="world-loading">3D 지도 불러오는 중…</div>}>
        <WorldView {...props} />
      </Suspense>
    </div>
  )
}
