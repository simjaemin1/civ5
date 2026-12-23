import * as THREE from 'three'
import type { TileCard, Yield } from '../../engine'
import { RES_NAME, RES_URL } from '../resUrls'
import { fillResourceTip, putResourceIcon } from '../resourceIcons'
import { WONDERS } from '../../engine'
import { cityModel, terrainModel, TILE } from './models'
import { preloadParts } from './parts'
import { thud } from './thud'

/** 도시 건설 무대의 칸: 도시(가운데)·사방·추가 타일·불모지 탈출 */
export interface BuildSlot {
  key: string
  x: number
  z: number
  kind: 'city' | 'side' | 'extra' | 'waste'
  /** 이름표 (없으면 이름표를 달지 않는다) */
  label?: string
  /** 이름표 앞 아이콘 그림 (주소) */
  icon?: string
  /** 이름표를 붙일 자리: 칸 가운데에서 얼마나 떨어졌나 (x, 높이, z) */
  labelAt?: [number, number, number]
}

interface TileObj {
  card: TileCard
  group: THREE.Group
  /** 놓일 자리 (끌고 있지 않을 때 여기로 미끄러져 간다) */
  home: THREE.Vector3
  /** 처음 들어올 때 위에서 떨어진다 */
  drop?: { delay: number; y: number; vy: number }
}

/** 타일이 떨어지기 시작하는 높이와 차례 간격 */
const DROP_FROM = 5
const STAGGER = 0.12
/** 끌 때 들어 올리는 높이 */
const LIFT = 0.55
/** 놓을 칸을 찾는 거리 (이보다 멀면 제자리로 돌아간다) */
const SNAP = 0.75
/** 성이 솟는 시간(초) */
const RAISE_TIME = 0.9

/**
 * 도시 건설 무대 (3D): 손에 든 타일을 칸(십자 + 추가 + 불모지 탈출)에 놓는다.
 * 타일은 마우스나 손가락으로 끌어 다른 칸에 놓는다(칸에 있던 타일과 자리를 바꾼다). 무엇을 어디에 둘지는 바깥(React)이 정하고,
 * 이 무대는 그 배치대로 타일을 옮겨 그리며, 끌어 놓은 결과만 onMove로 알린다. build()는 가운데 타일에서 성이 솟는 연출.
 */
