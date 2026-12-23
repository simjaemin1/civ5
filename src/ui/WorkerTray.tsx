import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Player, TurnYields } from '../engine'
import { happiness, totalWorkers } from '../engine'
import { growthOf } from './growth'
import type { Growth } from './growth'
import { CityTag, Icon, Res } from './icons'
import { hoverTile, setWorkerAnchor, tileAt } from './workerDrag'
import { usePrefs } from './prefsStore'
import type { TileTarget } from './workerDrag'

/** 육상 일꾼 3D 모형을 찍은 토큰 그림 (three.js는 필요할 때만 불러온다). 찍기 전에는 동그란 일꾼 아이콘 */
let tokenUrl: string | null = null
function useWorkerToken(): string | null {
  const [url, setUrl] = useState(tokenUrl)
  useEffect(() => {
    if (url) return
    let live = true
    import('./world3d/workerToken')
      .then((m) => m.workerTokenImage())
      .then((u) => {
        tokenUrl = u
        if (live) setUrl(u)
      })
      .catch(() => {}) // WebGL이 없으면 아이콘 그대로
    return () => {
      live = false
    }
  }, [url])
  return url
}

function Worker({ url, size }: { url: string | null; size: number }) {
  return url ? <img className="worker3d" src={url} width={size} height={size} alt="" draggable={false} /> : <Icon name="worker" size={size} />
}

/** 일꾼 배치 단계에서만: 토큰을 끌어 타일에 놓는다 */
export interface TrayPlace {
  /** 도시마다 아직 올리지 않은(끌 수 있는) 일꾼 수 */
  free: (cityId: number) => number
  /** 도시마다 지금 타일에 올린 일꾼 수 */
  onTiles: (cityId: number) => number
  /** 토큰을 이 타일에 놓았다 (그 도시 일꾼이어야 한다) */
  drop: (cityId: number, t: TileTarget) => void
  /** 올린 일꾼 토큰을 누르면: 그 도시에서 가장 나중에 올린 일꾼을 내린다 */
  recall: (cityId: number) => void
  /** 토큰을 정찰 칸에 놓았다 (그 도시의 일꾼으로 정찰) */
  scout?: (cityId: number) => void
  /** 정찰·맡아둔 타일에 쓰는 일꾼이 있는 도시 */
  scoutCity?: number
}

interface Props {
  player: Player
  /** 도시별 식량 (배치 중이면 미리보기) */
  yields: TurnYields | null
  place?: TrayPlace
}

/** 화면 좌표 아래의 정찰 칸 */
const scoutAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop-scout]') ?? null
const lightScout = (el: HTMLElement | null) => {
  for (const x of document.querySelectorAll('[data-drop-scout].drop-hover')) if (x !== el) x.classList.remove('drop-hover')
  el?.classList.add('drop-hover')
}

const GROWTH_TEXT: Record<Growth['state'], string> = { grow: '성장', capped: '행복 한도', keep: '유지', famine: '기근', skip: '정산 없음' }

/**
 * 화면 한쪽의 일꾼 토큰 모음: 도시마다 일꾼을 토큰으로 들고 있고, 그 위에 인구와 식량 정산 미리보기(성장·기근 기준)를 띄운다.
 * 일꾼 배치 단계(내 차례)에는 토큰을 손가락·마우스로 끌어 타일(2D 판, 3D 판, 3D 지도)에 놓는다. 올린 일꾼 토큰을 누르면 가장 나중에 올린 일꾼부터 내린다.
 */
