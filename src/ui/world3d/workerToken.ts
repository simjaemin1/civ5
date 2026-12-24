import * as THREE from 'three'
import { part, partLoaded } from './parts'
import { WORKER_COLOR } from './models'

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

/**
 * 장군 토큰 그림: 말 탄 장군 1기 3D 모형(VARCO, `general`)을 내 문명 색 원판 위에 세워 한 번 찍은 투명 PNG (사용자 요청: 일꾼 토큰처럼).
 * 문명 색마다 한 번만 찍어 나눠 쓴다.
 */
export function generalTokenImage(color: string): Promise<string> {
  let p = generals.get(color)
  if (!p) {
    p = partLoaded('general').then(() => {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.52, 0.06, 40), new THREE.MeshStandardMaterial({ color, roughness: 0.6 }))
      const url = snap(
        (scene) => {
          disc.position.y = 0.03
          scene.add(disc)
          const g = part('general', 1)
          g.position.y = 0.06
          scene.add(g)
        },
        1.55,
        2.25,
        0.42,
      )
      disc.geometry.dispose()
      disc.material.dispose()
      return url
    })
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
