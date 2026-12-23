import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { Player } from '../../engine'
import { playerSpots, spotsCenter } from './layout'
import type { TileSpot } from './layout'
import { PLAYER_COLORS, cityModel, occupyFlag, terrainModel, workerModel } from './models'
import { thud } from './thud'

const DROP_FROM = 7
const GRAVITY = 32
/** 새 타일 여러 장이 한꺼번에 생기면 이 간격으로 차례차례 떨어진다 (초) */
const STAGGER = 0.28

interface TileObj {
  id: number
  group: THREE.Group
  /** 떨어지는 중: 남은 지연, 높이, 속도 */
  drop?: { delay: number; y: number; vy: number; bounced: boolean }
  /** 착지 뒤 눌렸다 펴지는 시간 */
  squash?: number
  /** 사라지는 중 (원자폭탄 등) */
  vanish?: number
  extras: THREE.Object3D[]
}

interface Dust {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  life: number
}

/**
 * 한 문명의 영토를 3D로 그린다. sync()로 게임 상태를 넘기면 새로 생긴 타일은 위에서 떨어져 "쿵" 하고 붙는다.
 * React와 분리된 순수 three.js 코드라 나중에 다른 화면(전투·온라인)에서도 그대로 쓴다.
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
  private spots: TileSpot[] = []
  private dustGeo = new THREE.IcosahedronGeometry(0.05, 0)
  private dustMat = new THREE.MeshStandardMaterial({ color: '#b59a74', roughness: 1, transparent: true })
  private camTarget = new THREE.Vector3()
  /** 영토가 화면에 꽉 차는 카메라 거리 */
  private fitDist = 6
  private playerKey = ''
  sound = true
  /** 마우스가 올라간 타일 (화면에 이름을 띄울 때 쓴다) */
  onHover: ((spot: TileSpot | null) => void) | null = null

  private host: HTMLElement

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

    // 빛: 하늘빛 + 해(그림자)
    this.scene.add(new THREE.HemisphereLight('#dff1ff', '#6b5a3a', 1.1))
    const sun = new THREE.DirectionalLight('#fff3dc', 2.2)
    sun.position.set(6, 10, 4)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    const sc = sun.shadow.camera
    sc.left = -12
    sc.right = 12
    sc.top = 12
    sc.bottom = -12
    sun.shadow.bias = -0.0005
    this.scene.add(sun)
    this.scene.add(sun.target)

    // 바다
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: '#2f7fb8', roughness: 0.35, metalness: 0.05 }))
    sea.rotation.x = -Math.PI / 2
    sea.position.y = -0.05
    sea.receiveShadow = true
    this.scene.add(sea)

    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(host)
    this.resize()
    this.renderer.domElement.addEventListener('pointermove', this.onPointer)
    this.renderer.domElement.addEventListener('pointerleave', this.onLeave)
    this.loop()
  }

  private onPointer = (e: PointerEvent) => {
    const r = this.renderer.domElement.getBoundingClientRect()
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
  }
  private onLeave = () => {
    this.pointer.set(9, 9)
    this.onHover?.(null)
  }

  private resize() {
    const w = this.host.clientWidth || 1
    const h = this.host.clientHeight || 1
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  /** 게임 상태를 화면에 맞춘다. 처음 보는 타일은 떨어뜨리고, 없어진 타일은 줄여서 치운다 */
  sync(p: Player, players: Player[], opts: { animate?: boolean } = {}) {
    const animate = opts.animate ?? true
    const key = `${p.id}`
    const fresh = key !== this.playerKey
    if (fresh) {
      // 다른 문명을 보면 처음부터 다시 그린다
      for (const t of this.tiles.values()) this.disposeTile(t)
      this.tiles.clear()
      this.playerKey = key
    }
    const color = PLAYER_COLORS[p.id % PLAYER_COLORS.length]
    this.spots = playerSpots(p)
    const seen = new Set<number>()
    let order = 0
    for (const s of this.spots) {
      const id = s.tile.card.id
      seen.add(id)
      let t = this.tiles.get(id)
      if (!t) {
        const group = s.tile.role === 'city' ? cityModel(s.tile.card, color) : terrainModel(s.tile.card)
        group.userData.cardId = id
        this.scene.add(group)
        t = { id, group, extras: [] }
        if (animate) t.drop = { delay: order++ * STAGGER, y: DROP_FROM, vy: 0, bounced: false }
        this.tiles.set(id, t)
      }
      t.group.position.x = s.x
      t.group.position.z = s.z
      if (!t.drop) t.group.position.y = 0
      // 일꾼·점령 깃발은 매번 새로 놓는다
      for (const e of t.extras) t.group.remove(e)
      t.extras = []
      const city = p.cities.find((c) => c.id === s.cityId)
      if (city?.placed.includes(id)) t.extras.push(workerModel(color))
      if (s.tile.occupiedBy !== undefined && s.tile.occupiedBy !== p.id) {
        t.extras.push(occupyFlag(PLAYER_COLORS[players[s.tile.occupiedBy]?.id % PLAYER_COLORS.length] ?? '#333'))
      }
      for (const e of t.extras) t.group.add(e)
    }
    for (const t of this.tiles.values()) if (!seen.has(t.id) && t.vanish === undefined) t.vanish = 0
    const c = spotsCenter(this.spots)
    this.camTarget.set(c.x, 0, c.z + 0.3)
    const xs = this.spots.map((s) => s.x)
    const zs = this.spots.map((s) => s.z)
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs), 2) + 1
    this.fitDist = Math.min(18, Math.max(4.2, span * 1.45))
    if (fresh) this.focus()
  }

  /** 카메라를 영토 가운데로 다시 맞춘다 */
  focus() {
    this.controls.target.copy(this.camTarget)
    const d = this.fitDist / Math.SQRT2
    this.camera.position.set(this.camTarget.x, this.camTarget.y + d * 1.05, this.camTarget.z + d)
  }

  private landed(t: TileObj) {
    t.squash = 0
    this.shake = Math.max(this.shake, 0.32)
    if (this.sound) thud()
    // 흙먼지
    for (let i = 0; i < 18; i++) {
      const m = new THREE.Mesh(this.dustGeo, this.dustMat.clone())
      const a = (i / 18) * Math.PI * 2
      m.position.set(t.group.position.x + Math.cos(a) * 0.5, 0.08, t.group.position.z + Math.sin(a) * 0.5)
      this.scene.add(m)
      this.dust.push({ mesh: m, vel: new THREE.Vector3(Math.cos(a) * (1 + Math.random()), 0.6 + Math.random() * 0.8, Math.sin(a) * (1 + Math.random())), life: 0.7 })
    }
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop)
    const dt = Math.min(this.clock.getDelta(), 0.05)
    const time = this.clock.elapsedTime
    // 카메라가 처음에는 영토를 따라간다
    this.controls.target.lerp(this.camTarget, 0.04)
    for (const t of this.tiles.values()) {
      if (t.drop) {
        const d = t.drop
        if (d.delay > 0) {
          d.delay -= dt
          t.group.visible = false
        } else {
          t.group.visible = true
          d.vy -= GRAVITY * dt
          d.y += d.vy * dt
          if (d.y <= 0) {
            if (!d.bounced && d.vy < -6) {
              this.landed(t)
              d.bounced = true
              d.y = 0
              d.vy = -d.vy * 0.18
            } else {
              d.y = 0
              t.drop = undefined
            }
          }
          t.group.position.y = d.y
        }
      }
      if (t.squash !== undefined) {
        t.squash += dt
        const k = Math.min(1, t.squash / 0.35)
        const s = 1 - 0.28 * Math.sin(k * Math.PI) * (1 - k)
        t.group.scale.set(2 - s, s, 2 - s)
        if (k >= 1) {
          t.group.scale.set(1, 1, 1)
          t.squash = undefined
        }
      }
      if (t.vanish !== undefined) {
        t.vanish += dt
        const s = Math.max(0, 1 - t.vanish / 0.4)
        t.group.scale.setScalar(s)
        if (s <= 0) {
          this.disposeTile(t)
          this.tiles.delete(t.id)
        }
      }
      // 보석·깃발이 살짝 움직인다
      for (const o of t.group.children) {
        if (o.name === 'gem') {
          o.rotation.y = time * 1.5
          o.position.y = 0.7 + Math.sin(time * 2 + t.id) * 0.03
        } else if (o.name === 'flag') o.rotation.y = Math.sin(time * 3 + t.id) * 0.25
      }
    }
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
    if (off) this.camera.position.sub(off)
  }

  private hover() {
    if (!this.onHover) return
    if (Math.abs(this.pointer.x) > 1) return
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hit = this.raycaster.intersectObjects([...this.tiles.values()].map((t) => t.group), true)[0]
    let o: THREE.Object3D | null = hit?.object ?? null
    while (o && o.userData.cardId === undefined) o = o.parent
    const id = o?.userData.cardId as number | undefined
    this.onHover(id === undefined ? null : (this.spots.find((s) => s.tile.card.id === id) ?? null))
  }

  private disposeTile(t: TileObj) {
    this.scene.remove(t.group)
    t.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose()
    })
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    this.ro.disconnect()
    this.renderer.domElement.removeEventListener('pointermove', this.onPointer)
    this.renderer.domElement.removeEventListener('pointerleave', this.onLeave)
    for (const t of this.tiles.values()) this.disposeTile(t)
    this.controls.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
