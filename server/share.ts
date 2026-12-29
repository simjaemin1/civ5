import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { Resolver, resolve4, resolveNs } from 'node:dns/promises'
import { request } from 'node:https'

/** 터널이 주소를 받기 전에 끝나면 다시 띄우는 횟수 (Cloudflare 빠른 터널은 가끔 바로 실패한다) */
const TUNNEL_TRIES = 3
const RETRY_MS = 5000

export interface Tunnel {
  stop(): void
}

/**
 * 공개 주소가 열릴 때까지 기다리는 최대 시간. Cloudflare가 임시 주소를 DNS에 올리는 데 보통은 몇 초지만,
 * 2026년 12월 15일부터 2~20분씩 늦어지는 일이 있다 (cloudflared 이슈 1835, Cloudflare도 인정).
 * 그동안 서버를 껐다 켜면 새 주소가 되어 처음부터 다시 기다려야 하므로 그대로 두고 기다린다.
 */
const WAIT_MS = 30 * 60_000
/** 주소는 정상인데 이 PC에서만 안 열리는 상태가 이만큼 이어지면 그렇게 알린다 */
const SETTLE_MS = 20_000

/**
 * 공개 주소 확인 결과.
 * - ok: 이 PC에서 열린다
 * - blockedHere: 주소는 정상인데 이 PC(DNS 기억·통신사·공유기·백신)만 그 주소를 못 찾는다. 다른 인터넷을 쓰는 친구는 열 수 있다
 * - badReply: 주소까지는 갔는데 우리 서버의 답이 아니다 (status: 마지막 응답 코드)
 * - unreachable: 주소는 있는데 접속이 안 된다
 * - noDns: Cloudflare가 아직 주소를 DNS에 올리지 않았다
 * - unknown: DNS 서버에 물어볼 수가 없었다
 */
export interface TunnelCheck {
  state: 'ok' | 'blockedHere' | 'badReply' | 'unreachable' | 'noDns' | 'unknown'
  status?: number
}

/** 확인에 쓰는 통신 (테스트에서는 바꿔 끼운다) */
export interface Probes {
  /** 이 PC의 DNS를 거치지 않고 물은 IP. null = "없는 주소"라는 답, undefined = 물어볼 수 없었음 */
  lookup(host: string): Promise<string | null | undefined>
  /** ip를 주면 그 IP로 바로, 안 주면 이 PC의 DNS로 접속. ours: 우리 서버의 답인지. 접속이 안 되면 null */
  hit(host: string, ip?: string): Promise<{ status: number; ours: boolean } | null>
}

/** 정해 준 DNS 서버들에 직접 묻는다: IP, null = 없는 주소, undefined = 답을 못 받음 */
export async function askDns(servers: string[], host: string): Promise<string | null | undefined> {
  const dns = new Resolver({ timeout: 2000, tries: 1 })
  dns.setServers(servers)
  try {
    return (await dns.resolve4(host))[0] ?? null
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    return code === 'ENOTFOUND' || code === 'ENODATA' ? null : undefined
  }
}

async function askHttps(url: string): Promise<string | null | undefined> {
  try {
    const res = await fetch(url, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(4000) })
    const body = (await res.json()) as { Status?: number; Answer?: { type: number; data: string }[] }
    if (body.Status !== 0 && body.Status !== 3) return undefined
    return body.Answer?.find((a) => a.type === 1)?.data ?? null
  } catch {
    return undefined
  }
}

function realProbes(): Probes {
  let authority: string[] = [] // trycloudflare.com을 맡은 Cloudflare DNS 서버들의 IP
  return {
    // 맡은 서버에 바로 묻는다: 1.1.1.1 같은 공용 DNS는 너무 일찍 물으면 "없는 주소"를 몇 분 동안 기억하므로 못 물을 때만 쓴다
    async lookup(host) {
      if (!authority.length) {
        const names = await resolveNs(host.split('.').slice(-2).join('.')).catch(() => [])
        authority = (await Promise.all(names.map((n) => resolve4(n).catch(() => [])))).flat()
      }
      if (authority.length) {
        const r = await askDns(authority, host)
        if (r !== undefined) return r
      }
      const all = await Promise.all([
        askHttps(`https://dns.google/resolve?name=${host}&type=A`),
        askHttps(`https://1.1.1.1/dns-query?name=${host}&type=A`),
        askDns(['8.8.8.8', '1.1.1.1'], host),
      ])
      return all.find((r) => r) ?? (all.includes(null) ? null : undefined)
    },
    hit(host, ip) {
      return new Promise((done) => {
        const req = request({ host: ip ?? host, servername: host, path: '/api/health', headers: { host }, timeout: 5000, agent: false }, (res) => {
          let body = ''
          res.on('data', (c: Buffer) => (body = (body + c.toString()).slice(0, 500)))
          res.on('end', () => done({ status: res.statusCode ?? 0, ours: res.statusCode === 200 && body.includes('"ok":true') }))
          res.on('error', () => done(null))
        })
        req.on('timeout', () => req.destroy())
        req.on('error', () => done(null))
        req.end()
      })
    },
  }
}

/**
 * 공개 주소가 열릴 때까지 기다린다 (최대 waitMs).
 * 주소가 DNS에 올라오기 전에는 이 PC의 DNS로 절대 묻지 않는다: 그때 물으면 PC·통신사가 "없는 주소"를 기억해 올라온 뒤에도 안 열린다.
 */
