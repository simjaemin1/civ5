import { RESOURCES, techById } from '../engine'
import { RES_NAME } from './resUrls'
import type { ResName } from './resUrls'

/** 자원 기호 (타일 산출 배지에 붙인다). 그림 아이콘이 없어 그림 문자로 알린다 */
export const RESOURCE_ICON: Record<string, string> = {
  iron: '🔩',
  stone: '🪨',
  horse: '🐎',
  fish: '🐟',
  wheat: '🌾',
  banana: '🍌',
  deer: '🦌',
  cattle: '🐄',
  sheep: '🐑',
  coal: '⚫',
  oil: '🛢️',
  aluminum: '🥫',
  uranium: '☢️',
  gold: '🪙',
  salt: '🧂',
  gems: '💎',
  pearls: '🦪',
  crab: '🦀',
  whale: '🐋',
  incense: '🪔',
  cocoa: '🍫',
  sugar: '🍬',
  ivory: '🐘',
  furs: '🦊',
  marble: '🏛️',
  copper: '🥉',
}


const KIND: Record<string, string> = { bonus: '보너스 자원', strategic: '전략 자원', luxury: '사치 자원' }

/**
 * 자원 설명: 이름·종류와, 어떤 기술을 연구하면 산출이 얼마나 늘어나는지 (예: "농업 연구 → 식량 +1").
 * 이미 연구한 기술은 ✓로 표시한다. 수치는 엔진 데이터(resources.json) 그대로.
 */
export function resourceTip(resId: string, techs: readonly string[]): string[] {
  const r = RESOURCES[resId as keyof typeof RESOURCES]
  if (!r) return []
  const lines = [`${RESOURCE_ICON[resId] ?? ''} ${r.name}${KIND[r.kind] ? ` · ${KIND[r.kind]}` : ''}`]
  for (const b of r.boosts ?? []) {
    const gain = Object.entries(b.yield)
      .filter(([, n]) => n)
      .map(([k, n]) => `${RES_NAME[k as ResName] ?? k} +${n}`)
      .join(', ')
    const done = techs.includes(b.tech)
    lines.push(`🔬 ${techById(b.tech).name} 연구 → ${gain}${done ? ' ✓ (연구함)' : ''}`)
  }
  if (!r.boosts?.length) lines.push('과학 발전으로 늘어나는 산출은 없습니다')
  return lines
}
