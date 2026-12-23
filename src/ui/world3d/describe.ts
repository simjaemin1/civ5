import { RESOURCES, WONDERS, ctxOf, tileYield } from '../../engine'
import type { Player } from '../../engine'
import type { TileSpot } from './layout'

const YIELD_LABEL: Record<string, string> = { food: '식량', hammer: '망치', science: '과학', gold: '금' }

/** 마우스를 올린 타일 설명: "평지 / 밀 — 식량 2 · 망치 1" */
export function describeSpot(spot: TileSpot, p: Player): string {
  const card = spot.tile.card
  const y = tileYield(card, ctxOf(p))
  const parts = [
    card.terrains.join('·') || '자연경관',
    card.resource ? RESOURCES[card.resource]?.name : null,
    card.wonder ? WONDERS[card.wonder]?.name : null,
    spot.tile.role === 'city' ? '도시' : null,
  ].filter(Boolean)
  const yields = Object.entries(y)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${YIELD_LABEL[k]} ${v}`)
    .join(' · ')
  return `${parts.join(' / ')}${yields ? ` — ${yields}` : ''}`
}
