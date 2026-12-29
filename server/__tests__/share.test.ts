import { describe, expect, it } from 'vitest'
import { checkPublic } from '../share'
import type { Probes } from '../share'

const url = 'https://abc-def.trycloudflare.com'
const ours = { status: 200, ours: true }
const check = (p: Probes, ms = 200) => checkPublic(url, () => false, p, ms, 40, 5)

describe('공개 주소 확인', () => {
  it('이 PC에서 열리면 ok', async () => {
    expect(await check({ publicIp: async () => '1.2.3.4', hit: async () => ours })).toEqual({ state: 'ok' })
  })

  it('공용 DNS로 찾은 IP로는 열리는데 이 PC의 DNS로는 안 되면 blockedHere', async () => {
    expect(await check({ publicIp: async () => '1.2.3.4', hit: async (_h, ip) => (ip ? ours : null) })).toEqual({ state: 'blockedHere' })
  })

  it('다른 답이 오면 응답 코드를 알려 준다, 접속이 안 되면 unreachable', async () => {
    expect(await check({ publicIp: async () => '1.2.3.4', hit: async () => ({ status: 530, ours: false }) })).toEqual({ state: 'badReply', status: 530 })
    expect(await check({ publicIp: async () => '1.2.3.4', hit: async () => null })).toEqual({ state: 'unreachable' })
  })

  it('주소가 생기기 전에는 이 PC의 DNS로 묻지 않는다 (없는 주소가 기억되지 않게)', async () => {
    let asked = 0
    let hitsBefore = 0
    const r = await check({
      publicIp: async () => (++asked < 3 ? null : '1.2.3.4'),
      hit: async () => {
        if (asked < 3) hitsBefore++
        return ours
      },
    })
    expect(r.state).toBe('ok')
    expect(hitsBefore).toBe(0)
  })

  it('공용 DNS가 막혀 있어도 이 PC로 열리면 ok', async () => {
    expect(await check({ publicIp: async () => null, hit: async () => ours })).toEqual({ state: 'ok' })
  })

  it('통신이 영영 안 끝나도 정한 시간 안에 결과를 준다', async () => {
    const t = Date.now()
    expect(await check({ publicIp: () => new Promise(() => {}), hit: () => new Promise(() => {}) }, 100)).toEqual({ state: 'unknown' })
    expect(Date.now() - t).toBeLessThan(1000)
  })
})
