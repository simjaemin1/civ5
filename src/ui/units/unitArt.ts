import { UNIQUES } from '../../engine'
import type { UnitCardData } from '../cards/unitImage'

/**
 * 군사 유닛 3D 모형(VARCO, 병사 여럿·차량 여럿의 부대)을 오른쪽 위(상대 쪽)를 바라보게 찍어 둔 그림 (tools/models/unitshot.mjs).
 * 파일은 ./<유닛 id>.webp: 일반 카드는 카드 id, 고유 유닛은 고유 유닛 id. 아직 없는 유닛은 undefined (카드 기호로 대신한다).
 */
const files = import.meta.glob('./*.webp', { query: '?url', import: 'default', eager: true }) as Record<string, string>
const byId = new Map(Object.entries(files).map(([path, url]) => [path.replace(/^\.\/(.*)\.webp$/, '$1'), url]))

export function unitArt(card: UnitCardData): string | undefined {
  const id = card.unique ? UNIQUES[card.unique]?.def.id : card.defId
  return id ? byId.get(id) : undefined
}
