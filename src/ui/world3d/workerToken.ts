import * as THREE from 'three'
import { part, partLoaded } from './parts'
import type { TileCard } from '../../engine'
import { unitsModel, WORKER_COLOR } from './models'

let shot: Promise<string> | null = null
const generals = new Map<string, Promise<string>>()

function snap(build: (scene: THREE.Scene) => void, camY: number, camZ: number, lookY: number): string {
  const size = 256
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setSize(size, size, false)
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  const scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight(0xffffff, 0x50604a, 2.2))
  const sun = new THREE.DirectionalLight(0xffffff, 2.2)
  sun.position.set(2, 4, 3)
  scene.add(sun)
  build(scene)
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20)
  cam.position.set(0, camY, camZ)
  cam.lookAt(0, lookY, 0)
  renderer.render(scene, cam)
  const url = renderer.domElement.toDataURL('image/png')
  renderer.dispose()
  renderer.forceContextLoss()
  return url
}

/** 장군 토큰 그림: 지도에서 장군을 나타내는 깃발 모형을 내 문명 색으로 한 번 찍은 투명 PNG */
export function generalTokenImage(color: string): Promise<string> {
  let p = generals.get(color)
  if (!p) {
    p = Promise.resolve().then(() =>
      snap(
        (scene) => {
          const g = unitsModel({ terrains: ['평지'] } as unknown as TileCard, undefined, color)
          g.position.set(0, 0, 0)
          const wrap = new THREE.Group()
          wrap.add(g)
          wrap.scale.setScalar(1.75)
          wrap.position.y = -0.28 * 1.75 // 타일 바닥판 높이만큼 내린다
          scene.add(wrap)
        },
        1.3,
        2.4,
        0.5,
      ),
    )
    generals.set(color, p)
  }
  return p
}

/**
 * 일꾼 토큰 그림: 지도에 올라가는 육상 일꾼 3D 모형(VARCO, `workers`)을 녹색 원판 위에 세워 한 번 찍은 투명 PNG.
 * 토큰 모음과 끌 때 따라오는 토큰이 이 그림을 쓴다. 한 번만 찍어 나눠 쓴다.
 */
export function workerTokenImage(): Promise<string> {
  shot ??= (async () => {
    await partLoaded('workers')
    const size = 256
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
    renderer.setSize(size, size, false)
    renderer.setClearColor(0x000000, 0)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    const scene = new THREE.Scene()
    scene.add(new THREE.HemisphereLight(0xffffff, 0x50604a, 2.2))
    const sun = new THREE.DirectionalLight(0xffffff, 2.2)
    sun.position.set(2, 4, 3)
    scene.add(sun)
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.52, 0.06, 40), new THREE.MeshStandardMaterial({ color: WORKER_COLOR, roughness: 0.6 }))
    disc.position.y = 0.03
    scene.add(disc)
    const crew = part('workers', 1)
    crew.position.y = 0.06
    scene.add(crew)
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20)
    cam.position.set(0, 1.55, 2.25)
    cam.lookAt(0, 0.36, 0)
    renderer.render(scene, cam)
    const url = renderer.domElement.toDataURL('image/png')
    disc.geometry.dispose()
    disc.material.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
    return url
  })()
  return shot
}
