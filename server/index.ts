import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { networkInterfaces } from 'node:os'
import { gzipSync } from 'node:zlib'
import { WebSocketServer } from 'ws'
import type { WebSocket } from 'ws'
import { Hub } from './hub'
import type { HubLimits } from './hub'
import { ServerError } from './room'
import type { Store } from './store'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.webp': 'image/webp', '.glb': 'model/gltf-binary',
}

/** 줄여 보내면 작아지는 글자 파일 (그림·모형은 이미 압축되어 있다) */
const GZIP = new Set(['.html', '.js', '.css', '.json', '.svg'])

export interface RunningServer {
  hub: Hub
  server: Server
  port: number
  close(): Promise<void>
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > 10_000) throw new ServerError('요청이 너무 큽니다')
  }
  try {
    const v = body ? JSON.parse(body) : {}
    return v && typeof v === 'object' ? v : {}
  } catch {
    throw new ServerError('잘못된 요청입니다')
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

/** 한 번 줄인 파일은 기억해 둔다 (글자 파일 십여 개, 1MB 안팎) */
const zipped = new Map<string, { mtime: number; body: Buffer }>()

/**
 * 빌드한 클라이언트(dist)가 있으면 함께 내려 준다.
 * assets/의 파일은 이름에 내용 표시(해시)가 들어 있어 바뀌면 이름도 바뀐다: 브라우저가 1년 동안 기억하게 해 다시 열 때 또 받지 않는다
 * (3D 모형·그림이 25MB쯤이라 느린 터널에서 느리고, 클라우드에서는 보낸 양이 요금이 된다). 그 밖의 파일은 매번 새것인지 묻게 한다.
 */
function serveStatic(dir: string | undefined, req: IncomingMessage, res: ServerResponse): void {
  if (!dir) return void sendJson(res, 404, { error: 'not found' })
  const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0])
  let file = normalize(join(dir, urlPath))
  if (!file.startsWith(dir)) return void sendJson(res, 403, { error: 'forbidden' })
  const asset = urlPath.startsWith('/assets/')
  if (!existsSync(file) || statSync(file).isDirectory()) {
    if (asset) return void sendJson(res, 404, { error: 'not found' }) // 옛 화면이 찾는 지난 버전 파일: 화면(html)을 대신 주면 1년 기억된다
    file = join(dir, 'index.html') // 새로고침해도 SPA가 열리게
  }
  if (!existsSync(file)) return void sendJson(res, 404, { error: 'not found' })
  const ext = extname(file)
  const mtime = statSync(file).mtimeMs
  const headers: Record<string, string> = {
    'content-type': MIME[ext] ?? 'application/octet-stream',
    'cache-control': asset ? 'public, max-age=31536000, immutable' : 'no-cache',
  }
  if (!asset) {
    headers.etag = `W/"${mtime.toString(36)}"`
    if (req.headers['if-none-match'] === headers.etag) return void res.writeHead(304, headers).end()
  }
  if (GZIP.has(ext)) {
    headers.vary = 'accept-encoding'
    if (/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
      let z = zipped.get(file)
      if (z?.mtime !== mtime) zipped.set(file, (z = { mtime, body: gzipSync(readFileSync(file)) }))
      res.writeHead(200, { ...headers, 'content-encoding': 'gzip' })
      return void res.end(z.body)
    }
  }
  res.writeHead(200, headers)
  res.end(readFileSync(file))
}

/** 이 PC의 공유기 안(같은 와이파이) 주소들: 친구가 들어올 수 있는 주소 후보 */
export function lanAddresses(port: number, ifaces = networkInterfaces()): string[] {
  const found: { name: string; ip: string }[] = []
  for (const [name, list] of Object.entries(ifaces)) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) found.push({ name, ip: a.address })
  }
  // 실제 와이파이·유선 주소를 앞에: 가상 어댑터(WSL·Hyper-V·VirtualBox·VMware·Docker)는 뒤로, 공유기에서 흔한 192.168 → 10 → 그 밖 순
  const virtual = (n: string) => /vEthernet|WSL|Hyper-V|VirtualBox|VMware|Docker|docker|veth|br-|Loopback|Tailscale|ZeroTier/i.test(n)
  const rank = (x: { name: string; ip: string }) => (virtual(x.name) ? 10 : 0) + (x.ip.startsWith('192.168.') ? 0 : x.ip.startsWith('10.') ? 1 : 2)
  return found.sort((a, b) => rank(a) - rank(b)).map((x) => `http://${x.ip}:${port}`)
}

