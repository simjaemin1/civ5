import { createContext } from 'react'
import type { BoardProps } from '../Board'

/**
 * 3D 전체 화면에서 패널 속 판(Board)들을 지도로 돌린다.
 * 패널은 그대로 <Board …/>를 그리고, 판은 자기 props를 여기에 적어 두기만 한다. 전체 화면 지도가 그것을 읽어 같은 일을 한다
 * (일꾼 배치 클릭, 선전포고 목표 고르기, 문화 타일 붙이기). three.js를 불러오지 않는 가벼운 파일이다.
 */
export class BoardStore {
  private boards = new Map<string, BoardProps>()
  private order: string[] = []
  private version = 0
  private listeners = new Set<() => void>()

  set(id: string, props: BoardProps) {
    this.boards.set(id, props)
    if (this.order[this.order.length - 1] !== id) this.order = [...this.order.filter((x) => x !== id), id]
    this.bump()
  }

  remove(id: string) {
    if (!this.boards.delete(id)) return
    this.order = this.order.filter((x) => x !== id)
    this.bump()
  }

  /** 지도에 반영할 판: 누를 수 있는 판(배치·선전포고·타일 붙이기)을 먼저, 없으면 가장 나중에 그린 판 */
  active(): BoardProps | null {
    const list = this.order.map((id) => this.boards.get(id)!).filter(Boolean)
    for (let i = list.length - 1; i >= 0; i--) if (list[i].onTileClick || list[i].onCityDrop) return list[i]
    return list[list.length - 1] ?? null
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  getVersion = () => this.version

  private bump() {
    this.version++
    for (const l of this.listeners) l()
  }
}

/** 3D 전체 화면일 때만 값이 있다. 있으면 판은 직접 그리지 않고 지도에 맡긴다 */
export const WorldBoardCtx = createContext<BoardStore | null>(null)

/** 지도에서 할 일을 패널 자리에 짧게 알려 준다 */
export function boardHint(p: BoardProps): string | null {
  if (p.onCityDrop) return '🗺 지도의 도시 이름표에서 "여기에 붙이기"를 누르세요'
  if (p.onTileClick && p.selectable) return '🗺 지도에서 금색 테두리 타일을 눌러 고르세요'
  if (p.onTileClick) return '✋ 아래 일꾼 모형을 지도의 타일로 끌어 올리세요 (타일을 눌러도 올리고 내립니다)'
  return null
}
