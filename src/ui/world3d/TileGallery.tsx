import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import tilesData from '../../engine/data/tiles.json'
import type { TileCard, Terrain } from '../../engine'
import { PLAYER_COLORS, cityModel, developedModel, showDeveloped, terrainModel, unitsModel, WORKER_COLOR } from './models'
import { preloadParts } from './parts'

type Item = { card: TileCard; label: string; worker?: string; flag?: string; city?: 'capital' | 'second'; dev?: boolean }

const card = (id: number, terrains: Terrain[], resource?: string): TileCard => ({ id, terrains, resource, printed: {} }) as TileCard

/** 카드 160장에서 지형+자원 조합을 한 번씩만 뽑고, 끝에 일꾼·깃발 예시를 붙인다 */
function items(): Item[] {
  const seen = new Set<string>()
  const out: Item[] = []
  for (const c of (tilesData as unknown as { cards: Omit<TileCard, 'id'>[] }).cards) {
    const key = c.terrains.join('+') + ':' + (c.resource ?? '') + ':' + (c.wonder ?? '')
    if (seen.has(key)) continue
    seen.add(key)
    const label = (c.terrains.join('+') || '(지형 없음)') + (c.resource ? ` · ${c.resource}` : '') + (c.wonder ? ` · ${c.wonder}` : '')
    out.push({ card: { ...c, id: out.length + 1 } as TileCard, label })
  }
  out.sort((a, b) => a.label.localeCompare(b.label))
  const n = 1000
  // 도시·유닛 예시는 맨 앞(왼쪽 위)에 둔다
  out.unshift(
    { card: card(n + 5, ['평지']), label: '수도 = 성 (세울 때 땅에서 솟아오름)', city: 'capital' },
    { card: card(n + 6, ['사막']), label: '두 번째 도시 = 작은 성', city: 'second' },
    // 자연경관·자원 위 도시: 경관 모형·개발 모형 없이 정한 바닥 그림만 깔고 성을 올린다
    ...['kilimanjaro', 'eldorado', 'old_faithful', 'king_solomons_mines', 'lake_victoria', 'great_barrier_reef'].map((w, i) => {
      const c = (tilesData as unknown as { cards: Omit<TileCard, 'id'>[] }).cards.find((x) => x.wonder === w)!
      return { card: { ...c, id: n + 40 + i } as TileCard, label: `도시 · ${w}`, city: 'capital' as const }
    }),
    { card: card(n + 47, ['언덕'], 'gold'), label: '도시 · 언덕 황금', city: 'capital' },
    { card: card(n + 48, ['해안'], 'fish'), label: '도시 · 해안 물고기', city: 'capital' },
    { card: card(n + 7, ['사막'], 'oil'), label: '석유 + 생물학 연구 뒤 = 시추 타워', dev: true },
    { card: card(n + 8, ['해안'], 'oil'), label: '바다 석유 + 생물학 연구 뒤 = 같은 시추 타워 (갑판 위)', dev: true },
    { card: card(n + 9, ['평지'], 'gold'), label: '황금 + 광업 연구 뒤 = 광산', dev: true },
    { card: card(n + 10, ['언덕'], 'copper'), label: '언덕 구리 + 청동기술 연구 뒤 = 광산', dev: true },
    { card: card(n + 11, ['평지'], 'uranium'), label: '우라늄 + 원자론 연구 뒤 = 방사능 드럼통', dev: true },
    { card: card(n + 15, ['숲', '언덕', '툰드라'], 'gems'), label: '숲+언덕+툰드라 보석 + 광업 연구 뒤 = 지형은 그대로, 보석 자리만 광산', dev: true },
    { card: card(n + 16, ['정글', '언덕'], 'coal'), label: '정글+언덕 석탄 + 산업화 연구 뒤 = 지형은 그대로, 석탄 자리만 공장', dev: true },
    { card: card(n + 17, ['평지'], 'cattle'), label: '소 + 축산 연구 뒤 = 두 마리', dev: true },
    { card: card(n + 18, ['해안'], 'fish'), label: '물고기 + 광학 연구 뒤 = 두 마리', dev: true },
    { card: card(n + 26, ['해안'], 'whale'), label: '고래 + 항해술 연구 뒤 = 몸을 드러냄 (전엔 물줄기만)', dev: true },
    { card: card(n + 24, ['해안'], 'crab'), label: '게 + 항해술 연구 뒤 = 어선 갑판에 잡힌 게', dev: true },
    { card: card(n + 25, ['해안'], 'pearls'), label: '진주 + 항해술 연구 뒤 = 어선 갑판에 잡힌 진주', dev: true },
    { card: card(n + 19, ['평지'], 'wheat'), label: '밀 + 농업 연구 뒤 = 누렇게 익음 (전엔 푸른 밀)', dev: true },
    { card: card(n + 20, ['정글'], 'banana'), label: '바나나 + 농업 연구 뒤 = 나무마다 주렁주렁', dev: true },
    { card: card(n + 21, ['정글'], 'cocoa'), label: '코코아 + 달력 연구 뒤 = 나무마다 주렁주렁', dev: true },
    { card: card(n + 22, ['평지'], 'sugar'), label: '설탕 + 달력 연구 뒤 = 사탕수수 옆 설탕 양동이', dev: true },
    { card: card(n + 23, ['사막'], 'incense'), label: '향 + 달력 연구 뒤 = 다 자란 유향 덤불', dev: true },
    { card: card(n + 14, ['평지'], 'salt'), label: '소금 + 채광 연구 뒤 = 광산 본부', dev: true },
    { card: card(n + 12, ['언덕'], 'coal'), label: '석탄 + 산업화 연구 뒤 = 공장', dev: true },
    { card: card(n + 13, ['사막'], 'aluminum'), label: '알루미늄 + 전기 연구 뒤 = 연구소', dev: true },
    { card: card(n, ['평지'], 'horse'), label: '일꾼 무리 (평지)', worker: WORKER_COLOR },
    { card: card(n + 1, ['숲']), label: '일꾼 무리 (숲)', worker: WORKER_COLOR },
    { card: card(n + 2, ['해안'], 'fish'), label: '일꾼 = 배 (바다)', worker: WORKER_COLOR },
    { card: card(n + 3, ['언덕'], 'iron'), label: '장군 = 점령 깃발', flag: PLAYER_COLORS[3] },
    { card: card(n + 4, ['평지'], 'wheat'), label: '몽골: 깃발이 일꾼을 에워쌈', worker: WORKER_COLOR, flag: PLAYER_COLORS[4] },
  )
  return out
}

