/**
 * 일꾼 토큰 끌어 놓기: 손가락·마우스로 끄는 토큰이 화면의 어느 타일 위에 있는지 찾는다.
 * 2D 판의 타일은 `data-drop-tile` 요소로, 3D 판·지도는 등록한 찾기 함수(화면 좌표 → 타일)로 찾는다.
 * HTML 끌어 놓기(drag and drop)는 휴대폰에서 되지 않으므로 포인터 좌표로 직접 찾는다.
 */

export interface TileTarget {
  playerId: number
  cityId: number
  tileId: number
}

export interface TileFinder {
  /** 화면 좌표(clientX/Y)의 타일. 그 자리를 다른 요소가 덮고 있으면 null */
  at: (x: number, y: number) => TileTarget | null
  /** 끌고 있는 토큰이 놓일 타일을 밝힌다 (null = 끄기) */
  hover?: (t: TileTarget | null) => void
  /** 토큰을 집는 동안 올릴 수 있는 타일들의 테두리를 켠다 (null = 끄기) */
  targets?: (list: TileTarget[] | null, color?: string) => void
}

const finders = new Set<TileFinder>()

/** 3D 판·지도가 자기 찾기 함수를 등록한다. 돌려준 함수로 등록을 푼다 */
export function addTileFinder(f: TileFinder): () => void {
  finders.add(f)
  return () => {
    f.hover?.(null)
    f.targets?.(null)
    finders.delete(f)
  }
}

/** 화면 좌표에 있는 타일 (2D 판이 먼저, 없으면 3D) */
export function tileAt(x: number, y: number): TileTarget | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop-tile]')
  if (el) return { playerId: Number(el.dataset.player), cityId: Number(el.dataset.city), tileId: Number(el.dataset.tile) }
  for (const f of finders) {
    const t = f.at(x, y)
    if (t) return t
  }
  return null
}

/** 토큰을 집으면 올릴 수 있는 타일 테두리를 켠다 (사용자 요청). 2D 판은 data-drop-tile에 drop-target */
export function showTargets(list: TileTarget[] | null, color?: string) {
  for (const f of finders) f.targets?.(list, color)
  for (const el of document.querySelectorAll('.drop-target')) el.classList.remove('drop-target')
  for (const t of list ?? []) document.querySelector(`[data-drop-tile][data-player="${t.playerId}"][data-tile="${t.tileId}"]`)?.classList.add('drop-target')
}

/** 끄는 동안 놓일 타일을 밝힌다 */
export function hoverTile(t: TileTarget | null) {
  for (const f of finders) f.hover?.(t)
  for (const el of document.querySelectorAll('.drop-hover')) el.classList.remove('drop-hover')
  if (t) document.querySelector(`[data-drop-tile][data-tile="${t.tileId}"]`)?.classList.add('drop-hover')
}

// 개발 서버: Playwright가 화면 좌표의 타일을 물어 끌기를 시험한다
if (import.meta.env.DEV) (window as unknown as { __tileAt: typeof tileAt }).__tileAt = tileAt

/**
 * 선전포고 차례의 장군 토큰 끌기: 선전포고 창이 목표 타일과 놓았을 때 할 일을 등록하고, 화면의 장군 토큰이 그것을 쓴다.
 * 토큰을 집으면 목표 타일 테두리가 켜지고, 목표에 놓으면 그 타일을 고른 것과 같다 (사용자 요청).
 */
export interface GeneralDrop {
  targets: TileTarget[]
  drop: (t: TileTarget) => void
}
let generalDrop: GeneralDrop | null = null
const generalSubs = new Set<() => void>()
export function setGeneralDrop(g: GeneralDrop | null) {
  generalDrop = g
  for (const f of generalSubs) f()
}
export const getGeneralDrop = () => generalDrop
export function subscribeGeneralDrop(f: () => void): () => void {
  generalSubs.add(f)
  return () => generalSubs.delete(f)
}
