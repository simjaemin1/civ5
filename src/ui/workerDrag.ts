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
}

const finders = new Set<TileFinder>()

/** 3D 판·지도가 자기 찾기 함수를 등록한다. 돌려준 함수로 등록을 푼다 */
export function addTileFinder(f: TileFinder): () => void {
  finders.add(f)
  return () => {
    f.hover?.(null)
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

/** 끄는 동안 놓일 타일을 밝힌다 */
export function hoverTile(t: TileTarget | null) {
  for (const f of finders) f.hover?.(t)
  for (const el of document.querySelectorAll('.drop-hover')) el.classList.remove('drop-hover')
  if (t) document.querySelector(`[data-drop-tile][data-tile="${t.tileId}"]`)?.classList.add('drop-hover')
}

/**
 * 3D 지도에 모아 세울 도시별 일꾼 무리 (키 = "문명id:도시id").
 * 3D 장면이 매 프레임 이 요소들을 그 도시 타일 옆 빈 칸의 화면 위치로 옮긴다.
 */
const anchors = new Map<string, HTMLElement>()

export function setWorkerAnchor(key: string, el: HTMLElement | null) {
  if (el) anchors.set(key, el)
  else anchors.delete(key)
}

export const workerAnchors = (): ReadonlyMap<string, HTMLElement> => anchors

// 개발 서버: Playwright가 화면 좌표의 타일을 물어 끌기를 시험한다
if (import.meta.env.DEV) (window as unknown as { __tileAt: typeof tileAt }).__tileAt = tileAt