export function WorkerTray({ player, yields, place }: Props) {
  const [drag, setDrag] = useState<{ cityId: number; x: number; y: number; pointerId: number } | null>(null)
  const [bad, setBad] = useState<number | null>(null)
  // 정찰 칸에 일꾼을 놓으면 한 번 더 묻는다 (그 일꾼은 이번 차례 일하지 못한다)
  const [askScout, setAskScout] = useState<number | null>(null)
  const badTimer = useRef(0)
  // 3D 지도 화면: 토큰 모음을 지도 위 화면 아래쪽에 띄운다 (패널 밖, 지도 타일로 바로 끌어 놓게)
  const floating = usePrefs().prefs.view3d
  const url = useWorkerToken()
  if (!player.cities.length) return null
  const total = totalWorkers(player)
  const cap = happiness(player)
  const skip = !!player.turn?.skipFoodSettle
  const liberty = player.policy === 'liberty'

  const start = (cityId: number, e: React.PointerEvent) => {
    if (!place || place.free(cityId) <= 0 || e.button !== 0) return // 우클릭은 직전 동작 취소
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    setDrag({ cityId, x: e.clientX, y: e.clientY, pointerId: e.pointerId })
  }
  const move = (e: React.PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return
    setDrag({ ...drag, x: e.clientX, y: e.clientY })
    lightScout(scoutAt(e.clientX, e.clientY))
    const t = tileAt(e.clientX, e.clientY)
    hoverTile(t && t.playerId === player.id && t.cityId === drag.cityId ? t : null)
  }
  const end = (e: React.PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return
    const sc = scoutAt(e.clientX, e.clientY)
    lightScout(null)
    if (sc) {
      hoverTile(null)
      setDrag(null)
      if (place?.scout) setAskScout(drag.cityId)
      return
    }
    const t = tileAt(e.clientX, e.clientY)
    hoverTile(null)
    setDrag(null)
    if (!t) return
    if (t.playerId === player.id && t.cityId === drag.cityId) place?.drop(drag.cityId, t)
    else {
      // 다른 도시의 타일: 일꾼은 자기 도시 타일에만 올릴 수 있다
      setBad(drag.cityId)
      clearTimeout(badTimer.current)
      badTimer.current = window.setTimeout(() => setBad(null), 1600)
    }
  }
  const cancel = () => {
    lightScout(null)
    hoverTile(null)
    setDrag(null)
  }

  const pop = (
    // 인구 상한: 😊 일꾼/행복 (일꾼은 행복을 넘을 수 없다)
    <div className="tray-pop" title={`일꾼 ${total} / 행복 ${cap} (일꾼은 행복을 넘을 수 없습니다)`}>
      <Icon name="happy" size={18} />
      <b>
        {total}
        <span className="tray-sep">/</span>
        {cap}
      </b>
    </div>
  )
  const busy = player.busyWorkers > 0 && (
    <div className="tray-busy" title="선전포고에 묶인 일꾼 (전투가 시작되면 돌아옵니다)">
      ⚔ <Icon name="worker" size={18} /> {player.busyWorkers}
    </div>
  )

  const tray = (
    <aside className={`worker-tray${place ? ' live' : ''}${floating ? ' floating' : ''}`} aria-label="일꾼 토큰">
      {!floating && pop}
      {player.cities.map((c) => {
        const food = yields?.cities.find((y) => y.cityId === c.id)?.food ?? 0
        const g = growthOf({ food, workers: c.workers, total, cap, liberty, skip })
        const on = place ? place.onTiles(c.id) : Math.max(0, c.placed.length + (c.enemyPlaced?.length ?? 0) - (player.turn?.retiredWorked?.[c.id] ?? 0))
        const free = place ? place.free(c.id) : Math.max(0, c.workers - on)
        const scout = (player.scouting || player.held) && player.scoutCity === c.id ? 1 : 0
        const rest = Math.max(0, c.workers - on - free - scout) // 선전포고에 묶였거나 놀고 있는 일꾼
        return (
          <section
            key={c.id}
            className="tray-city"
            // 3D 지도: 이 도시 타일 옆 빈 칸에 일꾼 무리로 선다 (장면이 매 프레임 자리를 옮긴다)
            ref={floating ? (el) => setWorkerAnchor(`${player.id}:${c.id}`, el) : undefined}
          >
            {floating && c.id === player.cities[0].id && (
              <div className="tray-top">
                {pop}
                {busy}
              </div>
            )}
            <div className="tray-head">
              <CityTag id={c.id} />
              <span className={`tray-food g-${g.state}`} title="이번 차례 식량 (연구에 쓰면 줄어듭니다)">
                <Res name="food" />
                <b>{food}</b>
                <span className="tray-state">
                  {g.state === 'grow' ? '▲' : g.state === 'famine' ? '▼' : g.state === 'capped' ? '■' : '='} {GROWTH_TEXT[g.state]}
                </span>
              </span>
            </div>
            {!skip && (
              <div className="tray-rule">
                <span className={`pill up${g.state === 'grow' || g.state === 'capped' ? ' now' : ''}`} title={`식량 ${g.growAt} 이상이면 일꾼 +1 (행복 한도까지)`}>
                  <Res name="food" />
                  {g.growAt}+ = ▲성장
                </span>
                {/* 기근 조건: 성장 조건 바로 아래에 작게, 주석처럼 */}
                {c.workers > 0 && (
                  <small className={`rule-note${g.state === 'famine' ? ' now' : ''}`} title={liberty ? '자유 정책: 식량이 모자라도 일꾼을 잃지 않습니다' : `식량 ${g.famineBelow} 미만이면 일꾼 −1`}>
                    ※ <Res name="food" />
                    {liberty ? '부족해도 유지 (자유)' : `${g.famineBelow - 1}↓ = ▼기근`}
                  </small>
                )}
              </div>
            )}
            <div className={`tray-tokens${bad === c.id ? ' bad' : ''}`}>
              {Array.from({ length: on }, (_, i) => (
                <button
                  key={`on${i}`}
                  className="token on"
                  disabled={!place}
                  onClick={() => place?.recall(c.id)}
                  title={place ? '타일에 올린 일꾼 — 누르면 가장 나중에 올린 일꾼을 내립니다' : '타일에 올린 일꾼'}
                >
                  <Worker url={url} size={52} />
                </button>
              ))}
              {Array.from({ length: free }, (_, i) => (
                <button
                  key={`free${i}`}
                  className={`token free${drag?.cityId === c.id && i === free - 1 ? ' lifted' : ''}`}
                  disabled={!place}
                  onPointerDown={(e) => start(c.id, e)}
                  onPointerMove={move}
                  onPointerUp={end}
                  onPointerCancel={cancel}
                  title={place ? '끌어서 이 도시의 타일에 올리세요' : '아직 타일에 올리지 않은 일꾼'}
                >
                  <Worker url={url} size={52} />
                </button>
              ))}
              {scout > 0 && (
                <span className="token busy" title="정찰·맡아둔 타일에 쓰는 일꾼">
                  🔭
                </span>
              )}
              {rest > 0 && !place && Array.from({ length: rest }, (_, i) => <span key={`r${i}`} className="token idle" title="쉬는 일꾼" />)}
            </div>
            {bad === c.id && <small className="tray-bad">이 도시의 타일에만 올릴 수 있습니다</small>}
          </section>
        )
      })}
      {!floating && busy}
      {place && !floating && <small className="tray-hint">✋ 토큰을 끌어 타일에 올리기 · 올린 토큰을 누르면 내리기</small>}
      {askScout !== null &&
        createPortal(
          <div className="scout-ask-back" onPointerDown={(e) => e.target === e.currentTarget && setAskScout(null)}>
            <div className="scout-ask" role="alertdialog" aria-label="정찰 확인">
              <p>
                🔭 <b>정찰에 쓴 일꾼은 이번 차례 일하지 못합니다.</b>
                <br />
                그래도 계속하시겠습니까?
              </p>
              <div className="row">
                <button
                  className="primary"
                  autoFocus
                  onClick={() => {
                    const c = askScout
                    setAskScout(null)
                    place?.scout?.(c)
                  }}
                >
                  계속
                </button>
                <button onClick={() => setAskScout(null)}>취소</button>
              </div>
            </div>
          </div>,
          document.body,
        )}
      {drag &&
        createPortal(
          <div className="token-ghost" style={{ left: drag.x, top: drag.y }}>
            <Worker url={url} size={64} />
          </div>,
          document.body,
        )}
    </aside>
  )
  return floating ? createPortal(tray, document.body) : tray
}
