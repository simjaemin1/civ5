import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { Resolver } from 'node:dns/promises'

/** 터널이 주소를 받기 전에 끝나면 다시 띄우는 횟수 (Cloudflare 빠른 터널은 가끔 바로 실패한다) */
const TUNNEL_TRIES = 3
const RETRY_MS = 5000

export interface Tunnel {
  stop(): void
}

/** 공개 주소가 실제로 열리는지 기다리는 최대 시간 */
const READY_MS = 90_000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * 새 trycloudflare 주소는 cloudflared가 주소를 찍은 뒤 몇 초~수십 초가 지나야 열린다.
 * 그 전에 브라우저로 열면 "사이트에 연결할 수 없음"이 뜨고, Windows·통신사 DNS가 "없는 주소"를 몇 분 동안 기억해 그 뒤에도 안 열린다.
 * 그래서 내 PC의 DNS를 건드리지 않게 Cloudflare·Google DNS(1.1.1.1·8.8.8.8)에 직접 물어 주소가 생긴 것을 확인하고,
 * 그 주소로 실제 접속이 되는지까지 본 뒤에 알린다. 끝내 확인이 안 되면 false (주소는 그래도 알린다).
 */
export async function waitPublic(url: string, isStopped: () => boolean, ms = READY_MS): Promise<boolean> {
  const host = new URL(url).hostname
  const dns = new Resolver()
  dns.setServers(['1.1.1.1', '8.8.8.8'])
  const until = Date.now() + ms
  let ip: string | null = null
  while (!isStopped() && Date.now() < until) {
    try {
      if (!ip) ip = (await dns.resolve4(host))[0] ?? null
      if (ip) {
        // 주소가 생긴 뒤에야 실제로 접속해 본다 (이때는 내 PC DNS도 처음 묻는 것이라 "없는 주소"가 기억되지 않는다)
        const res = await fetch(`https://${host}/`, { signal: AbortSignal.timeout(8000) }).catch(() => null)
        if (res && res.status < 500) return true
      }
    } catch {
      // 아직 주소가 없음
    }
    await sleep(2500)
  }
  return false
}

/**
 * 인터넷 너머 친구용 공개 주소: Cloudflare 빠른 터널(cloudflared)을 띄워 https://….trycloudflare.com 주소를 받는다.
 * 계정·공유기 설정이 필요 없다. 주소를 받기 전에 끝나면 몇 번 다시 해 보고, 그래도 안 되면 cloudflared가 남긴 오류를 보여 준다.
 * cloudflared가 없으면 설치 방법을 알려 준다 (서버는 그대로 켜진다).
 */
export function startTunnel(port: number, onUrl: (url: string, ready: boolean) => void, onWait?: () => void): Tunnel {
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
      // 주소를 받고 터널이 Cloudflare에 붙은 뒤에야 확인을 시작한다 (그 전에 주소를 물으면 "없는 주소"가 기억될 수 있다)
      if (url && registered && !announced) {
        announced = true
        const u = url
        onWait?.()
        void waitPublic(u, () => stopped).then((ready) => {
          if (!stopped) onUrl(u, ready)
        })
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
