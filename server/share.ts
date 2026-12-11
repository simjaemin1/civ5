import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'

/** 터널이 주소를 받기 전에 끝나면 다시 띄우는 횟수 (Cloudflare 빠른 터널은 가끔 바로 실패한다) */
const TUNNEL_TRIES = 3
const RETRY_MS = 5000

export interface Tunnel {
  stop(): void
}

/**
 * 인터넷 너머 친구용 공개 주소: Cloudflare 빠른 터널(cloudflared)을 띄워 https://….trycloudflare.com 주소를 받는다.
 * 계정·공유기 설정이 필요 없다. 주소를 받기 전에 끝나면 몇 번 다시 해 보고, 그래도 안 되면 cloudflared가 남긴 오류를 보여 준다.
 * cloudflared가 없으면 설치 방법을 알려 준다 (서버는 그대로 켜진다).
 */
export function startTunnel(port: number, onUrl: (url: string) => void): Tunnel {
  const bin = process.env.CLOUDFLARED ?? 'cloudflared'
  let child: ChildProcess | null = null
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const run = (attempt: number) => {
    if (stopped) return
    let found = false
    let missing = false
    const tail: string[] = [] // 실패했을 때 보여 줄 cloudflared의 마지막 출력
    try {
      child = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] })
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
        onUrl(m[0])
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
