import * as THREE from 'three'
import { part, partLoaded } from './parts'
import { WORKER_COLOR } from './models'

let shot: Promise<string> | null = null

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