export class BuildScene {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100)
  private host: HTMLElement
  private ro: ResizeObserver
  private raf = 0
  private clock = new THREE.Clock()
  private slots: BuildSlot[] = []
  private slotObjs = new Map<string, { plate: THREE.Mesh; edge: THREE.LineSegments; label: HTMLElement }>()
  private tiles = new Map<number, TileObj>()
  /** 타일 산출 (배지에 띄운다). 도시를 어디에 펼지 고를 수 있게 */
  yieldOf: ((card: TileCard) => Yield) | null = null
  /** 연구한 기술 (자원 설명의 ✓) */
  techs: readonly string[] = []
  private badges = new Map<number, HTMLElement>()
  private raycaster = new THREE.Raycaster()
  private pointer = new THREE.Vector2()
  private drag: { id: number; pointerId: number; start: { x: number; y: number }; moved: boolean } | null = null
  private overSlot: string | null = null
  private dust: { mesh: THREE.Mesh; vel: THREE.Vector3; life: number }[] = []
  private dustGeo = new THREE.SphereGeometry(0.05, 10, 8)
  private dustMat = new THREE.MeshStandardMaterial({ color: '#b59a74', roughness: 1, transparent: true })
  private raising: { group: THREE.Group; t: number; done: () => void } | null = null
  private locked = false
  private color: string
  /** 끌어 놓았을 때: 그 타일을 이 칸으로 */
  onMove: ((tileId: number, slotKey: string) => void) | null = null
  /** 눌렀을 때(끌지 않고): 그 타일 */
  onTap: ((tileId: number) => void) | null = null
  /** 손가락·마우스가 올라간 타일 (설명을 띄울 때) */
  onHover: ((card: TileCard | null) => void) | null = null
  sound = true

  constructor(host: HTMLElement, color: string) {
    this.host = host
    this.color = color
    preloadParts()
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    const el = this.renderer.domElement
    el.style.touchAction = 'none' // 손가락으로 끌 때 화면이 같이 밀리지 않게
    host.appendChild(el)

    this.scene.add(new THREE.HemisphereLight('#e6f3ff', '#6b5a3a', 1.15))
    const sun = new THREE.DirectionalLight('#fff3dc', 2.1)
    sun.position.set(4, 9, 5)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    const sc = sun.shadow.camera
    sc.left = -6
    sc.right = 6
    sc.top = 6
    sc.bottom = -6
    sun.shadow.bias = -0.0005
    this.scene.add(sun)

    // 탁자처럼 받쳐 주는 바닥 (그림자를 받는다)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.28 }))
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.001
    floor.receiveShadow = true
    this.scene.add(floor)

    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(host)
    el.addEventListener('pointerdown', this.onDown)
    el.addEventListener('pointermove', this.onMovePtr)
    el.addEventListener('pointerup', this.onUp)
    el.addEventListener('pointercancel', this.onCancel)
    el.addEventListener('pointerleave', this.onLeave)
    this.resize()
    this.loop()
  }

  /** 칸을 정한다 (손에 든 타일 수나 불모지 탈출 칸 수가 바뀌면 다시 부른다) */
  setSlots(slots: BuildSlot[]) {
    const keep = new Set(slots.map((s) => s.key))
    for (const [k, o] of this.slotObjs) {
      if (keep.has(k)) continue
      this.scene.remove(o.plate, o.edge)
      o.plate.geometry.dispose()
      o.edge.geometry.dispose()
      o.label.remove()
      this.slotObjs.delete(k)
    }
    for (const s of slots) {
      let o = this.slotObjs.get(s.key)
      if (!o) {
        const geo = new THREE.BoxGeometry(TILE * 0.96, 0.02, TILE * 0.96)
        const plate = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#1d2a36', transparent: true, opacity: 0.45, roughness: 0.9 }))
        plate.receiveShadow = true
        const edge = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: '#e2bf6b', transparent: true, opacity: 0.6 }))
        const label = document.createElement('div')
        label.className = 'build3d-label'
        this.host.appendChild(label)
        this.scene.add(plate, edge)
        o = { plate, edge, label }
        this.slotObjs.set(s.key, o)
      }
      o.plate.position.set(s.x, 0.01, s.z)
      o.edge.position.set(s.x, 0.01, s.z)
      o.label.replaceChildren()
      if (s.icon) {
        const img = document.createElement('img')
        img.src = s.icon
        img.alt = ''
        o.label.appendChild(img)
      }
      if (s.label) o.label.appendChild(document.createTextNode(s.label))
      o.label.style.display = s.label ? '' : 'none'
      o.label.dataset.kind = s.kind
      const tint = s.kind === 'city' ? '#ffd96b' : s.kind === 'waste' ? '#ff8a6a' : '#e2bf6b'
      ;(o.edge.material as THREE.LineBasicMaterial).color.set(tint)
    }
    this.slots = slots
    this.fit()
  }

  /** 타일을 배치대로 놓는다 (at: 칸 → 타일 id). 처음 보는 타일은 위에서 떨어진다 */
  setTiles(hand: TileCard[], at: Partial<Record<string, number>>) {
    const ids = new Set(hand.map((c) => c.id))
    for (const [id, o] of this.tiles) {
      if (ids.has(id)) continue
      this.scene.remove(o.group)
      this.tiles.delete(id)
      this.badges.get(id)?.remove()
      this.badges.delete(id)
    }
    let order = 0
    for (const card of hand) {
      const key = Object.keys(at).find((k) => at[k] === card.id)
      const slot = this.slots.find((s) => s.key === key)
      let o = this.tiles.get(card.id)
      if (!o) {
        const group = terrainModel(card)
        group.userData.tileId = card.id
        group.traverse((x) => {
          if (x instanceof THREE.Mesh) x.castShadow = true
        })
        this.scene.add(group)
        o = { card, group, home: new THREE.Vector3(), drop: { delay: 0.15 + order++ * STAGGER, y: DROP_FROM, vy: 0 } }
        this.tiles.set(card.id, o)
      }
      if (!this.badges.has(card.id)) {
        const b = yieldBadge(this.yieldOf?.(card), card, this.techs)
        if (b) {
          this.host.appendChild(b)
          this.badges.set(card.id, b)
        }
      }
      this.badges.get(card.id)?.classList.toggle('worked', slot?.kind !== 'waste')
      o.home.set(slot?.x ?? 0, 0, slot?.z ?? 0)
      if (o.drop) o.group.position.set(o.home.x, DROP_FROM, o.home.z)
    }
  }

  /** 눌러서 집은 타일 (살짝 떠 있다). 다른 타일을 누르면 자리를 바꾼다 */
  setHeld(id: number | null) {
    this.held = id
  }
  private held: number | null = null

  /** 칸 가운데의 화면 위치(무대 왼쪽 위 기준 px). 시험에서 끌기를 흉내 낼 때 쓴다 */
  slotScreen(key: string): { x: number; y: number } | null {
    const s = this.slots.find((x) => x.key === key)
    if (!s) return null
    const v = new THREE.Vector3(s.x, 0.3, s.z).project(this.camera)
    return { x: ((v.x + 1) / 2) * this.host.clientWidth, y: ((1 - v.y) / 2) * this.host.clientHeight }
  }

  /** 손으로 옮길 수 없게 한다 (성이 솟는 동안 등) */
  lock(on: boolean) {
    this.locked = on
  }

  /** 가운데 칸 타일에서 성이 솟아오른다. 다 솟으면 끝난다 */
  build(cityTileId: number): Promise<void> {
    const o = this.tiles.get(cityTileId)
    if (!o) return Promise.resolve()
    this.lock(true)
    return new Promise((done) => {
      const city = cityModel(o.card, this.color, true)
      city.position.copy(o.home)
      city.traverse((x) => {
        if (x instanceof THREE.Mesh) x.castShadow = true
      })
      city.getObjectByName('castle')?.scale.set(1, 0.001, 1)
      this.scene.remove(o.group)
      o.group = city
      this.scene.add(city)
      if (this.sound) thud(0.5)
      this.raising = { group: city, t: 0, done: () => setTimeout(done, 350) }
    })
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    this.ro.disconnect()
    const el = this.renderer.domElement
    el.removeEventListener('pointerdown', this.onDown)
    el.removeEventListener('pointermove', this.onMovePtr)
    el.removeEventListener('pointerup', this.onUp)
    el.removeEventListener('pointercancel', this.onCancel)
    el.removeEventListener('pointerleave', this.onLeave)
    for (const o of this.slotObjs.values()) o.label.remove()
    this.renderer.dispose()
    el.remove()
    for (const b of this.badges.values()) b.remove()
  }

  // ───────── 화면 맞추기 ─────────

  private resize() {
    const w = this.host.clientWidth || 1
    const h = this.host.clientHeight || 1
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.fit()
  }

  /** 모든 칸이 화면에 들어오게 카메라를 놓는다 (앞쪽 위에서 비스듬히) */
  private fit() {
    if (!this.slots.length) return
    const xs = this.slots.map((s) => s.x)
    const zs = this.slots.map((s) => s.z)
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2
    const cz = (Math.min(...zs) + Math.max(...zs)) / 2
    const w = Math.max(...xs) - Math.min(...xs) + TILE * 1.25
    const d = Math.max(...zs) - Math.min(...zs) + TILE * 1.5
    const vfov = (this.camera.fov * Math.PI) / 180
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect)
    // 비스듬히 보므로 깊이는 조금 줄여 잡는다
    // 화면 전체 무대(3D 화면)에서는 위 제목줄·아래 버튼·옆 패널을 빼고 남는 가운데에 들어가도록 조금 물러나 잡는다
    const full = !!this.host.closest('.city-builder.full')
    const fill = full ? 0.8 : 1
    const dist = Math.max(w / 2 / Math.tan(hfov / 2), (d * 1.0) / 2 / Math.tan(vfov / 2)) / fill + 0.5
    const tilt = 0.95 // 내려다보는 각도 (라디안, 0 = 수평)
    this.camera.position.set(cx, Math.sin(tilt) * dist, cz + Math.cos(tilt) * dist)
    this.camera.lookAt(cx, 0, cz + (full ? TILE * 0.35 : -0.12)) // 위쪽 설명 띠·아래 버튼에 가리지 않게
  }

  // ───────── 끌기 ─────────

  private setPointer(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect()
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
  }

  private pickTile(): TileObj | null {
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hits = this.raycaster.intersectObjects([...this.tiles.values()].map((o) => o.group), true)
    for (const h of hits) {
      let x: THREE.Object3D | null = h.object
      while (x && x.userData.tileId === undefined) x = x.parent
      if (x) return this.tiles.get(x.userData.tileId as number) ?? null
    }
    return null
  }

  /** 포인터가 가리키는 바닥 위 점 (끌리는 타일이 따라간다) */
  private groundPoint(): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const p = new THREE.Vector3()
    return this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -LIFT * 0.5), p) ? p : null
  }

  private nearestSlot(x: number, z: number): string | null {
    let best: string | null = null
    let bd = SNAP
    for (const s of this.slots) {
      const d = Math.hypot(s.x - x, s.z - z)
      if (d < bd) {
        bd = d
        best = s.key
      }
    }
    return best
  }

  private onDown = (e: PointerEvent) => {
    if (this.locked || e.button !== 0) return // 우클릭은 직전 동작 취소에 쓴다
    this.setPointer(e)
    const o = this.pickTile()
    if (!o || o.drop) return
    this.drag = { id: o.card.id, pointerId: e.pointerId, start: { x: e.clientX, y: e.clientY }, moved: false }
    this.renderer.domElement.setPointerCapture(e.pointerId)
    this.hot(o.card)
  }

  private onMovePtr = (e: PointerEvent) => {
    this.setPointer(e)
    const d = this.drag
    if (!d) {
      if (e.pointerType === 'mouse') this.hot(this.pickTile()?.card ?? null)
      return
    }
    if (d.pointerId !== e.pointerId) return
    if (!d.moved && Math.hypot(e.clientX - d.start.x, e.clientY - d.start.y) > 6) d.moved = true
    if (!d.moved) return
    const p = this.groundPoint()
    if (!p) return
    const o = this.tiles.get(d.id)!
    o.group.position.x = p.x
    o.group.position.z = p.z
    this.overSlot = this.nearestSlot(p.x, p.z)
  }

  private onUp = (e: PointerEvent) => {
    const d = this.drag
    if (!d || d.pointerId !== e.pointerId) return
    this.drag = null
    const slot = this.overSlot
    this.overSlot = null
    if (!d.moved) this.onTap?.(d.id)
    else if (slot) this.onMove?.(d.id, slot)
    if (e.pointerType !== 'mouse') this.hot(null)
  }

  private onCancel = () => {
    this.drag = null
    this.overSlot = null
  }

  private onLeave = (e: PointerEvent) => {
    if (!this.drag && e.pointerType === 'mouse') this.hot(null)
  }

  // ───────── 매 프레임 ─────────

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop)
    const dt = Math.min(this.clock.getDelta(), 0.05)
    const time = this.clock.elapsedTime
    let landed = false
    for (const o of this.tiles.values()) {
      const g = o.group
      if (o.drop) {
        const f = o.drop
        if (f.delay > 0) {
          f.delay -= dt
          continue
        }
        f.vy -= 30 * dt
        f.y += f.vy * dt
        if (f.y <= 0) {
          f.y = 0
          o.drop = undefined
          landed = true
        }
        g.position.set(o.home.x, f.y, o.home.z)
        continue
      }
      const dragging = this.drag?.moved && this.drag.id === o.card.id
      const k = 1 - Math.exp(-dt * 14)
      if (dragging) g.position.y += (LIFT - g.position.y) * k
      else {
        g.position.x += (o.home.x - g.position.x) * k
        g.position.z += (o.home.z - g.position.z) * k
        g.position.y += ((this.held === o.card.id ? 0.2 : 0) - g.position.y) * k
      }
      const flag = g.getObjectByName('flag')
      if (flag) flag.rotation.y = Math.sin(time * 3) * 0.25
    }
    if (landed && this.sound) thud(0.25)
    // 칸 빛: 끌고 있는 타일이 놓일 칸은 밝게
    for (const [k, o] of this.slotObjs) {
      const m = o.edge.material as THREE.LineBasicMaterial
      const pm = o.plate.material as THREE.MeshStandardMaterial
      const on = k === this.overSlot
      m.opacity = on ? 1 : 0.6
      pm.opacity = on ? 0.7 : 0.45
      pm.emissive.set(on ? '#5a4a1c' : '#000000')
    }
    this.stepRaise(dt)
    for (let i = this.dust.length - 1; i >= 0; i--) {
      const d = this.dust[i]
      d.life -= dt
      d.vel.y -= 2.5 * dt
      d.mesh.position.addScaledVector(d.vel, dt)
      ;(d.mesh.material as THREE.MeshStandardMaterial).opacity = Math.max(0, d.life / 0.6)
      d.mesh.scale.setScalar(1 + (0.6 - d.life) * 1.5)
      if (d.life <= 0) {
        this.scene.remove(d.mesh)
        ;(d.mesh.material as THREE.Material).dispose()
        this.dust.splice(i, 1)
      }
    }
    this.renderer.render(this.scene, this.camera)
    this.placeLabels()
  }

  /** 성이 땅에서 솟아오른다 (끝에서 살짝 넘쳤다 돌아온다) + 흙먼지 */
  private stepRaise(dt: number) {
    const r = this.raising
    if (!r) return
    const before = r.t
    r.t += dt
    const k = Math.min(1, r.t / RAISE_TIME)
    const back = 1.6
    const e = 1 + (back + 1) * (k - 1) ** 3 + back * (k - 1) ** 2
    r.group.getObjectByName('castle')?.scale.set(1, Math.max(0.001, e), 1)
    if (Math.floor(before / 0.07) !== Math.floor(r.t / 0.07) && k < 0.85) {
      for (let i = 0; i < 5; i++) {
        const m = new THREE.Mesh(this.dustGeo, this.dustMat.clone())
        const a = Math.random() * Math.PI * 2
        m.position.set(r.group.position.x + Math.cos(a) * 0.4, 0.3, r.group.position.z + Math.sin(a) * 0.4)
        this.scene.add(m)
        this.dust.push({ mesh: m, vel: new THREE.Vector3(Math.cos(a) * 0.55, 0.5 + Math.random() * 0.5, Math.sin(a) * 0.55), life: 0.6 })
      }
    }
    if (k >= 1) {
      r.group.getObjectByName('castle')?.scale.set(1, 1, 1)
      this.raising = null
      r.done()
    }
  }

  /** 마우스를 올린(집은) 타일: 설명을 띄우고 그 타일 산출 배지만 또렷하게 한다 (평소에는 반투명) */
  private hot(card: TileCard | null) {
    for (const [id, b] of this.badges) b.classList.toggle('hot', id === card?.id)
    this.onHover?.(card)
  }

  /** 칸 이름표를 정한 자리(기본: 칸 앞쪽 가장자리)에 붙인다. 타일 산출 배지는 타일을 따라다닌다 */
  private placeLabels() {
    const w = this.host.clientWidth
    const h = this.host.clientHeight
    const v = new THREE.Vector3()
    for (const [id, b] of this.badges) {
      const o = this.tiles.get(id)
      if (!o) continue
      const p = o.group.position
      // 배지가 타일 화면 폭을 넘지 않게 줄인다 (옆 타일 배지·도시 이름표와 겹치지 않게)
      const a = v.set(p.x - TILE * 0.5, p.y + 0.3, p.z).project(this.camera).x
      const c = v.set(p.x + TILE * 0.5, p.y + 0.3, p.z).project(this.camera).x
      const tileW = (Math.abs(c - a) / 2) * w
      const k = Math.min(1, (tileW * 0.86) / Math.max(1, b.offsetWidth))
      v.set(p.x, p.y + 0.3, p.z - TILE * 0.22).project(this.camera)
      b.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -50%) scale(${k.toFixed(3)})`
    }
    for (const s of this.slots) {
      const o = this.slotObjs.get(s.key)
      if (!o) continue
      if (!s.label) continue
      const [dx, dy, dz] = s.labelAt ?? [0, 0, TILE * 0.5]
      v.set(s.x + dx, dy, s.z + dz).project(this.camera)
      o.label.style.transform = `translate(-50%, -50%) translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`
    }
  }
}

/** 타일 산출 배지 (식량·망치·금·과학, 0은 뺀다) */
function yieldBadge(y: Yield | undefined, card: TileCard, techs: readonly string[]): HTMLElement | null {
  if (!y) return null
  const parts = (['food', 'hammer', 'gold', 'science'] as const).filter((k) => y[k] > 0)
  const wonder = card.wonder ? WONDERS[card.wonder] : undefined
  if (!parts.length && !card.resource && !wonder) return null
  const el = document.createElement('div')
  el.className = 'tile-yield build-yield'
  // 자원 기호: 마우스를 올리거나 (폰) 누르면 기술 연구로 늘어나는 산출을 보여 준다
  if (card.resource) {
    const r = document.createElement('span')
    r.className = 'ty ty-res'
    putResourceIcon(r, card.resource)
    const tip = document.createElement('span')
    tip.className = 'res-tip'
    fillResourceTip(tip, card.resource, techs)
    r.appendChild(tip)
    r.addEventListener('pointerdown', (e) => e.stopPropagation())
    r.addEventListener('click', () => r.classList.toggle('open'))
    el.appendChild(r)
  }
  if (wonder) {
    const w = document.createElement('span')
    w.className = 'ty ty-res'
    w.title = wonder.name
    w.textContent = '✨'
    el.appendChild(w)
  }
  for (const k of parts) {
    const span = document.createElement('span')
    span.className = `ty ty-${k}`
    const img = document.createElement('img')
    img.className = 'res-icon'
    img.src = RES_URL[k]
    img.alt = RES_NAME[k]
    const b = document.createElement('b')
    b.textContent = String(y[k])
    span.append(img, b)
    el.appendChild(span)
  }
  return el
}
