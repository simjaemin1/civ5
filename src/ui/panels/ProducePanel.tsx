import { CityTag } from '../icons'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { usePrefs } from '../prefsStore'
import { Board } from '../Board'
import { Crop } from '../cards/cardCrop'
import { ChipTip } from '../cards/ChipTip'
import { unitImage } from '../cards/unitImage'
import { cardImage } from '../cards/cardImages'
import { holdLimit, heldCount, MILITARY_CARDS, cardById, cardCost, cardStats, civById, declarationTargets, investableWonders, minHammers, uniqueOf, upgradeTargets } from '../../engine'
import { UnitCard } from '../cards/UnitCard'
import { catalogCard } from '../cards/unitImage'
import { WonderCard } from '../cards/WonderCard'
import { cardText, conditionText, ICON, josa, wonderEffectText } from '../format'
import type { PanelProps } from './types'
import { useTurnNext } from '../turnNav'
import { ConfirmButton } from '../ConfirmButton'
import { Help } from '../prefs'
import { cityCanProduce } from '../autoSkip'
import { battleCards, declCoastal, declTileName, produceBlock, roundBids } from '../gameInfo'

export function ProducePanel({ game, player, dispatch }: PanelProps) {
  const turn = player.turn!
  const civ = civById(player.civId)
  // 정책을 고를 차례가 남아 있으면 정책부터 (정책 조건이 붙은 불가사의가 틀어지지 않게)
  const mustPolicy = player.pendingPolicies > 0 || !!player.policyOffer
  // 카드 묶기(만들 수 있음/없음)는 정책 조건을 빼고 본다: 정책을 고르기 전에는 버튼만 잠근다
  const policyDone = mustPolicy ? { ...player, pendingPolicies: 0, policyOffer: undefined } : player
  const [amounts, setAmounts] = useState<Record<string, number>>({})
  // 3D 화면: 명령 창 대신 성을 눌러 그 도시에서 만들 수 있는 것만 띄운다 (사용자 요청)
  const floating = usePrefs().prefs.view3d
  const [openCity, setOpenCity] = useState<number | null>(null)
  const [ask, setAsk] = useState<{ cityId: number; unit?: { defId: string; unique?: string; name: string; cost: number; full: string | null }; wonder?: { id: string; name: string; h: number } } | null>(null)
  // 3D: 생산도 왼쪽 창이 스르륵 나와 그 안에서 고른다 (사용자 요청). 생산을 끝내면 들어간 뒤 넘어간다
  const [slid, setSlid] = useState(false)
  const [leaving, setLeaving] = useState(false)
  // 연구 창이 다 들어간 뒤에 나온다 (바로 같은 자리에 열리면 연구 창이 안 들어간 것처럼 보인다)
  useEffect(() => {
    const id = setTimeout(() => setSlid(true), 220)
    return () => clearTimeout(id)
  }, [])
  const leave = (f: () => void) => {
    if (!floating) return f()
    setLeaving(true)
    setTimeout(f, 170)
  }

  const upgrades = player.military
    .map((c) => ({ inst: c, lower: cardById(c.defId), options: upgradeTargets(player, c) }))
    .filter((x) => x.options.length > 0)

  const threats = game.declarations.filter((d) => d.defenderId === player.id)
  const bidsOf = (wonderId: string) => roundBids(game, wonderId)
  // 이번 라운드에 나보다 뒤에 차례가 남은 문명 수
  const later = game.order.slice(game.turnIdx + 1).filter((id) => !game.players[id].eliminated).length
  /** 이 금액으로 투자하면 이번 라운드에 몇 위인지 (앞사람 투자액은 공개) */
  const rankOf = (wonderId: string, amt: number): { text: string; cls: string } => {
    const { top } = bidsOf(wonderId)
    if (amt > top) return { text: later ? `망치 ${amt}이면 지금 단독 1위 (뒤에 ${later}명이 더 낼 수 있음)` : `망치 ${amt}이면 단독 1위 확정 (뒤에 투자할 사람이 없음)`, cls: 'ok' }
    if (amt === top) return { text: `망치 ${amt}이면 공동 1위 → 아무도 진척도를 못 얻음. 망치 ${top + 1} 이상 필요`, cls: 'error' }
    return { text: `망치 ${amt}이면 1위가 아님. 망치 ${top + 1} 이상 필요`, cls: 'error' }
  }
  const leftovers = player.cities
    .filter((c) => !turn.produced.includes(c.id) && cityCanProduce(game, player, c.id))
    .map((c) => `도시${c.id + 1} 망치 ${turn.yields.cities.find((y) => y.cityId === c.id)?.hammer ?? 0}`)
  const canUpgrade = !turn.upgraded && upgrades.some((u) => u.options.some((o) => cardCost(player, o) <= turn.yields.gold))
  const endWarn =
    leftovers.length || canUpgrade
      ? [leftovers.length ? `${leftovers.join(', ')}로 아직 생산할 수 있습니다` : '', canUpgrade ? `금 ${turn.yields.gold}로 승급할 수 있습니다` : '']
          .filter(Boolean)
          .join(' · ') + ' — 끝내면 사라집니다.'
      : null

  /** 이 도시에서 만들 수 있는(또는 이유가 있어 못 만드는) 군사 카드 목록 */
  const unitRows = (city: (typeof player.cities)[number], h: number) =>
    MILITARY_CARDS.flatMap((def) =>
      [...(def.uniqueOnly ? [] : [undefined]), ...civ.uniques.filter((u) => u.base === def.id).map((u) => u.name)]
        .filter((u) => player.techs.includes((u ? uniqueOf(player, u)?.tech : undefined) ?? def.tech))
        .map((u) => ({ def, unique: u, block: produceBlock(game, policyDone, def, u, city, h), cost: cardCost(player, def, u ? uniqueOf(player, u) : undefined) })),
    )

  const upgradeBlock = (
      <details>
        <summary>금으로 승급 ({upgrades.length}장 가능, 한 차례에 한 장{turn.upgraded ? ' — 이번 차례 사용함' : ''})</summary>
        <div className="list">
          {upgrades.map(({ inst, lower, options }) => (
            <div key={inst.uid} className="upgrade-row">
              <div className="policy-pick">
                <UnitCard card={inst} width={110} title={`승급 전: ${lower.name} — 승급하면 새 카드의 방향은 무작위로 정해집니다`} />
                <small className="muted">승급 전 {lower.name}</small>
              </div>
              <div className="upgrade-opts">
              {options.map((upper) => {
                const cost = cardCost(player, upper)
                // 승급하면 상위 카드가 1장 늘어난다: 이미 한도(5장, 고유 유닛의 기초 카드는 2장)면 넘친 1장을 골라 버려야 한다 (고유 유닛 승급은 따로 셈)
                const limit = holdLimit(player, upper.id)
                const full = heldCount(player, upper.id) >= limit
                return (
                  <div key={upper.id} className="row">
                    <span>→</span>
                    <UnitCard card={catalogCard(upper.id)} width={100} />
                    <small className="muted">방향은 무작위, 중간 등급 건너뛰기 가능</small>
                    <b>
                      {ICON.gold}
                      {cost}
                    </b>
                    <ConfirmButton
                      className=""
                      disabled={mustPolicy || turn.upgraded || turn.yields.gold < cost}
                      warn={full ? `${josa(upper.name, '을', '를')} 이미 ${limit}장 가지고 있습니다. 승급하면 1장을 골라 버려야 합니다` : null}
                      onClick={() => dispatch({ type: 'upgrade', uid: inst.uid, toDefId: upper.id })}
                    >
                      승급
                    </ConfirmButton>
                    {full && <small className="warn">⚠ {upper.name} 이미 {limit}장 보유: 승급하면 1장을 골라 버립니다</small>}
                    {civ.uniques
                      .filter((u) => u.base === upper.id && (game.uniqueSupply[u.name]?.length ?? 0) > 0)
                      .map((u) => (
                        <button key={u.name} disabled={mustPolicy || turn.upgraded || turn.yields.gold < cost || !player.techs.includes(u.tech ?? upper.tech)} onClick={() => dispatch({ type: 'upgrade', uid: inst.uid, unique: u.name })}>
                          {u.name}(으)로 승급 (남은 {game.uniqueSupply[u.name].length}/3장)
                        </button>
                      ))}
                  </div>
                )
              })}
              </div>
            </div>
          ))}
        </div>
      </details>
  )
  const myCardsBlock = player.military.length > 0 && (
        <details open>
          <summary>내 군사 카드 ({player.military.length}장) — 방향은 나만 볼 수 있습니다</summary>
          <div className="unit-row">
            {player.military.map((c) => (
              <div key={c.uid} className="policy-pick">
                <UnitCard card={c} width={130} />
                {player.civId === 'india' && (
                  <ConfirmButton className="" warn="이 카드를 공용 덱에 돌려 파괴합니다 (식량 +2)." onClick={() => dispatch({ type: 'sacrificeCard', uid: c.uid })}>
                    파괴 (식량 +2)
                  </ConfirmButton>
                )}
              </div>
            ))}
          </div>
        </details>
      )

  /** 3D 화면의 생산: 성(도시 타일)을 누르면 그 도시에서 만들 수 있는 군사 카드·불가사의가 기호와 이름으로 뜬다. 누르면 "정말 생산하시겠습니까?" */
  const produce3d = () => {
    const cityTile = (cityId: number) => player.cities.find((c) => c.id === cityId)?.tiles.find((t) => t.role === 'city')?.card.id
    const canCity = (cityId: number) => !turn.produced.includes(cityId) && cityCanProduce(game, player, cityId)
    // 고른 도시가 없으면 아직 생산할 수 있는 첫 도시를 보여 준다 (생산하면 다음 도시로)
    const shownCity = openCity ?? player.cities.find((c) => canCity(c.id))?.id ?? player.cities[0]?.id ?? null
    const city = shownCity !== null ? player.cities.find((c) => c.id === shownCity) : undefined
    const h = city ? (turn.yields.cities.find((c) => c.cityId === city.id)?.hammer ?? 0) : 0
    const tip = (lines: (string | false | null | undefined)[]) => (
      <ChipTip>{lines.filter(Boolean).map((l, i) => (i === 0 ? <b key={i}>{l}</b> : <span key={i}>· {l}</span>))}</ChipTip>
    )
    const popup = city && (
      <div className="produce-city">
        <p className="produce-city-head">
          <CityTag id={city.id} /> {ICON.hammer} 망치 {h} <span className="muted">{turn.produced.includes(city.id) ? '이번 차례 생산을 마쳤습니다' : '만들 것을 누르세요'}</span>
        </p>
        <div className="cardgrid tech-chips">
          {investableWonders(game, player, city).map((w) => {
            const min = minHammers(player, w)
            const prog = game.wonderProgress[w.id] ?? {}
            const can = !mustPolicy && h >= min
            return (
              <button key={w.id} type="button" className={`tech-chip prod-chip wonder ${can ? 'available' : 'off'}`} aria-disabled={!can} onClick={() => can && setAsk({ cityId: city.id, wonder: { id: w.id, name: w.name, h } })}>
                <span className="prod-id">
                  <Crop src={cardImage('wonder', w.id)} kind="wonder" size={92} alt={w.name} />
                  {/* 기호를 누르면 능력·효과·필요 망치 (사용자 요청). 나머지 자리를 누르면 생산 */}
                  {tip([
                  w.name,
                  `효과: ${w.effects.map(wonderEffectText).join(', ')}`,
                  `조건: ${conditionText(w.condition)}`,
                  `최소 망치 ${min} · 진척도 필요 ${w.progressNeeded}`,
                  `진척도: ${game.players.map((p) => `${civById(p.civId).name} ${prog[p.id] ?? 0}`).join(' / ')}`,
                  `이번 라운드 투자: ${bidsOf(w.id).bids.length ? bidsOf(w.id).bids.map((b) => `${civById(game.players[b.playerId].civId).name} ${b.hammers}`).join(' · ') : '아직 없음'}`,
                  h < min && `이 도시 망치(${h})가 최소보다 적습니다`,
                ])}
                </span>
                <span className="tech-chip-name">{w.name}</span>
                <span className="tech-chip-cost">🏛 불가사의</span>
              </button>
            )
          })}
          {unitRows(city, h)
            .filter((r) => !r.block)
            .map((r) => {
              const st = cardStats({ uid: 0, ...catalogCard(r.def.id, r.unique) })
              const name = r.unique ?? r.def.name
              const limit = holdLimit(player, r.def.id)
              const full = !r.unique && heldCount(player, r.def.id) >= limit ? `${josa(name, '을', '를')} 이미 ${limit}장 가지고 있습니다. 만들면 1장을 골라 버려야 합니다` : null
              const ability = cardText({ defId: r.def.id, unique: r.unique }, false).replace(`${st.name} `, '')
              return (
                <button key={`${r.def.id}:${r.unique ?? ''}`} type="button" className={`tech-chip prod-chip ${mustPolicy ? 'off' : 'available'}`} aria-disabled={mustPolicy} onClick={() => !mustPolicy && setAsk({ cityId: city.id, unit: { defId: r.def.id, unique: r.unique, name, cost: r.cost, full } })}>
                  <span className="prod-id">
                    <Crop src={unitImage(catalogCard(r.def.id, r.unique))} kind="unit" size={92} alt={name} />
                    {tip([
                    name,
                    `능력: ${ability}`,
                    st.text && `효과: ${st.text}`,
                    `필요 망치 ${r.cost}`,
                    full && `⚠ ${full}`,
                  ])}
                  </span>
                  <span className="tech-chip-name">{name}</span>
                  {r.unique && <span className="tech-chip-cost">고유 유닛 {game.uniqueSupply[r.unique]?.length ?? 0}/3</span>}
                </button>
              )
            })}
        </div>
        {!turn.produced.includes(city.id) && investableWonders(game, player, city).length === 0 && unitRows(city, h).every((r) => r.block) && <p className="muted">지금 이 도시에서 만들 수 있는 것이 없습니다.</p>}
      </div>
    )
    const amtKey = ask?.wonder ? `${ask.cityId}:${ask.wonder.id}` : ''
    const amt = ask?.wonder ? (amounts[amtKey] ?? ask.wonder.h) : 0
    const wdef = ask?.wonder ? investableWonders(game, player, player.cities.find((c) => c.id === ask.cityId)!).find((w) => w.id === ask.wonder!.id) : undefined
    const dialog = ask && (
      <div className="scout-ask-back" onPointerDown={(e) => e.target === e.currentTarget && setAsk(null)}>
        <div className="scout-ask" role="alertdialog" aria-label="생산 확인">
          {ask.unit ? (
            <>
              <p>
                <b>{ask.unit.name}</b>
                {josa(ask.unit.name, '을', '를').slice(ask.unit.name.length)} 정말 생산하시겠습니까? <span className="muted">({ICON.hammer}
                {ask.unit.cost})</span>
              </p>
              {ask.unit.full && <p className="warn">⚠ {ask.unit.full}</p>}
            </>
          ) : (
            <>
              <p>
                <b>{ask.wonder!.name}</b>에 정말 투자하시겠습니까?
              </p>
              <p className="row" style={{ justifyContent: 'center' }}>
                {ICON.hammer}
                <input type="number" min={0} max={ask.wonder!.h} value={amt} style={{ width: 60 }} onChange={(e) => setAmounts({ ...amounts, [amtKey]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
                <small className="muted">/ {ask.wonder!.h} (최소 {wdef ? minHammers(player, wdef) : 0})</small>
              </p>
              <small className={rankOf(ask.wonder!.id, amt).cls}>{rankOf(ask.wonder!.id, amt).text}</small>
            </>
          )}
          <div className="row">
            <button
              className="primary"
              autoFocus
              disabled={!!ask.wonder && (!wdef || amt < minHammers(player, wdef) || amt > ask.wonder.h)}
              onClick={() => {
                const a = ask
                setAsk(null)
                setOpenCity(null)
                if (a.unit) dispatch({ type: 'produce', cityId: a.cityId, defId: a.unit.defId, unique: a.unit.unique })
                else dispatch({ type: 'invest', cityId: a.cityId, wonderId: a.wonder!.id, hammers: amt })
              }}
            >
              {ask.unit ? '생산' : '투자'}
            </button>
            <button onClick={() => setAsk(null)}>취소</button>
          </div>
        </div>
      </div>
    )
    const side = (
      <div className={`panel research-float produce-side${slid && !leaving ? ' open' : ''}`}>
        <h3>생산 (도시마다 1개)</h3>
        {mustPolicy && <p className="enemy-pick">정책을 먼저 정하세요. 정책을 정한 뒤에 생산·투자·승급할 수 있습니다.</p>}
        {threats.length > 0 && <p className="threat-line">⚔ 이번 라운드에 선전포고를 받았습니다 — 정산 때 전투합니다</p>}
        {player.cities.length > 1 && (
          <div className="row produce-cities">
            {player.cities.map((c) => {
              const hh = turn.yields.cities.find((y) => y.cityId === c.id)?.hammer ?? 0
              const done = turn.produced.includes(c.id)
              return (
                <button key={c.id} className={shownCity === c.id ? 'primary' : ''} onClick={() => setOpenCity(c.id)} title={done ? '이 도시는 이번 차례에 생산을 마쳤습니다' : '이 도시에서 만들 수 있는 것 보기 (성을 눌러도 됩니다)'}>
                  <CityTag id={c.id} /> {ICON.hammer}
                  {hh} {done ? '✓' : ''}
                </button>
              )
            })}
          </div>
        )}
        {popup}
        <details className="produce-more">
          <summary>
            {ICON.gold} {turn.yields.gold} · 금으로 승급 ({upgrades.length}) · 내 군사 카드 ({player.military.length})
          </summary>
          {upgradeBlock}
          {myCardsBlock}
        </details>
      </div>
    )
    return (
      <>
        <Board game={game} player={player} selectable={(cId, tId) => tId === cityTile(cId) && canCity(cId)} onTileClick={(cId) => setOpenCity(cId)} selectedTile={city ? { cityId: city.id, tileId: cityTile(city.id)! } : null} />
        {createPortal(
          <>
            {side}
            {dialog}
          </>,
          document.body,
        )}
      </>
    )
  }


  // 3D 화면 오른쪽 아래 "다음" 화살표: 생산 끝내기
  useTurnNext({ label: declarationTargets(game, player).length > 0 ? '생산 끝내기 → 선전포고' : '생산 끝내기', warn: endWarn, ready: !endWarn, run: () => leave(() => dispatch({ type: 'endProduction' })) })
  if (floating) return produce3d()

  return (
    <div className="panel">
      <h3>생산 (도시마다 1개: 군사 카드 또는 불가사의 투자)</h3>
      {mustPolicy && <p className="enemy-pick">정책을 먼저 정하세요. 정책을 정한 뒤에 생산·투자·승급할 수 있습니다.</p>}
      {threats.length > 0 && (
        <div className="threat-banner">
          <b>⚔ 이번 라운드에 선전포고를 받았습니다</b> — 정산 때 전투합니다. 지금 군사 카드를 만들어 대비할 수 있습니다.
          <ul className="plain">
            {threats.map((d, i) => (
              <li key={i}>
                {civById(game.players[d.attackerId].civId).name} → {declTileName(game, d)} (전투 카드: 상대 {battleCards(game.players[d.attackerId], declCoastal(game, d))}장, 나{' '}
                {battleCards(player, declCoastal(game, d))}장 · 동점이면 내가 이김)
              </li>
            ))}
          </ul>
        </div>
      )}
      <p>
        {ICON.gold} 금 {turn.yields.gold} <span className="muted">(승급에만 사용)</span>
      </p>
      <Help>쓰지 않은 망치와 금은 이 차례가 끝나면 사라집니다. 불가사의는 이번 라운드 투자액이 공개되므로, 앞사람보다 많이 내야 진척도를 얻습니다.</Help>
      {player.cities.map((city) => {
        const h = turn.yields.cities.find((c) => c.cityId === city.id)!.hammer
        const done = turn.produced.includes(city.id)
        const wonders = investableWonders(game, player, city)
        return (
          <section key={city.id} className="city-prod">
            <h4>
              <CityTag id={city.id} /> {ICON.hammer} 망치 {h} {done && <span className="ok">(생산 완료)</span>}
            </h4>
            {!done && (
              <>
                <details open>
                  <summary>불가사의 투자 ({wonders.length}개 가능)</summary>
                  <div className="list">
                    {wonders.map((w) => {
                      const amt = amounts[`${city.id}:${w.id}`] ?? h
                      const prog = game.wonderProgress[w.id] ?? {}
                      return (
                        <div key={w.id} className="wonder-row">
                          <WonderCard wonder={w} width={240} />
                          <div className="controls">
                            <b>{w.name}</b>
                            <small>
                              최소 {minHammers(player, w)} · 조건: {conditionText(w.condition)} · {w.effects.map(wonderEffectText).join(', ')}
                            </small>
                            <small>
                              진척도 (필요 {w.progressNeeded}): {game.players.map((p) => `${civById(p.civId).name} ${prog[p.id] ?? 0}`).join(' / ')}
                            </small>
                            <small>
                              이번 라운드 투자:{' '}
                              {bidsOf(w.id).bids.length
                                ? bidsOf(w.id).bids.map((b) => `${civById(game.players[b.playerId].civId).name} 망치 ${b.hammers}`).join(' · ')
                                : '아직 없음'}
                            </small>
                            <small className={rankOf(w.id, amt).cls}>{rankOf(w.id, amt).text}</small>
                            <div className="row">
                              <input
                                type="number"
                                min={0}
                                max={h}
                                value={amt}
                                style={{ width: 56 }}
                                step={1}
                                onChange={(e) => setAmounts({ ...amounts, [`${city.id}:${w.id}`]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                              />
                              <button disabled={mustPolicy || amt < minHammers(player, w) || amt > h} onClick={() => dispatch({ type: 'invest', cityId: city.id, wonderId: w.id, hammers: amt })}>
                                투자
                              </button>
                              {h < minHammers(player, w) ? (
                                <small className="error">망치가 최소 {minHammers(player, w)}보다 적습니다</small>
                              ) : amt < minHammers(player, w) ? (
                                <small className="error">최소 {minHammers(player, w)} 이상</small>
                              ) : amt > h ? (
                                <small className="error">이 도시 망치는 {h}입니다</small>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                    {wonders.length === 0 && <small className="muted">투자할 수 있는 불가사의가 없습니다 (기술·건설 조건 확인).</small>}
                  </div>
                </details>
                <details open>
                  <summary>군사 카드 생산</summary>
                  <Help>방향이 있는 카드는 생산할 때 무작위로 정해지고, 고유 유닛은 3장만 존재합니다. 방향이 정해지면 그 전으로 되돌릴 수 없습니다.</Help>
                  {(() => {
                    const rows = unitRows(city, h)
                    const ok = rows.filter((r) => !r.block)
                    const no = rows.filter((r) => r.block)
                    // 카드 그림으로 보여 준다: 만들 수 있는 카드는 앞에, 만들 수 없는 카드는 이유와 함께 접어 둔다
                    const card = (r: (typeof rows)[number]) => {
                      const limit = holdLimit(player, r.def.id)
                      const full = !r.unique && heldCount(player, r.def.id) >= limit
                      return (
                      <div key={`${r.def.id}:${r.unique ?? ''}`} className={`policy-pick prod-card${r.block ? ' blocked' : ''}`}>
                        <UnitCard card={catalogCard(r.def.id, r.unique)} width={120} />
                        {r.unique && <small className="muted">고유 유닛 — 남은 {game.uniqueSupply[r.unique]?.length ?? 0}/3장</small>}
                        {full && !r.block && <small className="warn">⚠ 이미 {limit}장 보유{limit < 5 ? ' (고유 유닛의 기초 카드는 2장까지)' : ''}: 생산하면 1장을 골라 버립니다</small>}
                        <ConfirmButton
                          className=""
                          disabled={mustPolicy || !!r.block}
                          title={r.block ?? cardText({ defId: r.def.id, unique: r.unique })}
                          warn={full ? `${josa(r.unique ?? r.def.name, '을', '를')} 이미 ${limit}장 가지고 있습니다. 만들면 1장을 골라 버려야 합니다` : null}
                          onClick={() => dispatch({ type: 'produce', cityId: city.id, defId: r.def.id, unique: r.unique })}
                        >
                          생산 {ICON.hammer}
                          {r.cost}
                        </ConfirmButton>
                        {r.block && <small className="muted">{r.block}</small>}
                      </div>
                      )
                    }
                    return (
                      <>
                        <div className="unit-row">{ok.map(card)}</div>
                        {ok.length === 0 && rows.length > 0 && <small className="muted">지금 이 도시에서 만들 수 있는 군사 카드가 없습니다.</small>}
                        {no.length > 0 && (
                          <details>
                            <summary className="muted">만들 수 없는 카드 {no.length}종 (이유 보기)</summary>
                            <div className="unit-row">{no.map(card)}</div>
                          </details>
                        )}
                        {rows.length === 0 && (
                          <small className="muted">아직 군사 카드를 해금하지 않았습니다. 농업(전사)·궁술(궁수)·청동기술(창병)·목축업(전차)을 연구하세요.</small>
                        )}
                      </>
                    )
                  })()}
                </details>
              </>
            )}
          </section>
        )
      })}

      {upgradeBlock}
      {myCardsBlock}

      <div className="row">
        <ConfirmButton hotkey warn={endWarn} onClick={() => dispatch({ type: 'endProduction' })}>
          {declarationTargets(game, player).length > 0 ? '생산 끝내기 → ④ 선전포고' : '생산 끝내기 → 식량 정산·차례 끝'}
        </ConfirmButton>
      </div>
    </div>
  )
}
