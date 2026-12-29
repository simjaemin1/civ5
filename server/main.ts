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
/** 터널 주소를 받았지만 아직 열리기를 기다리는 중 (화면에 "준비 중"으로 보여 준다) */
let publicPending = false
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
  publicPending: () => publicPending,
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
  publicPending = true
  let ticker: ReturnType<typeof setInterval> | undefined
  const tunnel = startTunnel(
    port,
    (url) => {
      console.log(
        `\n🌐 인터넷 공개 주소: ${url}\n` +
          '   ⏳ 아직 열지 마세요. Cloudflare가 이 주소를 인터넷에 올리는 중입니다 (보통 1분 안, 요즘은 2~20분 걸리기도 합니다).\n' +
          '   서버를 끄지 말고 그대로 두세요. 껐다 켜면 새 주소가 되어 처음부터 다시 기다려야 합니다. 열리면 ✅로 알려 드립니다.\n' +
          `   기다리는 동안 방장은 http://localhost:${port} 로 들어가 방을 만들어 두어도 됩니다.`,
      )
      const since = Date.now()
      ticker = setInterval(() => console.log(`   ⏳ 공개 주소를 기다리는 중… ${Math.round((Date.now() - since) / 60_000)}분 지남 (서버를 끄지 마세요)`), 60_000)
    },
    (url, r) => {
      clearInterval(ticker)
      publicUrl = url
      publicPending = false
      const askFriend = `   방장은 http://localhost:${port} 로 열고, 친구에게 공개 주소가 열리는지 물어보세요: ${url}`
      const lines: Record<typeof r.state, string[]> = {
        ok: [`✅ 이제 열립니다. 친구에게 보낼 공개 주소: ${url}`, '   방을 만들면 초대 주소도 이 주소로 나옵니다. (서버를 끄면 주소도 사라집니다)'],
        blockedHere: [
          `✅ 공개 주소가 열렸습니다: ${url}`,
          `   ⚠ 다만 이 PC에서는 아직 안 열립니다. 방장은 http://localhost:${port} 로 여세요. 친구는 공개 주소로 들어올 수 있습니다.`,
          '   이 PC에서도 열려면: PowerShell에서  ipconfig /flushdns  실행 뒤 다시 열기 (그래도 안 되면 윈도우 네트워크 설정에서 DNS를 1.1.1.1 로)',
        ],
        badReply: [`⚠ 공개 주소까지는 갔지만 게임 서버의 답이 오지 않았습니다 (응답 ${r.status}).`, askFriend],
        unreachable: ['⚠ 주소는 올라왔지만 이 PC에서는 접속되지 않습니다. 백신·방화벽이 막는 것일 수 있습니다.', askFriend],
        noDns: ['⚠ 30분을 기다렸지만 Cloudflare가 주소를 올리지 않았습니다. 이때는 서버를 껐다 켜서 새 주소를 받아 보세요.'],
        unknown: ['⚠ 이 인터넷에서는 주소가 열렸는지 확인할 수 없었습니다.', askFriend],
      }
      console.log(['', ...lines[r.state], ''].join('\n'))
    },
  )
  const stop = () => {
    tunnel.stop()
    process.exit(0)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}