export async function waitPublic(
  url: string,
  isStopped: () => boolean,
  { probes = realProbes(), waitMs = WAIT_MS, settleMs = SETTLE_MS, gapMs = 3000 }: { probes?: Probes; waitMs?: number; settleMs?: number; gapMs?: number } = {},
): Promise<TunnelCheck> {
  const host = new URL(url).hostname
  let last: TunnelCheck = { state: 'unknown' }
  let over = false
  const loop = async (): Promise<TunnelCheck> => {
    let ip: string | null | undefined
    let onlyHereSince = 0
    let unknownSince = Date.now()
    while (!over && !isStopped()) {
      if (!ip) ip = await probes.lookup(host)
      if (ip === null) {
        last = { state: 'noDns' }
        unknownSince = Date.now()
      } else if (ip || Date.now() - unknownSince >= settleMs) {
        const [here, direct] = await Promise.all([probes.hit(host), ip ? probes.hit(host, ip) : null])
        if (here?.ours) return { state: 'ok' }
        const reply = here ?? direct
        if (direct?.ours) {
          last = { state: 'blockedHere' }
          onlyHereSince ||= Date.now()
          if (Date.now() - onlyHereSince >= settleMs) return last
        } else {
          onlyHereSince = 0
          last = reply ? { state: 'badReply', status: reply.status } : { state: ip ? 'unreachable' : 'unknown' }
        }
      }
      await new Promise((r) => setTimeout(r, gapMs))
    }
    return last
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<TunnelCheck>((r) => (timer = setTimeout(() => r(last), waitMs)))
  const result = await Promise.race([loop(), limit])
  over = true
  clearTimeout(timer)
  return result
}

/**
 * 인터넷 너머 친구용 공개 주소: Cloudflare 빠른 터널(cloudflared)을 띄워 https://….trycloudflare.com 주소를 받는다.
 * 계정·공유기 설정이 필요 없다. 주소를 받기 전에 끝나면 몇 번 다시 해 보고, 그래도 안 되면 cloudflared가 남긴 오류를 보여 준다.
 * cloudflared가 없으면 설치 방법을 알려 준다 (서버는 그대로 켜진다).
 */
export function startTunnel(port: number, onUrl: (url: string) => void, onCheck?: (url: string, result: TunnelCheck) => void): Tunnel {
  const bin = process.env.CLOUDFLARED ?? 'cloudflared'
  let child: ChildProcess | null = null
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const run = (attempt: number) => {
    if (stopped) return
    let found = false
    let url: string | null = null
    let registered = false
    let announced = false
    let missing = false
    const tail: string[] = [] // 실패했을 때 보여 줄 cloudflared의 마지막 출력
    try {
      // localhost 대신 127.0.0.1: Windows에서 localhost가 IPv6(::1)로 먼저 풀리면 터널이 서버에 못 붙는 일이 있다
      child = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (e) {
      console.log('⚠ 터널을 띄우지 못했습니다:', e instanceof Error ? e.message : String(e))
      return
    }
    const scan = (chunk: Buffer) => {
      const text = chunk.toString()
      for (const line of text.split(/\r?\n/)) if (line.trim()) tail.push(line.trim())
      tail.splice(0, Math.max(0, tail.length - 6))
      const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(text)
      if (m && !found) {
        found = true
        url = m[0]
      }
      if (/Registered tunnel connection/i.test(text)) registered = true
      // 터널이 Cloudflare에 붙으면 주소를 바로 알리고, 열리는지는 그 뒤에 확인한다 (확인이 안 돼도 주소를 숨기지 않는다)
      if (url && registered && !announced) {
        announced = true
        const u = url
        onUrl(u)
        if (onCheck) void waitPublic(u, () => stopped).then((result) => !stopped && onCheck(u, result))
      }
    }
    child.stdout?.on('data', scan)
    child.stderr?.on('data', scan)
    child.on('error', (e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') {
        missing = true
        console.log(
          [
            '',
            '⚠ cloudflared(터널 프로그램)가 없어 인터넷 공개 주소를 만들지 못했습니다.',
            '  Windows: PowerShell에서  winget install --id Cloudflare.cloudflared  실행 후 새 창에서 다시 실행',
            '  (같은 와이파이 친구는 위의 "같은 와이파이" 주소로 지금도 들어올 수 있습니다)',
            '',
          ].join('\n'),
        )
      } else console.log('⚠ 터널을 띄우지 못했습니다:', e.message)
    })
    child.on('exit', (code) => {
      if (stopped || found || missing || code === null) return
      if (attempt < TUNNEL_TRIES) {
        console.log(`⚠ 터널이 주소를 받기 전에 끝났습니다 (코드 ${code}). ${RETRY_MS / 1000}초 뒤 다시 시도합니다 (${attempt + 1}/${TUNNEL_TRIES})…`)
        timer = setTimeout(() => run(attempt + 1), RETRY_MS)
        return
      }
      console.log(
        [
          '',
          `⚠ 터널을 ${TUNNEL_TRIES}번 띄웠지만 공개 주소를 받지 못했습니다. cloudflared가 남긴 마지막 말:`,
          ...tail.map((l) => `    ${l}`),
          '  흔한 원인: 인터넷 연결·방화벽·백신이 cloudflared를 막음, cloudflared가 오래됨(winget upgrade --id Cloudflare.cloudflared),',
          '  Cloudflare 쪽 일시 제한(429 Too Many Requests: 몇 분 뒤 다시). 서버는 켜져 있어 같은 와이파이 주소로는 들어올 수 있습니다.',
          '',
        ].join('\n'),
      )
    })
  }

  run(1)
  return {
    stop() {
      stopped = true
      clearTimeout(timer)
      child?.kill()
    },
  }
}
