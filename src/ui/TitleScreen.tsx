import { Suspense, lazy, useState } from 'react'
import { CIVS, civById } from '../engine'
import { cardImage } from './cards/cardImages'
import { civEmblem } from './civEmblems'

// 배경 3D 세계는 three.js가 커서 따로 불러온다 (불러오기 전에는 어두운 바탕만)
const TitleWorld = lazy(() => import('./world3d/TitleWorld').then((m) => ({ default: m.TitleWorld })))

export interface Seat {
  civId: string
  ai: boolean
}

interface Props {
  onStart: (seats: Seat[], seed: number) => void
  onResume?: () => void
  onOnline?: () => void
  /** 모의 전투 랩 */
  onLab?: () => void
  /** 타일 뽑기 랩 */
  onTileLab?: () => void
  /** 3D 지형 시연 */
  onWorldLab?: () => void
  onTileGallery?: () => void
}

/**
 * 시작 화면: 뒤로 AI끼리 키워 가는 3D 세계가 돌고, 그 위에 제목과 메뉴가 뜬다.
 * "새 게임"을 누르면 같은 배경 위에서 자리(2~6명)마다 문명과 사람/AI를 고른다.
 */
export function TitleScreen(props: Props) {
  const [view, setView] = useState<'menu' | 'setup'>('menu')
  return (
    <div className="title-screen">
      <div className="title-bg">
        <Suspense fallback={null}>
          <TitleWorld />
        </Suspense>
      </div>
      <div className={`title-shade ${view}`} />
      {view === 'menu' ? <Menu {...props} onNew={() => setView('setup')} /> : <Setup onStart={props.onStart} onBack={() => setView('menu')} />}
    </div>
  )
}

function Logo() {
  return (
    <div className="title-logo">
      <div className="title-logo-main">문명</div>
      <div className="title-logo-sub">보드게임</div>
    </div>
  )
}

function Menu({ onResume, onOnline, onLab, onTileLab, onWorldLab, onTileGallery, onNew }: Props & { onNew: () => void }) {
  const [labs, setLabs] = useState(false)
  return (
    <div className="title-menu-wrap">
      <Logo />
      <nav className="title-menu">
        {onResume && (
          <button className="title-btn" onClick={onResume}>
            이어하기
          </button>
        )}
        <button className="title-btn main" onClick={onNew}>
          새 게임
        </button>
        {onOnline && (
          <button className="title-btn" onClick={onOnline}>
            온라인
          </button>
        )}
        <button className={`title-btn${labs ? ' open' : ''}`} onClick={() => setLabs(!labs)} aria-expanded={labs}>
          실험실 <span className="title-caret">{labs ? '▴' : '▾'}</span>
        </button>
        {labs && (
          <div className="title-sub">
            {onLab && <button onClick={onLab}>모의 전투</button>}
            {onTileLab && <button onClick={onTileLab}>타일 뽑기</button>}
            {onWorldLab && <button onClick={onWorldLab}>3D 지형 시연</button>}
            {onTileGallery && <button onClick={onTileGallery}>3D 타일 도감</button>}
          </div>
        )}
      </nav>
      <p className="title-foot">사람 자리는 한 화면에서 돌아가며, AI 자리는 자동으로 진행합니다.</p>
    </div>
  )
}

/** 지도자 얼굴: 문명 카드 그림의 왼쪽(지도자 그림)만 잘라 보여 준다 */
function Portrait({ civId, size }: { civId: string; size: number }) {
  const img = cardImage('civ', civId)
  const emblem = civEmblem(civId)
  return (
    <span className="portrait" style={{ width: size, height: size * 1.4, backgroundImage: img ? `url(${img})` : undefined }}>
      {!img && <span className="portrait-letter">{civById(civId).name[0]}</span>}
      {emblem && <img className="portrait-emblem" src={emblem} alt="" draggable={false} />}
    </span>
  )
}

