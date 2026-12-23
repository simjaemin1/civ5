import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { Declaration, Player } from '../../engine'
import { CELL, playerSpots, spotsCenter, worldSpots } from './layout'
import type { LayoutMode } from './layout'
import { workerAnchors } from '../workerDrag'
import type { TileSpot } from './layout'
import { PLAYER_COLORS, cityModel, developTech, developedModel, dimModel, frameModel, showDeveloped, terrainModel, unitsModel, WORKER_COLOR } from './models'
import { thud } from './thud'

/** 도시 타일 옆 빈 칸 후보 (앞쪽 대각선부터) */
const BESIDE: [number, number][] = [[1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [-2, 0], [0, 2], [0, -2], [2, 1], [-2, 1], [2, -1], [-2, -1], [1, 2], [-1, 2], [1, -2], [-1, -2]]

/** 휴대폰(좁은 화면)은 추가 타일을 아래로 이어 붙이고, 컴퓨터는 원형으로 사방에 고르게 붙인다 (사용자 요청) */
const layoutMode = (): LayoutMode => (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 760px)').matches ? 'rows' : 'ring')
const DROP_FROM = 7
const GRAVITY = 32
/** 새 타일 여러 장이 한꺼번에 생기면 이 간격으로 차례차례 떨어진다 (초) */
const RAISE_TIME = 1.3
const STAGGER = 0.28
/** 누른 뒤 이만큼(px) 넘게 끌면 카메라 돌리기로 보고 누름으로 치지 않는다 */
const CLICK_SLOP = 6

/** 타일 표시 상태: 고를 수 있음(금색), 고름(초록, 살짝 들림), 누를 수 없음(어둡게) */
export type TileMark = 'selectable' | 'selected' | 'disabled' | null

/** 장면에 넘기는 한 문명의 영토와 표시 */
export interface Territory {
  player: Player
  players: Player[]
  /** 있으면 이 타일들에 일꾼을 그린다 (일꾼 배치 중). 없으면 상태의 일꾼 그대로 */
  placed?: Set<number>
  generalPlaced?: Set<number>
  /** 이 영토를 노리는 선전포고 (목표 타일에 빨간 테두리) */
  declarations?: Declaration[]
  mark?: (cityId: number, tileId: number) => TileMark
  /** 누를 수 있는 타일인지 (없으면 아무것도 누를 수 없다) */
  clickable?: (cityId: number, tileId: number) => boolean
}

interface TileObj {
  id: number
  group: THREE.Group
  /** 떨어지는 중: 남은 지연, 높이, 속도 */
  drop?: { delay: number; y: number; vy: number; bounced: boolean }
  /** 착지 뒤 눌렸다 펴지는 시간 */
  squash?: number
  /** 사라지는 중 (원자폭탄 등) */
  vanish?: number
  /** 도시를 막 세웠을 때 성이 땅에서 솟아오르는 시간 (착지 뒤 시작) */
  build?: number
  /** 일꾼·장군·깃발·테두리처럼 상태에 따라 매번 다시 놓는 것 */
  extras: THREE.Object3D[]
  /** 고른 타일은 살짝 들어 올린다 */
  lift: number
  liftTo: number
}

interface Dust {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  life: number
}

/**
 * 한 문명의 영토를 3D로 그린다. sync()로 게임 상태를 넘기면 새로 생긴 타일은 위에서 떨어져 "쿵" 하고 붙는다.
 * React와 분리된 순수 three.js 코드다. 시연 화면(WorldLab)과 게임 판(Board3D)이 같이 쓴다.
 */
export class WorldScene {
  readonly renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private controls: OrbitControls
  private tiles = new Map<number, TileObj>()
  private dust: Dust[] = []
  private shake = 0
  private clock = new THREE.Clock()
  private raf = 0
  private ro: ResizeObserver
  private raycaster = new THREE.Raycaster()
  private pointer = new THREE.Vector2(9, 9)
  private down: { x: number; y: number } | null = null
  private spots: TileSpot[] = []
  /** 문명별 영토 표시 (누를 수 있는지·테두리) */
  private inputs = new Map<number, Territory>()
  /** 문명별 섬 가운데와 크기 */
  private centers = new Map<number, { x: number; z: number; span: number }>()
  private hoverId: number | null = null
  private dustGeo = new THREE.SphereGeometry(0.05, 10, 8)
  private dustMat = new THREE.MeshStandardMaterial({ color: '#b59a74', roughness: 1, transparent: true })
  private camTarget = new THREE.Vector3()
  /** 영토가 화면에 꽉 차는 카메라 거리 */
  private fitDist = 6
  private playerKey = ''
  private host: HTMLElement
  sound = true
  /** 마우스가 올라간 타일 (화면에 이름을 띄울 때 쓴다) */
  onHover: ((spot: TileSpot | null) => void) | null = null
  /** 카메라가 보고 있는 문명이 바뀌면 (카메라 가운데에 가장 가까운 섬) */
  onView: ((playerId: number) => void) | null = null
  private viewing: number | undefined
  /** 누를 수 있는 타일을 눌렀을 때 */
  onTileClick: ((cityId: number, tileId: number, playerId: number) => void) | null = null
  /** 타일에 올린 일꾼 모형을 끌어 다른 타일로 옮긴다 (일꾼 배치 중) */
  onWorkerMove: ((playerId: number, fromTile: number, toCityId: number, toTile: number) => void) | null = null
  /** 끌고 있는 일꾼 (손가락·마우스를 따라다니는 토큰 그림) */
  private wdrag: { spot: TileSpot; x: number; y: number; ghost: HTMLImageElement | null } | null = null
  /** 도시마다 따라다니는 HTML 이름표 ("문명 id:도시 id" → 요소). 매 프레임 도시 위로 옮긴다 */
  readonly cityLabels = new Map<string, HTMLElement>()
  /** 타일별 산출 배지 (키 = "문명id:타일id"): 타일 위에 떠서 늘 카메라를 본다 */
  readonly tileLabels = new Map<string, HTMLElement>()

  constructor(host: HTMLElement) {
    this.host = host
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    host.appendChild(this.renderer.domElement)

    this.scene.background = new THREE.Color('#9fd0f0')
    this.scene.fog = new THREE.Fog('#9fd0f0', 18, 42)

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200)
    this.camera.position.set(0, 7.5, 7.5)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.maxPolarAngle = 1.25
    this.controls.minDistance = 3
    this.controls.maxDistance = 22
    this.controls.addEventListener('start', () => {
      this.follow = false
      this.flight = null
    })

    // 빛: 하늘빛 + 해(그림자)
    this.scene.add(new THREE.HemisphereLight('#dff1ff', '#6b5a3a', 1.1))
    const sun = new THREE.DirectionalLight('#fff3dc', 2.2)
    sun.position.set(6, 10, 4)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    const sc = sun.shadow.camera
    sc.left = -14
    sc.right = 14
    sc.top = 14
    sc.bottom = -14
    sun.shadow.bias = -0.0005
    this.scene.add(sun)
    this.scene.add(sun.target)
    this.sun = sun

    // 바다
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: '#2f7fb8', roughness: 0.35, metalness: 0.05 }))
    sea.rotation.x = -Math.PI / 2
    sea.position.y = -0.05
    sea.receiveShadow = true
    this.scene.add(sea)

    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(host)
    this.resize()
    const el = this.renderer.domElement
    el.addEventListener('pointermove', this.onPointer)
    el.addEventListener('pointerleave', this.onLeave)
    el.addEventListener('pointerdown', this.onDown)
    el.addEventListener('pointerup', this.onUp)
    el.addEventListener('pointercancel', this.onCancel)
    this.loop()
  }

  private sun: THREE.DirectionalLight

  private setPointer(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect()
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
  }
  private onPointer = (e: PointerEvent) => {
    this.setPointer(e)
    const g = this.wdrag
    if (!g) return
    if (!g.ghost && Math.hypot(e.clientX - g.x, e.clientY - g.y) > CLICK_SLOP) {
      // 일꾼을 집어 든다: 지도 끌기를 멈추고 토큰 그림이 손을 따라온다
      const img = document.createElement('img')
      img.className = 'worker-ghost'
      img.alt = ''
      void import('./workerToken').then((m) => m.workerTokenImage()).then((url) => (img.src = url))
      document.body.appendChild(img)
      g.ghost = img
    }
    if (g.ghost) {
      g.ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px) translate(-50%, -60%)`
      const t = this.pick()
      this.setHover(t && t !== g.spot && this.canClick(t) ? t : null)
    }
  }
  private onCancel = () => {
    this.endWorkerDrag()
    this.setHover(null)
  }
  private endWorkerDrag() {
    this.wdrag?.ghost?.remove()
    this.wdrag = null
    this.controls.enabled = true
  }
  private onLeave = () => {
    this.pointer.set(9, 9)
    this.setHover(null)
  }
  private onDown = (e: PointerEvent) => {
    this.down = { x: e.clientX, y: e.clientY }
    if (e.button !== 0 || !this.onWorkerMove) return
    // 일꾼이 올라간 내 타일을 누르면 그 일꾼을 끌 수 있다 (조금 움직이면 집어 든다, 그냥 떼면 지금처럼 내리기)
    this.setPointer(e)
    const s = this.pick()
    const inp = s ? this.inputs.get(s.playerId) : undefined
    if (s && inp?.placed?.has(s.tile.card.id) && this.canClick(s)) {
      this.wdrag = { spot: s, x: e.clientX, y: e.clientY, ghost: null }
      this.controls.enabled = false
      this.renderer.domElement.setPointerCapture(e.pointerId)
    }
  }
  private onUp = (e: PointerEvent) => {
    const d = this.down
    this.down = null
    const g = this.wdrag
    if (g) {
      this.endWorkerDrag()
      if (g.ghost) {
        this.setPointer(e)
        const t = this.pick()
        this.setHover(null)
        if (t && t !== g.spot && t.playerId === g.spot.playerId && this.canClick(t)) this.onWorkerMove?.(g.spot.playerId, g.spot.tile.card.id, t.cityId, t.tile.card.id)
        return
      }
    }
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > CLICK_SLOP) return
    this.setPointer(e)
    const spot = this.pick()
    if (spot && this.canClick(spot)) this.onTileClick?.(spot.cityId, spot.tile.card.id, spot.playerId)
  }

  private canClick(s: TileSpot): boolean {
    return !!this.inputs.get(s.playerId)?.clickable?.(s.cityId, s.tile.card.id)
  }

  private resize() {
    const w = this.host.clientWidth || 1
    const h = this.host.clientHeight || 1
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  /**
   * 게임 상태를 화면에 맞춘다. 영토 하나를 주면 그 문명만, 여럿을 주면 섬처럼 나란히 한 지도에 그린다.
   * 장면에 없던 타일은 떨어뜨리고(isNew가 있으면 그것이 true인 타일만), 없어진 타일은 줄여서 치운다.
   * focusId가 바뀌면 카메라가 그 문명의 섬으로 날아간다.
   */
  sync(input: Territory | Territory[], opts: { isNew?: (playerId: number, tileId: number) => boolean; focusId?: number } = {}) {
    const list = Array.isArray(input) ? input : [input]
    const key = list.length === 1 ? `one:${list[0].player.id}` : 'world'
    const fresh = key !== this.playerKey
    if (fresh) {
      // 다른 문명 하나를 보면 처음부터 다시 그린다
      for (const o of this.tiles.values()) this.disposeTile(o)
      this.tiles.clear()
      this.playerKey = key
    }
    this.inputs = new Map(list.map((t) => [t.player.id, t]))
    if (list.length === 1) {
      this.spots = playerSpots(list[0].player, undefined, layoutMode())
      const c = spotsCenter(this.spots)
      this.centers = new Map([[list[0].player.id, { ...c, span: this.spanOf(this.spots) }]])
    } else {
      const w = worldSpots(list.map((t) => t.player), layoutMode())
      this.spots = w.spots
      this.centers = w.centers
    }
    const seen = new Set<number>()
    let order = 0
    for (const s of this.spots) {
      const t = this.inputs.get(s.playerId)!
      const color = PLAYER_COLORS[s.playerId % PLAYER_COLORS.length]
      const id = s.tile.card.id
      seen.add(id)
      let o = this.tiles.get(id)
      if (!o) {
        const city = s.tile.role === 'city'
        const capital = t.player.cities[0]?.id === s.cityId
        const group = city ? cityModel(s.tile.card, color, capital) : terrainModel(s.tile.card)
        group.userData.cardId = id
        this.scene.add(group)
        o = { id, group, extras: [], lift: 0, liftTo: 0 }
        if (opts.isNew ? opts.isNew(s.playerId, id) : true) {
          o.drop = { delay: order++ * STAGGER, y: DROP_FROM, vy: 0, bounced: false }
          if (city) {
            o.build = 0
            group.getObjectByName('castle')?.scale.set(1, 0.001, 1)
          }
        }
        this.tiles.set(id, o)
      }
      o.group.position.x = s.x
      o.group.position.z = s.z
      this.decorate(o, s, t, color)
    }
    for (const o of this.tiles.values()) if (!seen.has(o.id) && o.vanish === undefined) o.vanish = 0
    const focus = opts.focusId !== undefined && this.centers.has(opts.focusId) ? opts.focusId : list[0]?.player.id
    if (focus !== undefined) this.aim(focus, fresh || focus !== this.focusId)
    this.focusId = focus
  }

  private focusId: number | undefined

  private spanOf(spots: TileSpot[]): number {
    if (!spots.length) return 3
    const xs = spots.map((s) => s.gx)
    const ys = spots.map((s) => s.gy)
    return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 1
  }

  /** 카메라가 볼 곳을 그 문명의 섬으로 정한다. jump면 카메라도 바로 옮긴다 */
  private aim(playerId: number, jump: boolean) {
    const c = this.centers.get(playerId)
    if (!c) return
    // 영토를 화면 아래쪽에 둔다 (위쪽은 패널이 덮으므로 비워 두고, 아래에 빈 바다를 남기지 않는다)
    this.camTarget.set(c.x, 0, c.z - 0.3 - c.span * 0.1)
    // 여러 문명을 한 지도에 그릴 때는 이웃 섬도 조금 보이게 더 멀리서 본다
    this.fitDist = Math.min(18, Math.max(4.2, (c.span + 1) * (this.inputs.size > 1 ? 1.65 : 1.3)))
    this.sun.position.set(c.x + 6, 10, c.z + 4)
    this.sun.target.position.set(c.x, 0, c.z)
    if (jump) this.flyTo()
  }

  /** 일꾼·장군·점령 깃발·테두리·어둡게를 상태대로 다시 놓는다 */
  private decorate(o: TileObj, s: TileSpot, t: Territory, color: string) {
    for (const e of o.extras) {
      o.group.remove(e)
      disposeObj(e)
    }
    o.extras = []
    const id = s.tile.card.id
    const city = t.player.cities.find((c) => c.id === s.cityId)
    const occupied = s.tile.occupiedBy !== undefined && s.tile.occupiedBy !== t.player.id
    const worker = t.placed ? t.placed.has(id) : !occupied && !!city?.placed.includes(id)
    const general = t.generalPlaced ? t.generalPlaced.has(id) : !!city?.generalPlaced?.includes(id)
    // 장군은 깃발로 그린다: 상대가 점령한 타일이면 그 문명 색 깃발, 내 장군이면 내 색 깃발
    const flag = occupied ? PLAYER_COLORS[(t.players[s.tile.occupiedBy!]?.id ?? 0) % PLAYER_COLORS.length] : general ? color : undefined
    if (worker || flag) o.extras.push(unitsModel(s.tile.card, worker ? WORKER_COLOR : undefined, flag))
    // 관련 기술을 연구해 개발한 자원: 석유는 시추 타워, 광물은 광산 등, 생물은 두 마리, 작물은 익은 모습 (원래 자원은 감춘다)
    const tech = developTech(s.tile.card.resource)
    // 도시 타일은 성이 덮으므로 개발 모형을 그리지 않는다
    const dev = tech && s.tile.role !== 'city' && t.player.techs.includes(tech) ? developedModel(s.tile.card) : null
    if (dev) o.extras.push(dev)
    showDeveloped(o.group, !!dev)
    const mark = t.mark?.(s.cityId, id) ?? null
    const targeted = t.declarations?.some((d) => (d.kind === 'retake' ? d.attackerId : d.defenderId) === t.player.id && d.cityId === s.cityId && d.tileId === id)
    if (mark === 'selected') o.extras.push(frameModel('#3ddc6a', 0.07))
    else if (mark === 'selectable') o.extras.push(frameModel('#ffd23f', 0.045))
    else if (targeted) o.extras.push(frameModel('#e53935', 0.06))
    if (mark === 'disabled') o.extras.push(dimModel())
    o.liftTo = mark === 'selected' ? 0.12 : 0
    for (const e of o.extras) o.group.add(e)
  }

  /** 카메라를 영토 가운데로 다시 맞춘다. 문명을 주면 그 문명의 섬으로 */
  focus(playerId?: number) {
    if (playerId !== undefined) this.aim(playerId, false)
    this.flyTo()
  }

  /** 카메라를 지금 볼 곳 위에 정면으로 바로 놓는다 (날아가며 빙 도는 효과 없이, 사용자 요청) */
  private flyTo() {
    this.follow = true
    const d = this.fitDist / Math.SQRT2
    this.camera.position.set(this.camTarget.x, this.camTarget.y + d * 1.05, this.camTarget.z + d)
    this.controls.target.copy(this.camTarget)
    this.flight = null
  }
  private flight: { from: THREE.Vector3; to: THREE.Vector3; t: number } | null = null
  /** 카메라가 영토 가운데(camTarget)를 따라가는 중인가 (지도를 끌면 멈춘다) */
  private follow = true

  private landed(o: TileObj) {
    o.squash = 0
    this.shake = Math.max(this.shake, 0.32)
    if (this.sound) thud()
    // 흙먼지
    for (let i = 0; i < 18; i++) {
      const m = new THREE.Mesh(this.dustGeo, this.dustMat.clone())
      const a = (i / 18) * Math.PI * 2
      m.position.set(o.group.position.x + Math.cos(a) * 0.5, 0.08, o.group.position.z + Math.sin(a) * 0.5)
      this.scene.add(m)
      this.dust.push({ mesh: m, vel: new THREE.Vector3(Math.cos(a) * (1 + Math.random()), 0.6 + Math.random() * 0.8, Math.sin(a) * (1 + Math.random())), life: 0.7 })
    }
  }

  /** 성이 땅에서 솟아오른다: 흙먼지를 뿜으며 자라다가 살짝 넘쳤다 제자리 */
  private raise(o: TileObj, dt: number) {
    const castle = o.group.getObjectByName('castle')
    const before = o.build!
    o.build = before + dt
    const k = Math.min(1, o.build / RAISE_TIME)
    const back = 1.6 // 끝에서 살짝 넘쳤다 돌아오는 정도
    const e = 1 + (back + 1) * (k - 1) ** 3 + back * (k - 1) ** 2
    castle?.scale.set(1, Math.max(0.001, e), 1)
    // 오르는 동안 성 둘레에서 흙먼지가 피어오른다
    if (Math.floor(before / 0.08) !== Math.floor(o.build / 0.08) && k < 0.85) {
      for (let i = 0; i < 4; i++) {
        const m = new THREE.Mesh(this.dustGeo, this.dustMat.clone())
        const a = Math.random() * Math.PI * 2
        m.position.set(o.group.position.x + Math.cos(a) * 0.38, 0.3, o.group.position.z + Math.sin(a) * 0.38)
        this.scene.add(m)
        this.dust.push({ mesh: m, vel: new THREE.Vector3(Math.cos(a) * 0.5, 0.5 + Math.random() * 0.5, Math.sin(a) * 0.5), life: 0.6 })
      }
    }
    if (k >= 1) {
      castle?.scale.set(1, 1, 1)
      o.build = undefined
    }
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop)
    const dt = Math.min(this.clock.getDelta(), 0.05)
    const time = this.clock.elapsedTime
    // 카메라가 영토 가운데를 따라간다. 지도를 직접 끌어 옮기면 그때부터는 따라가지 않는다 (끌어 놓은 자리에 머문다)
    if (this.follow) this.controls.target.lerp(this.camTarget, this.flight ? 0.12 : 0.04)
    if (this.flight) {
      const f = this.flight
      f.t = Math.min(1, f.t + dt / 0.6)
      const k = f.t * f.t * (3 - 2 * f.t)
      this.camera.position.lerpVectors(f.from, f.to, k)
      if (f.t >= 1) this.flight = null
    }
    for (const o of this.tiles.values()) this.step(o, dt, time)
    for (let i = this.dust.length - 1; i >= 0; i--) {
      const d = this.dust[i]
      d.life -= dt
      d.vel.y -= 2.5 * dt
      d.mesh.position.addScaledVector(d.vel, dt)
      ;(d.mesh.material as THREE.MeshStandardMaterial).opacity = Math.max(0, d.life / 0.7)
      d.mesh.scale.setScalar(1 + (0.7 - d.life) * 1.5)
      if (d.life <= 0) {
        this.scene.remove(d.mesh)
        ;(d.mesh.material as THREE.Material).dispose()
        this.dust.splice(i, 1)
      }
    }
    this.controls.update()
    this.watchView()
    // 화면 흔들림: 카메라를 잠깐 흔들었다가 되돌린다
    let off: THREE.Vector3 | null = null
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt)
      const a = this.shake * 0.12
      off = new THREE.Vector3((Math.random() - 0.5) * a, (Math.random() - 0.5) * a, (Math.random() - 0.5) * a)
      this.camera.position.add(off)
    }
    this.hover()
    this.renderer.render(this.scene, this.camera)
    this.placeLabels()
    if (off) this.camera.position.sub(off)
  }

  /** 타일 하나의 움직임: 낙하 → 튕김 → 눌렸다 펴짐, 고른 타일 들림, 사라짐, 보석·깃발 흔들림 */
  private step(o: TileObj, dt: number, time: number) {
    if (o.drop) {
      const d = o.drop
      if (d.delay > 0) {
        d.delay -= dt
        o.group.visible = false
      } else {
        o.group.visible = true
        d.vy -= GRAVITY * dt
        d.y += d.vy * dt
        if (d.y <= 0) {
          if (!d.bounced && d.vy < -6) {
            this.landed(o)
            d.bounced = true
            d.y = 0
            d.vy = -d.vy * 0.18
          } else {
            d.y = 0
            o.drop = undefined
          }
        }
      }
    }
    o.lift += (o.liftTo - o.lift) * Math.min(1, dt * 12)
    o.group.position.y = (o.drop ? o.drop.y : 0) + o.lift + (this.hoverId === o.id ? 0.04 : 0)
    if (o.squash !== undefined) {
      o.squash += dt
      const k = Math.min(1, o.squash / 0.35)
      const s = 1 - 0.28 * Math.sin(k * Math.PI) * (1 - k)
      o.group.scale.set(2 - s, s, 2 - s)
      if (k >= 1) {
        o.group.scale.set(1, 1, 1)
        o.squash = undefined
      }
    }
    if (o.vanish !== undefined) {
      o.vanish += dt
      const s = Math.max(0, 1 - o.vanish / 0.4)
      o.group.scale.setScalar(s)
      if (s <= 0) {
        this.disposeTile(o)
        this.tiles.delete(o.id)
      }
    }
    if (o.build !== undefined && !o.drop && o.squash === undefined) this.raise(o, dt)
    for (const c of o.group.children) {
      if (c.name === 'gem') {
        c.rotation.y = time * 1.5
        c.position.y = 0.7 + Math.sin(time * 2 + o.id) * 0.03
      } else if (c.name === 'geyser') {
        // 간헐천: 몇 초마다 솟았다 잦아든다
        const k = Math.max(0, Math.sin(time * 0.9 + o.id))
        c.scale.set(0.7 + k * 0.3, 0.25 + k * 0.75, 0.7 + k * 0.3)
      } else if (c.name === 'flag') c.rotation.y = Math.sin(time * 3 + o.id) * 0.25
      else if (c.name === 'units') {
        const cloth = c.getObjectByName('cloth')
        if (cloth) cloth.rotation.y = Math.sin(time * 3 + o.id) * 0.25
      }
      else if (c.name === 'frame') {
        const m = (c.children[0] as THREE.Mesh | undefined)?.material as THREE.MeshBasicMaterial | undefined
        if (m) m.opacity = 0.65 + Math.sin(time * 4) * 0.3
      }
    }
  }

  /** 카메라 가운데에 가장 가까운 문명의 섬을 알린다 */
  private watchView() {
    if (!this.onView || this.centers.size < 2) return
    const t = this.controls.target
    let best: number | undefined
    let bd = Infinity
    for (const [id, c] of this.centers) {
      const d = (c.x - t.x) ** 2 + (c.z - t.z) ** 2
      if (d < bd) {
        bd = d
        best = id
      }
    }
    if (best !== undefined && best !== this.viewing) {
      this.viewing = best
      this.onView(best)
    }
  }

  /** 도시 타일 옆의 빈 칸 (일꾼 무리를 세울 자리). 대각선 이웃부터, 없으면 더 멀리 */
  private besideCity(s: TileSpot): { x: number; z: number } {
    const taken = (x: number, z: number) => this.spots.some((o) => Math.abs(o.x - x) < 0.2 && Math.abs(o.z - z) < 0.2)
    for (const [dx, dz] of BESIDE) {
      const x = s.x + dx * CELL
      const z = s.z + dz * CELL
      if (!taken(x, z)) return { x, z }
    }
    return { x: s.x + 1.5 * CELL, z: s.z + 1.5 * CELL }
  }

  /** 일꾼 무리(토큰)를 그 도시 타일 옆 빈 칸 위로 옮긴다 */
  private placeWorkers() {
    const anchors = workerAnchors()
    if (!anchors.size) return
    const v = new THREE.Vector3()
    const r = this.renderer.domElement.getBoundingClientRect()
    for (const [key, el] of anchors) {
      const s = this.spots.find((x) => `${x.playerId}:${x.cityId}` === key && x.tile.role === 'city')
      if (!s) continue // 이 장면에 없는 도시 (다른 장면이 옮긴다)
      const at = this.besideCity(s)
      v.set(at.x, 0.3, at.z + CELL * 0.22)
      v.project(this.camera)
      const off = v.z > 1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2
      el.style.visibility = off ? 'hidden' : 'visible'
      // 화면 밖으로 삐져나가지 않게 가로 위치를 화면 안으로 당긴다
      const half = el.offsetWidth / 2 + 4
      const x = Math.min(Math.max(r.left + ((v.x + 1) / 2) * r.width, half), window.innerWidth - half)
      el.style.transform = `translate(${x}px, ${r.top + ((1 - v.y) / 2) * r.height}px) translate(-50%, -100%)`
    }
  }

  /** 타일별 산출 배지를 타일 위 화면 좌표로 옮긴다 (가까이 볼수록 크게) */
  private placeYields() {
    if (!this.tileLabels.size) return
    const v = new THREE.Vector3()
    const w = this.host.clientWidth
    const h = this.host.clientHeight
    const cam = this.camera.position
    for (const [key, el] of this.tileLabels) {
      const s = this.spots.find((x) => `${x.playerId}:${x.tile.card.id}` === key)
      // 아직 떨어지는 중인 타일은 배지도 내려앉은 뒤에 보인다
      if (!s || this.tiles.get(s.tile.card.id)?.drop) {
        el.style.display = 'none'
        continue
      }
      // 배지가 타일 화면 폭을 넘지 않게 (옆 타일 배지와 겹치지 않게) 줄인다
      const a = v.set(s.x - CELL * 0.45, 0.62, s.z).project(this.camera).x
      const c = v.set(s.x + CELL * 0.45, 0.62, s.z).project(this.camera).x
      const tileW = (Math.abs(c - a) / 2) * w
      v.set(s.x, 0.62, s.z - CELL * 0.18)
      const dist = v.distanceTo(cam)
      v.project(this.camera)
      el.style.display = v.z > 1 ? 'none' : ''
      const k = Math.min(Math.max(0.55, Math.min(1.6, 7 / dist)), (tileW * 0.92) / Math.max(1, el.offsetWidth))
      el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -100%) scale(${k.toFixed(3)})`
    }
  }

  /** 도시 이름표를 도시 위 화면 좌표로 옮긴다 */
  private placeLabels() {
    this.placeWorkers()
    this.placeYields()
    if (!this.cityLabels.size) return
    const v = new THREE.Vector3()
    const w = this.host.clientWidth
    const h = this.host.clientHeight
    for (const [key, el] of this.cityLabels) {
      const s = this.spots.find((x) => `${x.playerId}:${x.cityId}` === key && x.tile.role === 'city')
      if (!s) {
        el.style.display = 'none'
        continue
      }
      v.set(s.x, 1.25, s.z)
      v.project(this.camera)
      const behind = v.z > 1
      el.style.display = behind ? 'none' : ''
      el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -100%)`
    }
  }

  private pick(): TileSpot | null {
    if (Math.abs(this.pointer.x) > 1) return null
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hit = this.raycaster.intersectObjects([...this.tiles.values()].map((t) => t.group), true)[0]
    let o: THREE.Object3D | null = hit?.object ?? null
    while (o && o.userData.cardId === undefined) o = o.parent
    const id = o?.userData.cardId as number | undefined
    return id === undefined ? null : (this.spots.find((s) => s.tile.card.id === id) ?? null)
  }

  /** 화면 좌표(clientX/Y)에 있는 타일. 그 자리를 패널 등 다른 요소가 덮고 있으면 null (일꾼 토큰을 끌어 놓을 때) */
  tileAt(clientX: number, clientY: number): TileSpot | null {
    const el = this.renderer.domElement
    if (document.elementFromPoint(clientX, clientY) !== el) return null
    const r = el.getBoundingClientRect()
    this.pointer.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1)
    return this.pick()
  }

  /** 끌고 있는 일꾼 토큰이 놓일 타일을 들어 올려 보인다 */
  dropHover(playerId: number | null, tileId: number | null) {
    const s = tileId === null ? null : (this.spots.find((x) => x.playerId === playerId && x.tile.card.id === tileId) ?? null)
    this.setHover(s)
  }

  private setHover(s: TileSpot | null) {
    const id = s && this.canClick(s) ? s.tile.card.id : null
    this.hoverId = id
    this.renderer.domElement.style.cursor = id !== null ? 'pointer' : ''
    // 마우스를 올린 타일의 산출 배지만 또렷하게 (평소에는 반투명)
    const key = s ? `${s.playerId}:${s.tile.card.id}` : null
    for (const [k, el] of this.tileLabels) el.classList.toggle('hot', k === key)
    this.onHover?.(s)
  }

  private hover() {
    if (Math.abs(this.pointer.x) > 1) return
    this.setHover(this.pick())
  }

  private disposeTile(o: TileObj) {
    this.scene.remove(o.group)
    disposeObj(o.group)
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    this.ro.disconnect()
    const el = this.renderer.domElement
    el.removeEventListener('pointermove', this.onPointer)
    el.removeEventListener('pointerleave', this.onLeave)
    el.removeEventListener('pointerdown', this.onDown)
    el.removeEventListener('pointerup', this.onUp)
    el.removeEventListener('pointercancel', this.onCancel)
    this.endWorkerDrag()
    for (const o of this.tiles.values()) this.disposeTile(o)
    this.controls.dispose()
    this.renderer.dispose()
    // 브라우저마다 WebGL 문맥 수가 정해져 있어 바로 돌려준다 (판이 자주 다시 그려진다)
    this.renderer.forceContextLoss()
    el.remove()
  }
}

/** 모형을 치울 때 GPU 자원을 돌려준다 (지형 재질은 나눠 쓰므로 두고, 테두리·어둡게 재질만 버린다) */
function disposeObj(root: THREE.Object3D) {
  root.traverse((x) => {
    if (!(x instanceof THREE.Mesh) || x.userData.shared) return // 부품 모형의 도형은 여러 타일이 나눠 쓴다
    x.geometry.dispose()
    if (x.material instanceof THREE.MeshBasicMaterial) x.material.dispose()
  })
}
