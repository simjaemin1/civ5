import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { lanAddresses, startServer } from './index'
import { startTunnel } from './share'
import { FileStore } from './store'

const port = Number(process.env.PORT ?? 8787)
const dataDir = resolve(process.env.DATA_DIR ?? 'data/rooms')
const dist = resolve('dist')
const share = process.argv.includes('--share')
// 클라우드(Google Cloud Run·Render·Railway·Fly.io)에서 도는지: 각 서비스가 넣어 주는 환경 변수로 안다. CIV5_CLOUD=1로 직접 켤 수도 있다
const env = process.env
const cloudUrl = env.RENDER_EXTERNAL_URL || (env.RAILWAY_PUBLIC_DOMAIN && `https://${env.RAILWAY_PUBLIC_DOMAIN}`) || (env.FLY_APP_NAME && `https://${env.FLY_APP_NAME}.fly.dev`) || null
// Google Cloud Run은 공개 주소를 환경 변수로 주지 않는다 (K_SERVICE로 클라우드인 것만 안다). 화면은 지금 연 주소를 초대 주소로 쓴다
const cloud = !!cloudUrl || !!env.K_SERVICE || env.CIV5_CLOUD === '1'
// 친구에게 보낼 공개 주소: PUBLIC_URL로 직접 주거나(포트 포워딩·고정 도메인), 클라우드 주소, --share로 터널을 띄워 받는다
let publicUrl: string | null = (env.PUBLIC_URL || cloudUrl)?.replace(/\/+$/, '') || null
// 공개 서버 제한 (방 수, 주소별 방 만들기)
const num = (v: string | undefined) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined)
const limits = Object.fromEntries(
  Object.entries({ maxRooms: num(env.MAX_ROOMS), roomsPerIp: num(env.ROOMS_PER_IP) }).filter(([, v]) => v !== undefined),
)

const { hub } = await startServer({
  port,
  store: new FileStore(dataDir),
  staticDir: existsSync(dist) ? dist : undefined,
  publicUrl: () => publicUrl,
  hideLan: cloud,
  limits,
})

const lan = cloud ? [] : lanAddresses(port)
console.log(
  [
    `civ5 서버가 켜졌습니다 (방 ${hub.rooms.size}개 복원, 저장 위치 ${dataDir})`,
    `  내 PC에서 열기  : http://localhost:${port}`,
    ...(cloud ? [] : lan.length ? lan.map((u) => `  같은 와이파이   : ${u}   ← 같은 공유기에 있는 친구`) : ['  같은 와이파이   : (찾은 주소 없음)']),
    ...(publicUrl
      ? [`  인터넷 공개 주소: ${publicUrl}   ← 멀리 있는 친구`]
      : cloud
        ? ['  클라우드에서 실행 중: 접속한 주소가 곧 초대 주소입니다']
        : share
          ? ['  인터넷 공개 주소: 터널 여는 중…']
          : ['  인터넷 친구와 하려면: npm run share']),
    ...(existsSync(dist) ? [] : ['⚠ dist가 없어 화면을 내려 주지 못합니다. 먼저 npm run build 하세요 (npm run share는 자동으로 빌드).']),
  ].join('\n'),
)

if (share && !publicUrl) {
  const tunnel = startTunnel(
    port,
    (url, ready) => {
      publicUrl = url
      if (ready) console.log(`\n✅ 인터넷 공개 주소: ${url}\n   방장도 이 주소로 열어 방을 만들면 초대 주소가 이 주소로 나옵니다. (서버를 끄면 주소도 사라집니다)\n`)
      else
        console.log(
          [
            '',
            `⚠ 인터넷 공개 주소: ${url}`,
            '   주소는 받았지만 90초 동안 이 PC에서 그 주소로 접속되는 것을 확인하지 못했습니다.',
            '   잠시 뒤 열어 보세요. 그래도 "사이트에 연결할 수 없음"이면: PowerShell에서  ipconfig /flushdns  실행 뒤 다시 열기,',
            '   또는 서버를 껐다 켜서 새 주소 받기. 백신·방화벽이 cloudflared를 막고 있을 수도 있습니다.',
            '',
          ].join('\n'),
        )
    },
    () => console.log('   터널 연결됨. 공개 주소가 실제로 열리는지 확인하는 중… (보통 5~30초, 이 문구가 바뀔 때까지 주소를 열지 마세요)'),
  )
  const stop = () => {
    tunnel.stop()
    process.exit(0)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}