/** 초대 주소 후보 (GET /api/info): 공개 주소(PUBLIC_URL·터널)가 있으면 그것, 그리고 같은 와이파이 주소들 */
export interface ServerInfo {
  publicUrl: string | null
  /** 공개 주소가 열리기를 기다리는 중 */
  publicPending: boolean
  lan: string[]
}

/** 요청한 쪽 주소: 클라우드에서는 앞단 프록시가 X-Forwarded-For에 넣어 준다 */
function clientIp(req: IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for']
  const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim()
  return first || req.socket.remoteAddress || ''
}

export function startServer(opts: {
  port: number
  store: Store
  staticDir?: string
  publicUrl?: () => string | null
  publicPending?: () => boolean
  /** 클라우드에서는 같은 와이파이 주소가 의미가 없으므로 보여 주지 않는다 */
  hideLan?: boolean
  limits?: Partial<HubLimits>
}): Promise<RunningServer> {
  const hub = new Hub(opts.store, opts.limits)
  // 오래 아무도 안 쓴 방을 한 시간마다 치운다 (켤 때도 한 번)
  const swept = hub.cleanup()
  if (swept) console.log(`오래 쓰지 않은 방 ${swept}개를 치웠습니다`)
  const sweep = setInterval(() => hub.cleanup(), 3_600_000)
  sweep.unref()
  const server = createServer(async (req, res) => {
    try {
      const url = (req.url ?? '/').split('?')[0]
      if (url === '/api/info' && req.method === 'GET') {
        const addr = server.address()
        const port = typeof addr === 'object' && addr ? addr.port : opts.port
        return sendJson(res, 200, { publicUrl: opts.publicUrl?.() ?? null, publicPending: opts.publicPending?.() ?? false, lan: opts.hideLan ? [] : lanAddresses(port) } satisfies ServerInfo)
      }
      // 클라우드의 상태 확인용 (살아 있으면 200)
      if (url === '/api/health' && req.method === 'GET') return sendJson(res, 200, { ok: true, rooms: hub.rooms.size })
      const m = /^\/api\/rooms(?:\/([A-Za-z0-9]+))?(\/join)?$/.exec(url)
      if (!m) return serveStatic(opts.staticDir, req, res)
      const [, id, join_] = m
      if (req.method === 'POST' && !id) return sendJson(res, 200, hub.createRoom(String((await readJson(req)).name ?? ''), clientIp(req)))
      if (req.method === 'POST' && id && join_) return sendJson(res, 200, hub.joinRoom(id, String((await readJson(req)).name ?? '')))
      if (req.method === 'GET' && id && !join_) return sendJson(res, 200, hub.roomInfo(id))
      sendJson(res, 405, { error: 'method not allowed' })
    } catch (e) {
      if (e instanceof ServerError) return void sendJson(res, 400, { error: e.message })
      console.error(e)
      sendJson(res, 500, { error: '서버 오류' })
    }
  })
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 100_000 })
  wss.on('connection', (ws: WebSocket) => {
    const ctx = hub.connect({
      send: (msg) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg)),
      close: () => ws.close(),
    })
    ws.on('message', (data) => hub.handle(ctx, data.toString()))
    ws.on('close', () => hub.disconnect(ctx))
    ws.on('error', () => ws.close())
  })
  return new Promise((resolve) => {
    server.listen(opts.port, () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : opts.port
      resolve({
        hub, server, port,
        close: () => new Promise((done) => {
          clearInterval(sweep)
          for (const c of wss.clients) c.terminate()
          wss.close(() => server.close(() => done()))
        }),
      })
    })
  })
}
