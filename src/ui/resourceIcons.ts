import { RESOURCES, techById } from '../engine'
import { RES_NAME, RES_URL } from './resUrls'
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
  gold: '▰', // 그림(RESOURCE_IMG)으로 대신한다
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


/** 그림 문자가 마땅치 않은 자원은 작은 그림으로: 황금 = 금괴(골드바). 산출의 금(동전)과 헷갈리지 않게 */
const GOLD_BAR =
  'data:image/svg+xml,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 48"><defs><linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3b0"/><stop offset="1" stop-color="#f2c230"/></linearGradient><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9ad16"/><stop offset="1" stop-color="#a86d06"/></linearGradient></defs>` +
      `<path d="M6 40 L58 40 L50 26 L14 26 Z" fill="url(#f)" stroke="#6b4300" stroke-width="2" stroke-linejoin="round"/><path d="M14 26 L50 26 L46 20 L18 20 Z" fill="url(#t)" stroke="#6b4300" stroke-width="2" stroke-linejoin="round"/>` +
      `<path d="M20 24 L44 24 L40 14 L24 14 Z" transform="translate(0 -8)" fill="url(#t)" stroke="#6b4300" stroke-width="2" stroke-linejoin="round"/><path d="M14 30 L20 30" stroke="#fff6c8" stroke-width="2" stroke-linecap="round"/></svg>`,
  )
export const RESOURCE_IMG: Record<string, string> = { gold: GOLD_BAR }

/** 자원 기호 한 개를 el에 넣는다 (그림이 있으면 그림, 없으면 그림 문자) */
export function putResourceIcon(el: HTMLElement, resId: string): void {
  const img = RESOURCE_IMG[resId]
  if (img) {
    const i = document.createElement('img')
    i.className = 'res-glyph'
    i.src = img
    i.alt = RESOURCES[resId as keyof typeof RESOURCES]?.name ?? resId
    el.prepend(i)
  } else el.prepend(document.createTextNode(RESOURCE_ICON[resId] ?? '◆'))
}

const KIND: Record<string, string> = { bonus: '보너스 자원', strategic: '전략 자원', luxury: '사치 자원' }

function resImg(k: ResName, cls = 'res-icon'): HTMLImageElement {
  const img = document.createElement('img')
  img.className = cls
  img.src = RES_URL[k]
  img.alt = RES_NAME[k]
  return img
}

/**
 * 자원 설명을 el 안에 그린다: 이름·종류와, 어떤 기술을 연구하면 산출이 얼마나 늘어나는지
 * (예: [과학] 광학 연구 → [망치]+1). 식량·망치·금·과학·문화는 우리 기호 그림을 쓴다 (자원 자체만 임시 그림 문자).
 * 이미 연구한 기술은 ✓로 표시한다. 수치는 엔진 데이터(resources.json) 그대로.
 */
export function fillResourceTip(el: HTMLElement, resId: string, techs: readonly string[]): void {
  el.replaceChildren()
  const r = RESOURCES[resId as keyof typeof RESOURCES]
  if (!r) return
  const head = document.createElement('span')
  head.className = 'res-tip-line'
  head.textContent = ` ${r.name}${KIND[r.kind] ? ` · ${KIND[r.kind]}` : ''}`
  putResourceIcon(head, resId)
  el.appendChild(head)
  for (const b of r.boosts ?? []) {
    const line = document.createElement('span')
    line.className = 'res-tip-line'
    line.append(resImg('science'), ` ${techById(b.tech).name} 연구 → `)
    for (const [k, n] of Object.entries(b.yield)) {
      if (!n || !(k in RES_URL)) continue
      const g = document.createElement('b')
      g.append(resImg(k as ResName), `+${n}`)
      line.append(g, ' ')
    }
    if (techs.includes(b.tech)) line.append('✓ (연구함)')
    el.appendChild(line)
  }
  if (!r.boosts?.length) {
    const none = document.createElement('span')
    none.textContent = '과학 발전으로 늘어나는 산출은 없습니다'
    el.appendChild(none)
  }
}