function Setup({ onStart, onBack }: { onStart: Props['onStart']; onBack: () => void }) {
  const [seats, setSeats] = useState<Seat[]>([
    { civId: 'korea', ai: false },
    { civId: 'russia', ai: true },
  ])
  const [sel, setSel] = useState(0)
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 100000))
  const taken = new Map(seats.map((s, i) => [s.civId, i]))
  const cur = seats[Math.min(sel, seats.length - 1)]
  const civ = civById(cur.civId)
  const set = (i: number, patch: Partial<Seat>) => setSeats(seats.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const pick = (civId: string) => {
    const other = taken.get(civId)
    // 다른 자리가 이미 고른 문명이면 두 자리의 문명을 맞바꾼다
    setSeats(seats.map((x, j) => (j === sel ? { ...x, civId } : j === other ? { ...x, civId: cur.civId } : x)))
  }
  const add = () => {
    const free = CIVS.find((c) => !taken.has(c.id))
    if (!free) return
    setSeats([...seats, { civId: free.id, ai: true }])
    setSel(seats.length)
  }
  const remove = (i: number) => {
    setSeats(seats.filter((_, j) => j !== i))
    setSel(Math.max(0, sel >= i ? sel - 1 : sel))
  }

  return (
    <div className="title-setup">
      <header className="title-setup-head">
        <button className="title-back" onClick={onBack}>
          ← 처음으로
        </button>
        <h2>새 게임</h2>
        <span className="title-setup-count">{seats.length}명</span>
      </header>
      <div className="title-setup-body">
        <section className="seats">
          {seats.map((s, i) => (
            <div key={i} className={`seat${i === sel ? ' on' : ''}`} onClick={() => setSel(i)}>
              <Portrait civId={s.civId} size={46} />
              <div className="seat-info">
                <small>{i + 1}번 자리</small>
                <b>{civById(s.civId).name}</b>
              </div>
              <button
                className={`seat-who${s.ai ? ' ai' : ''}`}
                onClick={(e) => {
                  e.stopPropagation()
                  set(i, { ai: !s.ai })
                }}
                title="눌러서 사람/AI 바꾸기"
              >
                {s.ai ? 'AI' : '사람'}
              </button>
              {seats.length > 2 && (
                <button
                  className="seat-x"
                  onClick={(e) => {
                    e.stopPropagation()
                    remove(i)
                  }}
                  title="이 자리 빼기"
                >
                  ×
                </button>
              )}
            </div>
          ))}
          {seats.length < 6 && (
            <button className="seat-add" onClick={add}>
              + 자리 추가
            </button>
          )}
        </section>
        <section className="civ-pick">
          <div className="civ-detail">
            <Portrait civId={cur.civId} size={96} />
            <div>
              <h3>{civ.name}</h3>
              <p className="civ-stats">
                우선도 <b>{civ.priority}</b> · 행복 <b>{civ.happiness}</b>
              </p>
              <p>{civ.ability}</p>
              <p className="civ-unique">고유: {civ.unique}</p>
            </div>
          </div>
          <div className="civ-grid">
            {CIVS.map((c) => {
              const owner = taken.get(c.id)
              return (
                <button
                  key={c.id}
                  className={`civ-tile${c.id === cur.civId ? ' on' : ''}${owner !== undefined && c.id !== cur.civId ? ' taken' : ''}`}
                  onClick={() => pick(c.id)}
                  title={`${c.name} — ${c.ability}`}
                >
                  <Portrait civId={c.id} size={58} />
                  <span>{c.name}</span>
                  {owner !== undefined && <i className="civ-owner">{owner + 1}</i>}
                </button>
              )
            })}
          </div>
        </section>
      </div>
      <footer className="title-setup-foot">
        <label className="title-seed">
          시드 <input type="number" value={seed} onChange={(e) => setSeed(Number(e.target.value))} />
        </label>
        <button className="title-btn main start" onClick={() => onStart(seats, seed)}>
          게임 시작
        </button>
      </footer>
    </div>
  )
}
