import { describe, expect, it } from 'vitest'
import { Hub } from '../hub'
import { MemoryStore } from '../store'

const HOUR = 3_600_000
const DAY = 24 * HOUR

function hubAt(limits = {}) {
  const store = new MemoryStore()
  const hub = new Hub(store, limits)
  let t = 1_000_000
  hub.now = () => t
  return { hub, store, advance: (ms: number) => (t += ms) }
}

describe('공개 서버 제한', () => {
  it('한 주소는 한 시간에 정해진 수까지만 방을 만들고, 시간이 지나면 다시 만들 수 있다', () => {
    const { hub, advance } = hubAt({ roomsPerIp: 3 })
    for (let i = 0; i < 3; i++) hub.createRoom('방장', '1.2.3.4')
    expect(() => hub.createRoom('방장', '1.2.3.4')).toThrow(/너무 자주/)
    expect(() => hub.createRoom('다른 사람', '5.6.7.8')).not.toThrow()
    advance(HOUR + 1)
    expect(() => hub.createRoom('방장', '1.2.3.4')).not.toThrow()
  })

  it('서버 전체 방 수가 가득 차면 오래된 방을 치우고, 그래도 가득이면 거절한다', () => {
    const { hub, advance } = hubAt({ maxRooms: 2, roomsPerIp: 99 })
    hub.createRoom('a', 'x')
    hub.createRoom('b', 'x')
    expect(() => hub.createRoom('c', 'x')).toThrow(/너무 많습니다/)
    advance(DAY + 1) // 시작 전 방은 하루가 지나면 치운다
    expect(() => hub.createRoom('c', 'x')).not.toThrow()
    expect(hub.rooms.size).toBe(1)
  })

  it('오래 안 쓴 방만 치운다: 시작 전 방은 하루, 들어온 사람이 있으면 시간이 바뀐다', () => {
    const { hub, store, advance } = hubAt()
    const old = hub.createRoom('a')
    advance(20 * HOUR)
    const fresh = hub.createRoom('b')
    advance(5 * HOUR)
    expect(hub.cleanup()).toBe(1)
    expect(hub.rooms.has(old.room)).toBe(false)
    expect(hub.rooms.has(fresh.room)).toBe(true)
    expect(store.metas.has(old.room)).toBe(false)
    // 손님이 들어오면 다시 하루를 센다
    advance(20 * HOUR)
    hub.joinRoom(fresh.room, '손님')
    advance(20 * HOUR)
    expect(hub.cleanup()).toBe(0)
  })

  it('접속해 있는 사람이 있는 방은 오래돼도 치우지 않는다', () => {
    const { hub, advance } = hubAt()
    const r = hub.createRoom('a')
    const ctx = hub.connect({ send: () => {}, close: () => {} })
    hub.handle(ctx, JSON.stringify({ type: 'hello', room: r.room, token: r.token }))
    advance(2 * DAY)
    expect(hub.cleanup()).toBe(0)
    hub.disconnect(ctx)
    expect(hub.cleanup()).toBe(1)
  })
})
