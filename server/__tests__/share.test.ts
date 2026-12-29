import { createSocket } from 'node:dgram'
import type { AddressInfo } from 'node:net'
import { describe, expect, it } from 'vitest'
import { askDns, waitPublic } from '../share'
import type { Probes } from '../share'

const url = 'https://abc-def.trycloudflare.com'
const ours = { status: 200, ours: true }
const wait = (probes: Probes, waitMs = 300) => waitPublic(url, () => false, { probes, waitMs, settleMs: 40, gapMs: 5 })

describe('공개 주소가 열리기를 기다리기', () => {
  it('Cloudflare가 주소를 늦게 올려도 끝까지 기다렸다가 ok. 올라오기 전에는 이 PC의 DNS로 묻지 않는다', async () => {
    let asked = 0
    let early = 0
    const r = await wait({
      lookup: async () => (++asked < 20 ? null : '1.2.3.4'),
      hit: async () => {
        if (asked < 20) early++
        return ours
      },
    })
    expect(r).toEqual({ state: 'ok' })
    expect(early).toBe(0)
  })

  it('시간이 다 되도록 주소가 안 올라오면 noDns', async () => {
    expect(await wait({ lookup: async () => null, hit: async () => ours }, 100)).toEqual({ state: 'noDns' })
  })

  it('IP로는 열리는데 이 PC의 DNS로만 계속 안 되면 blockedHere, 잠깐 그런 것이면 ok', async () => {
    expect(await wait({ lookup: async () => '1.2.3.4', hit: async (_h, ip) => (ip ? ours : null) })).toEqual({ state: 'blockedHere' })
    let n = 0
    expect(await wait({ lookup: async () => '1.2.3.4', hit: async (_h, ip) => (ip || ++n > 2 ? ours : null) })).toEqual({ state: 'ok' })
  })

  it('다른 답이 오면 응답 코드, 접속이 안 되면 unreachable', async () => {
    expect(await wait({ lookup: async () => '1.2.3.4', hit: async () => ({ status: 530, ours: false }) }, 80)).toEqual({ state: 'badReply', status: 530 })
    expect(await wait({ lookup: async () => '1.2.3.4', hit: async () => null }, 80)).toEqual({ state: 'unreachable' })
  })

  it('DNS 서버에 물을 수 없는 인터넷이면 조금 뒤 직접 접속해 본다', async () => {
    expect(await wait({ lookup: async () => undefined, hit: async () => ours })).toEqual({ state: 'ok' })
  })

  it('통신이 영영 안 끝나도 정한 시간에 끝난다', async () => {
    expect(await wait({ lookup: () => new Promise(() => {}), hit: () => new Promise(() => {}) }, 100)).toEqual({ state: 'unknown' })
  })

  it('DNS 답을 구별한다: IP / 없는 주소(null) / 답 없음(undefined)', async () => {
    const sock = createSocket('udp4')
    sock.on('message', (q, from) => {
      const name = q.subarray(12, q.length).toString('latin1')
      if (name.includes('silent')) return
      const found = name.includes('found')
      const end = q.indexOf(0, 12) + 5
      const head = Buffer.from(q.subarray(0, end))
      head.writeUInt16BE(found ? 0x8400 : 0x8403, 2)
      head.writeUInt16BE(found ? 1 : 0, 6)
      head.writeUInt16BE(0, 8)
      head.writeUInt16BE(0, 10)
      const answer = Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 1, 2, 3, 4])
      sock.send(found ? Buffer.concat([head, answer]) : head, from.port, from.address)
    })
    await new Promise<void>((r) => sock.bind(0, '127.0.0.1', r))
    const server = [`127.0.0.1:${(sock.address() as AddressInfo).port}`]
    expect(await askDns(server, 'found.example.com')).toBe('1.2.3.4')
    expect(await askDns(server, 'nope.example.com')).toBe(null)
    expect(await askDns(server, 'silent.example.com')).toBe(undefined)
    sock.close()
  }, 15_000)
})
