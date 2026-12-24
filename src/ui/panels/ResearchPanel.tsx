import { CityTag, Res } from '../icons'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { usePrefs } from '../prefsStore'
import { TECHS, canHammerScience, happiness, researchableTechs, totalWorkers } from '../../engine'
import { TechCard } from '../cards/TechCard'
import { TechChip } from '../cards/TechChip'
import { ICON, josa } from '../format'
import type { PanelProps } from './types'
import { useTurnNext } from '../turnNav'
import { ConfirmButton } from '../ConfirmButton'
import { Help } from '../prefs'
import { maxSciencePool } from '../autoSkip'
import { Forecast } from '../Forecast'
import { convertFood, getPlan, planKey } from '../planStore'

export function ResearchPanel({ game, player, dispatch }: PanelProps) {
  const turn = player.turn!
  // 3D 화면: 명령 창 대신 연구할 카드를 화면 가운데에 가로로 늘어놓는다 (사용자 요청)
  const floating = usePrefs().prefs.view3d
  // 3D: 왼쪽 연구 창이 스르륵 나오고(예상 창도 그 옆으로 밀려남), 연구를 고르거나 넘기면 들어간 뒤 넘어간다 (사용자 요청)
  const [open, setOpen] = useState(false)
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    const id = requestAnimationFrame(() => setOpen(true))
    return () => cancelAnimationFrame(id)
  }, [])
  const leave = (f: () => void) => {
    if (!floating) return f()
    setLeaving(true)
    setTimeout(f, 170)
  }
  const canFood = player.techs.includes('writing')
  const canHammer = canHammerScience(player)
  const cities = turn.yields.cities
  // 도시별로 과학에 쓸 식량·망치 (도시 id → 개수)
  // 남의 차례에 미리 정해 둔 식량→과학이 있으면 그대로 이어 간다 (여기서 다시 바꿀 수 있음)
  const pkey = planKey(game, player.id)
  const [foodBy, setFoodBy] = useState<Record<number, number>>(() => {
    const plan = getPlan(pkey, game.round)
    if (!plan || plan.usedRound !== game.round || !canFood) return {}
    return Object.fromEntries(cities.map((c) => [c.cityId, Math.max(0, Math.min(c.food, plan.foodBy[c.cityId] ?? 0))]))
  })
  const [hammerBy, setHammerBy] = useState<Record<number, number>>({})
  const foodConv = cities.reduce((n, c) => n + (foodBy[c.cityId] ?? 0), 0)
  const hammerConv = cities.reduce((n, c) => n + (hammerBy[c.cityId] ?? 0), 0)
  const setFood = (cityId: number, v: number) => {
    setPending(null)
    setFoodBy((m) => ({ ...m, [cityId]: v }))
  }
  const setHammer = (cityId: number, v: number) => {
    setPending(null)
    // 망치는 모두 합쳐 2개까지
    const others = hammerConv - (hammerBy[cityId] ?? 0)
    setHammerBy((m) => ({ ...m, [cityId]: Math.max(0, Math.min(v, 2 - others)) }))
  }
  const cap = happiness(player)
  const total = totalWorkers(player)
  /** 변환하고 남은 식량으로 이 도시 일꾼이 어떻게 되는지 */
  const outlook = (cityId: number, workers: number, food: number): string => {
    if (turn.skipFoodSettle) return '정산 생략'
    const left = food - (foodBy[cityId] ?? 0)
    if (left < workers) return player.policy === 'liberty' ? '유지 (자유)' : workers > 0 ? '일꾼 −1' : '유지'
    if (left >= workers * 2 && total < cap) return '일꾼 +1'
    return '유지'
  }
  const techsAll = researchableTechs(game)
  const techs = techsAll.sort((a, b) => a.cost - b.cost || a.column - b.column)
  // 기술이 많으면 기호를 줄여 연구 창이 스크롤 없이 한 화면에 들어가게
  const chipSize = techs.length <= 7 ? 50 : techs.length <= 9 ? 42 : 36
  const pool = turn.yields.science + foodConv + hammerConv
  const maxPool = maxSciencePool(player)
  // 카드를 눌렀을 때의 안내: 과학이 모자라거나 남을 때. 식량·망치는 사용자가 위에서 직접 고른다 (자동으로 바꾸지 않는다)
  const [pending, setPending] = useState<{ techId: string; text: string; canRun: boolean } | null>(null)
  const taken = game.roundTechPicks.filter((id) => !player.techs.includes(id) && !player.techs.includes('education')).map((id) => TECHS.find((t) => t.id === id)?.name ?? id)
  const run = (techId: string) => {
    setPending(null)
    leave(() => dispatch({ type: 'research', techId, foodByCity: canFood ? foodBy : undefined, hammerByCity: canHammer ? hammerBy : undefined }))
  }
  const conv = canHammer ? '식량·망치' : '식량'
  const pick = (techId: string, cost: number) => {
    const name = TECHS.find((t) => t.id === techId)?.name ?? techId
    if (pool < cost) {
      const lack = String(cost - pool)
      setPending({ techId, canRun: false, text: `${name}: 과학 ${josa(lack, '이', '가')} 부족합니다. 위에서 ${josa(conv, '을', '를')} 과학으로 바꾼 뒤 다시 누르세요.` })
      return
    }
    // 필요 이상 바꾸면 남은 과학과 함께 그 식량·망치도 사라진다
    const extra = Math.min(pool - cost, foodConv + hammerConv)
    if (extra > 0) {
      setPending({ techId, canRun: true, text: `${name}: 바꾼 ${conv} 중 과학 ${josa(String(extra), '이', '가')} 필요하지 않습니다 (남는 과학은 사라집니다).` })
      return
    }
    run(techId)
  }
  const best = techs.filter((t) => t.cost <= maxPool).sort((a, b) => b.cost - a.cost)[0]
  const skipWarn = best
    ? `${best.cost > pool ? '식량·망치를 과학으로 바꾸면 ' : ''}${josa(best.name, '을', '를')} 연구할 수 있습니다 (과학 ${best.cost}). 쓰지 않은 과학은 사라집니다.`
    : null

  // 3D 화면 오른쪽 아래 "다음" 화살표: 이번 차례는 연구하지 않고 넘기기
  useTurnNext({ label: '연구 안 하고 넘기기', warn: skipWarn, ready: !best, run: () => leave(() => dispatch({ type: 'skipResearch' })) })
  // "예상" 창: 식량·망치를 과학으로 바꾸면 그만큼 바로 바뀐다 (늘 지금 정한 대로)
  const fy = convertFood(turn.yields, canFood ? foodBy : {})
  const shown = canHammer && hammerConv
    ? { ...fy, science: fy.science + hammerConv, cities: fy.cities.map((c) => ({ ...c, hammer: c.hammer - (hammerBy[c.cityId] ?? 0) })) }
    : fy
  // 식량·망치 → 과학 표 (3D 화면은 연구 창 밖, "뒤로" 버튼 오른쪽의 작은 창에 따로 둔다: 사용자 요청)
  const convTable = (canFood || canHammer) && (
        <table className="conv">
          {!floating && (
          <thead>
            <tr>
              <th>도시</th>
              {/* 3D 화면은 깔끔하게: 정산 뒤 일꾼 칸과 (식량 / 일꾼) 표기를 뺀다 (예상 창이 성장·기근을 보여 줌, 사용자 요청) */}
              {canFood && <th>{floating ? '식량→과학' : '식량→과학 (식량 / 일꾼)'}</th>}
              {canFood && !floating && <th>정산 뒤 일꾼</th>}
              {canHammer && <th>망치→과학 (합쳐 최대 2)</th>}
            </tr>
          </thead>
          )}
          <tbody>
            {cities.map((c) => {
              const workers = player.cities.find((x) => x.id === c.cityId)?.workers ?? 0
              return (
                <tr key={c.cityId}>
                  <td><CityTag id={c.cityId} /></td>
                  {canFood && (
                    <td>
                      {floating && <span className="conv-ico"><Res name="food" />→<Res name="science" /></span>}
                      <input type="range" min={0} max={c.food} value={foodBy[c.cityId] ?? 0} onChange={(e) => setFood(c.cityId, Number(e.target.value))} />{' '}
                      <b>{foodBy[c.cityId] ?? 0}</b>
                      {!floating && <small className="muted"> ({c.food} / {workers})</small>}
                    </td>
                  )}
                  {canFood && !floating && <td>{outlook(c.cityId, workers, c.food)}</td>}
                  {canHammer && (
                    <td>
                      {floating && <span className="conv-ico"><Res name="hammer" />→<Res name="science" /></span>}
                      <input type="range" min={0} max={Math.min(2, c.hammer)} value={hammerBy[c.cityId] ?? 0} onChange={(e) => setHammer(c.cityId, Number(e.target.value))} />{' '}
                      <b>{hammerBy[c.cityId] ?? 0}</b>
                      {!floating && <small className="muted"> (망치 {c.hammer})</small>}
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
  )
  const ui = (
    <div className={`panel${floating ? ` research-float${open && !leaving ? ' open' : ''}` : ''}`}>
      {/* 3D 화면: 제목·설명 글 없이 기술만 (스크롤 없이 한 화면에, 사용자 요청. 과학 합계는 예상 창·식량→과학 창에) */}
      {!floating && <h3>기술 연구 (한 차례에 1개)</h3>}
      {!floating && (
      <p>
        {ICON.science} 과학 {turn.yields.science}
        {canFood && ` (+식량 변환 ${foodConv})`}
        {canHammer && ` (+망치 변환 ${hammerConv})`} = <b>{pool}</b> · 남은 과학은 사라집니다.
      </p>
      )}
      {!floating && convTable}
      {pending && (
        <div className="confirm-bar">
          <span>{pending.text}</span>
          {pending.canRun && <button onClick={() => run(pending.techId)}>그대로 연구</button>}
          <button onClick={() => setPending(null)}>닫기</button>
        </div>
      )}
      <div className={floating ? 'cardgrid tech-chips' : 'cardgrid'} data-n={techs.length}>
        {techs.map((t) => {
          const reach = maxPool >= t.cost
          // 3D 화면: 카드 대신 기호·이름·병종·불가사의만 (설명은 기호를 누르면)
          if (floating) return <TechChip key={t.id} player={player} size={chipSize} tech={t} state={pool >= t.cost ? 'available' : reach ? 'reach' : 'off'} onClick={() => pick(t.id, t.cost)} />
          return (
            <TechCard
              key={t.id}
              tech={t}
              width={150}
              glow
              state={pool >= t.cost ? 'available' : 'idle'}
              disabled={!reach}
              note={
                pool >= t.cost
                  ? `${t.name} — 눌러서 연구`
                  : reach
                    ? `${t.name} — 식량·망치를 과학으로 바꾸면 연구할 수 있습니다 (${pool}/${t.cost})`
                    : `${t.name} — 과학이 모자랍니다 (${pool}/${t.cost})`
              }
              onClick={() => pick(t.id, t.cost)}
            />
          )
        })}
        {techs.length === 0 && <p className="muted">연구할 수 있는 기술이 없습니다.</p>}
      </div>
      {taken.length > 0 && (
        <p className="muted">
          이번 라운드에 앞사람이 이미 연구해서 고를 수 없는 기술: {taken.join(', ')}
          {' '}(교육학을 연구하면 이 제한이 사라집니다)
        </p>
      )}
      {!floating && <Help>{floating ? '기술을 누르면 바로 연구합니다. 기호를 누르면 효과가 보입니다. 흐린 기술은' : '카드를 누르면 바로 연구합니다. 흐린 카드는'} 식량·망치를 모두 바꿔도 과학이 모자랍니다. 과학이 모자라거나 남으면 얼마인지 알려 줍니다. 식량·망치는 위에서 직접 골라 바꿉니다.</Help>}
      {/* 3D 화면은 "다음" 화살표가 연구 안 하고 넘기기 */}
      {!floating && (
        <ConfirmButton className="" hotkey warn={skipWarn} onClick={() => leave(() => dispatch({ type: 'skipResearch' }))}>
          이번 차례는 연구하지 않음
        </ConfirmButton>
      )}
    </div>
  )
  return (
    <>
      {floating ? createPortal(ui, document.body) : ui}
      {floating &&
        convTable &&
        createPortal(
          <div className={`panel conv-float${open && !leaving ? ' open' : ''}`}>
            {convTable}
          </div>,
          document.body,
        )}
      <Forecast y={shown} player={player} skip={!!turn.skipFoodSettle} corner={floating} pushed={floating && open && !leaving} />
    </>
  )
}