/** 3D 타일 도감: 모든 지형+자원 조합을 한눈에 본다 (?lab=tiles) */
export function TileGallery({ onBack }: { onBack: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<string | null>(null)

  useEffect(() => {
    const el = host.current!
    preloadParts()
    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(2, devicePixelRatio))
    renderer.shadowMap.enabled = true
    el.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#bfdbe8')
    scene.add(new THREE.HemisphereLight('#ffffff', '#6b5a40', 1.1))
    const sun = new THREE.DirectionalLight('#ffffff', 2.2)
    sun.castShadow = true
    sun.shadow.mapSize.set(4096, 4096)
    // ?q=산 처럼 주면 이름에 그 글자가 든 타일만 늘어놓는다
    const filter = new URLSearchParams(location.search).get('q')
    // &q=산|호수 처럼 |로 나누면 그중 하나라도 들어간 것
    const list = items().filter((it) => !filter || filter.split('|').some((f) => it.label.includes(f)))
    const cols = Math.ceil(Math.sqrt(list.length * 1.4))
    const rows = Math.ceil(list.length / cols)
    const gap = 1.25
    const sc = sun.shadow.camera
    sc.left = sc.bottom = -Math.max(cols, rows) * gap * 0.75
    sc.right = sc.top = Math.max(cols, rows) * gap * 0.75
    sun.position.set(6, 12, 8)
    scene.add(sun, sun.target)
    const picks: THREE.Object3D[] = []
    list.forEach((it, i) => {
      const g = it.city ? cityModel(it.card, PLAYER_COLORS[0], it.city === 'capital') : terrainModel(it.card)
      if (it.worker || it.flag) g.add(unitsModel(it.card, it.worker, it.flag))
      const dev = it.dev ? developedModel(it.card) : null
      if (dev) {
        g.add(dev)
        showDeveloped(g, true) // 원래 자원은 감추고 테두리 나무 열매는 보인다
      }
      g.position.set(((i % cols) - (cols - 1) / 2) * gap, 0, (Math.floor(i / cols) - (rows - 1) / 2) * gap)
      g.userData.label = it.label
      scene.add(g)
      picks.push(g)
    })
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200)
    const q = new URLSearchParams(location.search)
    const zoom = Number(q.get('zoom') ?? 1)
    camera.position.set(0, cols * 1.15 / zoom, cols * 1.0 / zoom)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.zoomToCursor = true // 휠을 굴리면 마우스가 가리키는 타일 쪽으로 다가간다
    controls.target.set(0, 0, 0.3)
    controls.update()
    const resize = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      renderer.setSize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(el)
    const ray = new THREE.Raycaster()
    const ptr = new THREE.Vector2()
    const onMove = (e: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect()
      ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ptr, camera)
      const hit = ray.intersectObjects(picks, true)[0]
      let o: THREE.Object3D | null = hit?.object ?? null
      while (o && o.userData.label === undefined) o = o.parent
      setHover(o ? (o.userData.label as string) : null)
    }
    renderer.domElement.addEventListener('pointermove', onMove)
    let raf = 0
    const t0 = performance.now()
    const castles = picks.map((g) => g.getObjectByName('castle')).filter((c) => !!c)
    const loop = () => {
      raf = requestAnimationFrame(loop)
      // 성이 솟아오르는 모습을 4초마다 다시 보여 준다 (WorldScene.raise와 같은 곡선)
      const k = Math.min(1, (((performance.now() - t0) / 1000) % 4) / 1.3)
      const e = 1 + 2.6 * (k - 1) ** 3 + 1.6 * (k - 1) ** 2
      for (const c of castles) c.scale.set(1, Math.max(0.001, e), 1)
      renderer.render(scene, camera)
    }
    loop()
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      renderer.domElement.removeEventListener('pointermove', onMove)
      controls.dispose()
      renderer.dispose()
      el.removeChild(renderer.domElement)
    }
  }, [])

  return (
    <div className="lab world-lab">
      <div className="lab-bar">
        <button onClick={onBack}>← 처음 화면</button>
        <b>🧩 3D 타일 도감</b>
        <span className="muted">카드에 나오는 지형+자원 조합을 모두 늘어놓았습니다. 끌어서 돌리고, 휠로 확대합니다.</span>
      </div>
      <div className="world-stage" ref={host}>
        {hover && <div className="world-hover">{hover}</div>}
      </div>
    </div>
  )
}
