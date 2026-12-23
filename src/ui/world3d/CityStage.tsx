import { useEffect, useRef } from 'react'
import type { TileCard, Yield } from '../../engine'
import type { BuildSlot } from './BuildScene'
import { BuildScene } from './BuildScene'

export interface CityStageProps {
  hand: TileCard[]
  slots: BuildSlot[]
  /** 칸 → 타일 id */
  at: Partial<Record<string, number>>
  held: number | null
  color: string
  sound: boolean
  onMove: (tileId: number, slotKey: string) => void
  onTap: (tileId: number) => void
  onHover: (card: TileCard | null) => void
  /** 타일 산출 (타일 위 배지) */
  yieldOf: (card: TileCard) => Yield
  techs: readonly string[]
  /** 성이 솟는 연출을 부를 함수를 바깥에 건넨다 */
  bindBuild: (build: ((cityTileId: number) => Promise<void>) | null) => void
}

/** 도시 건설 3D 무대 (BuildScene을 React에 붙인다) */
export function CityStage(props: CityStageProps) {
  const host = useRef<HTMLDivElement>(null)
  const scene = useRef<BuildScene | null>(null)
  const latest = useRef(props)
  useEffect(() => {
    latest.current = props // 무대가 부르는 콜백은 늘 최신 props로
  })

  useEffect(() => {
    const s = new BuildScene(host.current!, latest.current.color)
    s.onMove = (id, key) => latest.current.onMove(id, key)
    s.onTap = (id) => latest.current.onTap(id)
    s.onHover = (c) => latest.current.onHover(c)
    s.yieldOf = (c) => latest.current.yieldOf(c)
    s.techs = latest.current.techs
    scene.current = s
    if (import.meta.env.DEV) Object.assign(window, { __build3d: s }) // 화면 시험(Playwright)에서 칸 위치를 묻는다
    latest.current.bindBuild((id) => s.build(id))
    return () => {
      latest.current.bindBuild(null)
      s.dispose()
      scene.current = null
    }
  }, [])

  const { hand, slots, at, held, sound } = props
  useEffect(() => {
    const s = scene.current
    if (!s) return
    s.sound = sound
    s.setSlots(slots)
    s.setTiles(hand, at)
    s.setHeld(held)
  }, [hand, slots, at, held, sound])

  return <div className="build3d" ref={host} />
}
