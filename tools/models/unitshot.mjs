// 군사 유닛 3D 모형(VARCO GLB)을 오른쪽 위를 바라보게 찍어 전투 배치 창의 유닛 그림으로 만든다.
// 개발 서버(npx vite --port 5199)를 켠 채로: node tools/models/unitshot.mjs <GLB 폴더> [유닛 id ...]
// <GLB 폴더>/<유닛 id>.glb → src/ui/units/<유닛 id>.webp (빈 가장자리를 잘라 높이 256)
// YAW(라디안, 기본 2.2)로 돌리는 정도를 바꾼다: 0이면 정면, 클수록 오른쪽 위(상대 쪽)를 본다.
// 상대 쪽(왼쪽 아래를 바라보는 앞모습, 전투 결과 장면의 위쪽 진영)은 YAW=-0.94 SUFFIX=.f 로 <유닛 id>.f.webp를 만든다.
import { createRequire } from 'node:module'
import { readdirSync, readFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const [, , dir, ...only] = process.argv
const yaw = +(process.env.YAW ?? 2.2)
const suffix = process.env.SUFFIX ?? ''
const out = resolve(import.meta.dirname, '../../src/ui/units')
mkdirSync(out, { recursive: true })
const ids = only.length ? only : readdirSync(dir).filter((f) => f.endsWith('.glb')).map((f) => f.slice(0, -4))
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader'] })
const p = await b.newPage()
await p.route('**/glb/*', (r) => r.fulfill({ body: readFileSync(join(dir, r.request().url().split('/').pop())), contentType: 'model/gltf-binary' }))
await p.goto('http://localhost:5199/tools/models/unitshot.html')
await p.waitForFunction(() => window.ready)
for (const id of ids) {
  const url = await p.evaluate(([u, y]) => window.shoot(u, y), [`/glb/${id}.glb`, yaw])
  const png = Buffer.from(url.split(',')[1], 'base64')
  await sharp(png).trim({ threshold: 1 }).resize({ height: 256, width: 256, fit: 'inside' }).webp({ quality: 82, alphaQuality: 90 }).toFile(join(out, `${id}${suffix}.webp`))
  console.log(id)
}
await b.close()
