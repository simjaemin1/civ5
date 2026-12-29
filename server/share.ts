import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { Resolver } from 'node:dns/promises'
import { request } from 'node:https'

/** 터널이 주소를 받기 전에 끝나면 다시 띄우는 횟수 (Cloudflare 빠른 터널은 가끔 바로 실패한다) */
const TUNNEL_TRIES = 3
const RETRY_MS = 5000

export interface Tunnel {
  stop(): void
}

/** 공개 주소가 실제로 열리는지 확인하는 최대 시간 (주소는 확인 전에 이미 보여 준다) */
const CHECK_MS = 30_000
/** 공용 DNS에서 주소를 못 찾아도 이만큼 지나면 이 PC의 DNS로 직접 접속해 본다 */
const PUBLIC_DNS_MS = 12_000

/**
 * 공개 주소 확인 결과.
 * - ok: 이 PC에서 열린다
 * - blockedHere: 주소는 정상인데 이 PC(통신사·공유기·백신)의 DNS가 그 주소를 못 찾는다. 다른 인터넷을 쓰는 친구는 열 수 있다
 * - badReply: 주소까지는 갔는데 우리 서버의 답이 아니다 (status: 마지막 응답 코드)
 * - unreachable: 주소는 있는데 접속이 안 된다
 * - unknown: 주소를 어디서도 찾지 못했다
 */
export interface TunnelCheck {
  state: 'ok' | 'blockedHere' | 'badReply' | 'unreachable' | 'unknown'
  status?: number
}

/** 확인에 쓰는 통신 (테스트에서는 바꿔 끼운다). hit: 응답 코드와 우리 서버의 답인지, 접속이 안 되면 null */
export interface Probes {
  /** 공용 DNS에 직접 물은 IP (이 PC의 DNS를 거치지 않는다) */
  publicIp(host: string): Promise<string | null>
  /** ip를 주면 그 IP로 바로, 안 주면 이 PC의 DNS로 접속 */
  hit(host: string, ip?: string): Promise<{ status: number; ours: boolean } | null>
}

const realProbes: Probes = {
  async publicIp(host) {
    const doh = async (url: string) => {
      const res = await fetch(url, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(4000) })
      const body = (await res.json()) as { Answer?: { type: number; data: string }[] }
      const ip = body.Answer?.find((a) => a.type === 1)?.data
      if (!ip) throw new Error('no address')
      return ip
    }
    const udp = async () => {
      const dns = new Resolver({ timeout: 2000, tries: 1 })
      dns.setServers(['1.1.1.1', '8.8.8.8'])
      return (await dns.resolve4(host))[0]
    }
    // UDP 53번을 막거나 가로채는 통신망이 있어 HTTPS로도 함께 묻는다
    return Promise.any([doh(`https://1.1.1.1/dns-query?name=${host}&type=A`), doh(`https://dns.google/resolve?name=${host}&type=A`), udp()]).catch(() => null)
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

/**
 * 공개 주소가 열리는지 확인한다. 무슨 일이 있어도 ms 안에 끝난다.
 * 새 주소는 생기기까지 몇 초 걸리고, 그 전에 이 PC의 DNS로 물으면 "없는 주소"가 몇 분 동안 기억된다. 그래서 공용 DNS에 먼저 묻는다.
 */
export async function checkPublic(url: string, isStopped: () => boolean, probes: Probes = realProbes, ms = CHECK_MS, publicDnsMs = PUBLIC_DNS_MS, gapMs = 1500): Promise<TunnelCheck> {
  const host = new URL(url).hostname
  const start = Date.now()
  let last: TunnelCheck = { state: 'unknown' }
  let over = false
  const loop = async (): Promise<TunnelCheck> => {
    let ip: string | null = null
    while (!over && !isStopped()) {
      ip ??= await probes.publicIp(host)
      if (ip || Date.now() - start >= publicDnsMs) {
        const [here, direct] = await Promise.all([probes.hit(host), ip ? probes.hit(host, ip) : null])
        if (here?.ours) return { state: 'ok' }
        const reply = here ?? direct
        if (direct?.ours && !here) last = { state: 'blockedHere' }
        else if (reply) last = { state: 'badReply', status: reply.status }
        else if (ip) last = { state: 'unreachable' }
      }
      await new Promise((r) => setTimeout(r, gapMs))
    }
    return last
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<TunnelCheck>((r) => (timer = setTimeout(() => r(last), ms)))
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
        if (onCheck) void checkPublic(u, () => stopped).then((result) => !stopped && onCheck(u, result))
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
