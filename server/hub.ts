import { randomBytes } from 'node:crypto'
import { RuleError } from '../src/engine'
import type { Action } from '../src/engine'
import type { ClientMsg, JoinResult, ServerMsg } from '../src/online/protocol'
import { Room, ServerError } from './room'
import type { Store } from './store'

/** 연결 하나. 전송 계층(WebSocket 등)이 구현한다 */
export interface Conn {
  send(msg: ServerMsg): void
  close(): void
}

interface Ctx {
  conn: Conn
  roomId: string | null
  seat: number
  token: string
}

const ID_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** 누구나 방을 만드는 공개 서버를 위한 제한. 환경 변수로 바꿀 수 있다 */
export interface HubLimits {
  /** 서버 전체 방 수 상한 */
  maxRooms: number
  /** 한 주소(IP)가 roomWindow 동안 만들 수 있는 방 수 */
  roomsPerIp: number
  roomWindow: number
  /** 아무도 안 쓴 채 이만큼 지나면 치운다: 시작 전 방 / 진행 중인 방 / 끝난 방 */
  idleLobby: number
  idlePlaying: number
  idleOver: number
}

export const DEFAULT_LIMITS: HubLimits = {
  maxRooms: 300,
  roomsPerIp: 10,
  roomWindow: HOUR,
  idleLobby: DAY,
  idlePlaying: 30 * DAY,
  idleOver: 3 * DAY,
}
const newToken = (): string => randomBytes(16).toString('hex')

/** 방들과 연결들을 묶는다. 네트워크는 모르고 `Conn`만 안다 (테스트에서 가짜 연결을 쓴다) */
export class Hub {
  rooms = new Map<string, Room>()
  private ctxs = new Set<Ctx>()

  private store: Store
  readonly limits: HubLimits
  /** 주소별로 최근에 방을 만든 시각들 */
  private created = new Map<string, number[]>()
  /** 지금 시각 (테스트에서 바꾼다) */
  now: () => number = () => Date.now()

  constructor(store: Store, limits: Partial<HubLimits> = {}) {
    this.store = store
    this.limits = { ...DEFAULT_LIMITS, ...limits }
    const archived: string[] = []
    let archiveDir: string | null = null
    for (const { meta, log } of store.loadAll()) {
      try {
        meta.lastActive ??= this.now() // 기록이 없던 옛 방은 지금부터 센다
        this.rooms.set(meta.id, Room.restore(meta, log))
      } catch (e) {
        // 방은 행동 기록을 처음부터 다시 둬서 복원한다. 그 뒤 규칙이 바뀌었으면 기록이 맞지 않아 이어갈 수 없다
        if (!(e instanceof RuleError)) console.error(`방 ${meta.id} 복원 실패:`, e)
        archiveDir = store.archive(meta.id) ?? archiveDir
        archived.push(meta.id)
      }
    }
    if (archived.length) {
      console.log(`이전 규칙으로 하던 방 ${archived.length}개(${archived.join(', ')})는 지금 규칙으로 이어갈 수 없어 치웠습니다${archiveDir ? ` (${archiveDir} 에 보관)` : ''}.`)
    }
  }

  // ───── HTTP에 해당하는 부분 ─────

  createRoom(name: string, ip = ''): JoinResult {
    this.checkCreateLimit(ip)
    let id: string
    do {
      id = Array.from(randomBytes(5), (b) => ID_CHARS[b % ID_CHARS.length]).join('')
    } while (this.rooms.has(id))
    const token = newToken()
    const room = new Room({ id, hostToken: token, status: 'lobby', seed: 0, seats: [] })
    const seat = room.addHuman(name, token)
    this.rooms.set(id, room)
    this.persistMeta(room)
    if (ip) this.created.get(ip)!.push(this.now())
    return { room: id, token, seat }
  }

  /** 방을 너무 많이 만들지 못하게 막는다 (공개 서버용) */
  private checkCreateLimit(ip: string): void {
    const { maxRooms, roomsPerIp, roomWindow } = this.limits
    if (this.rooms.size >= maxRooms) this.cleanup()
    if (this.rooms.size >= maxRooms) throw new ServerError('지금은 서버에 방이 너무 많습니다. 잠시 뒤 다시 해 주세요')
    if (!ip) return
    const t = this.now()
    const recent = (this.created.get(ip) ?? []).filter((x) => t - x < roomWindow)
    this.created.set(ip, recent)
    if (recent.length >= roomsPerIp) throw new ServerError('방을 너무 자주 만들었습니다. 잠시 뒤 다시 해 주세요')
  }

  /**
   * 오래 아무도 안 쓴 방을 치운다: 시작 전 방은 하루, 끝난 방은 사흘, 진행 중인 방은 30일.
   * 접속해 있는 사람이 있는 방은 그대로 둔다. 치운 방 수를 돌려준다
   */
  cleanup(): number {
    const t = this.now()
    let n = 0
    for (const room of [...this.rooms.values()]) {
      const idle = t - (room.meta.lastActive ?? t)
      const limit = room.status === 'lobby' ? this.limits.idleLobby : room.status === 'over' ? this.limits.idleOver : this.limits.idlePlaying
      if (idle < limit) continue
      if ([...this.ctxs].some((c) => c.roomId === room.id)) continue
      this.rooms.delete(room.id)
      this.store.remove(room.id)
      n++
    }
    // 오래된 방 만들기 기록도 비운다
    for (const [ip, list] of this.created) if (!list.some((x) => t - x < this.limits.roomWindow)) this.created.delete(ip)
    return n
  }

  joinRoom(id: string, name: string): JoinResult {
    const room = this.rooms.get(id.toUpperCase())
    if (!room) throw new ServerError('없는 방입니다')
    const token = newToken()
    const seat = room.addHuman(name, token)
    this.persistMeta(room)
    this.broadcast(room)
    return { room: room.id, token, seat }
  }

  /** 방 정보(로비 화면용). 토큰은 보내지 않는다 */
  roomInfo(id: string) {
    const room = this.rooms.get(id.toUpperCase())
    if (!room) throw new ServerError('없는 방입니다')
    return room.info((seat) => this.isConnected(room.id, seat))
  }

  // ───── WebSocket에 해당하는 부분 ─────

  connect(conn: Conn): Ctx {
    const ctx: Ctx = { conn, roomId: null, seat: -1, token: '' }
    this.ctxs.add(ctx)
    return ctx
  }

  disconnect(ctx: Ctx): void {
    this.ctxs.delete(ctx)
    const room = ctx.roomId ? this.rooms.get(ctx.roomId) : undefined
    if (room) this.broadcast(room, false) // 접속 표시만 갱신
  }

  private isConnected(roomId: string, seat: number): boolean {
    for (const c of this.ctxs) if (c.roomId === roomId && c.seat === seat) return true
    return false
  }

  /** 받은 메시지 처리. 오류는 보낸 사람에게만 돌려준다 */
  handle(ctx: Ctx, raw: string): void {
    try {
      const msg = JSON.parse(raw) as ClientMsg
      if (!msg || typeof msg.type !== 'string') throw new ServerError('잘못된 메시지입니다')
      this.dispatch(ctx, msg)
    } catch (e) {
      const message = e instanceof ServerError ? e.message : e instanceof SyntaxError ? '잘못된 메시지입니다' : '서버 오류'
      if (!(e instanceof ServerError) && !(e instanceof SyntaxError)) console.error(e)
      ctx.conn.send({ type: 'error', message })
    }
  }

  private dispatch(ctx: Ctx, msg: ClientMsg): void {
    if (msg.type === 'hello') {
      const room = this.rooms.get(String(msg.room).toUpperCase())
      const seat = room ? room.seatOf(String(msg.token)) : -1
      if (!room || seat < 0) throw new ServerError('방이나 자리를 찾을 수 없습니다 (내보내졌거나 방이 닫혔습니다)')
      ctx.roomId = room.id
      ctx.seat = seat
      ctx.token = msg.token
      this.broadcast(room)
      return
    }
    const room = ctx.roomId ? this.rooms.get(ctx.roomId) : undefined
    if (!room) throw new ServerError('먼저 방에 들어가야 합니다')
    // 로비에서 자리 번호가 바뀔 수 있으니 매번 토큰으로 다시 찾는다
    const seat = room.seatOf(ctx.token)
    if (seat < 0) throw new ServerError('자리를 잃었습니다')
    ctx.seat = seat

    switch (msg.type) {
      case 'setCiv':
        room.setCiv(seat, msg.civId)
        this.persistMeta(room)
        break
      case 'addAI':
        room.addAI(seat, msg.civId)
        this.persistMeta(room)
        break
      case 'removeSeat': {
        const target = room.seats[msg.seat]
        const kicked = [...this.ctxs].filter((c) => c.roomId === room.id && target && !target.ai && c.token === target.token)
        room.removeSeat(seat, msg.seat)
        this.persistMeta(room)
        for (const c of kicked) {
          c.conn.send({ type: 'closed', reason: '방장이 내보냈습니다' })
          c.roomId = null
          c.seat = -1
        }
        break
      }
      case 'leave':
        room.leave(seat)
        this.persistMeta(room)
        ctx.conn.send({ type: 'closed', reason: '방에서 나왔습니다' })
        ctx.roomId = null
        ctx.seat = -1
        break
      case 'start':
        room.start(seat)
        this.persistMeta(room)
        this.store.rewriteLog(room.id, room.log)
        break
      case 'action': {
        const before = room.log.length
        room.act(seat, msg.action as Action)
        this.store.appendLog(room.id, room.log.slice(before))
        this.persistMeta(room)
        break
      }
      case 'undoTurn':
        room.undoTurn(seat, Number(msg.steps))
        this.store.rewriteLog(room.id, room.log)
        this.persistMeta(room)
        break
      case 'undo':
        room.undo(seat)
        this.store.rewriteLog(room.id, room.log)
        this.persistMeta(room)
        break
      case 'closeRoom':
        if (!room.isHost(seat)) throw new ServerError('방장만 할 수 있습니다')
        this.closeRoom(room)
        return
      default:
        throw new ServerError('알 수 없는 메시지입니다')
    }
    this.broadcast(room)
  }

  private persistMeta(room: Room): void {
    room.meta.lastActive = this.now()
    this.store.saveMeta(room.meta)
  }

  /** 방을 폭파한다: 모든 접속을 끊고 저장된 기록을 지운다 */
  closeRoom(room: Room): void {
    this.rooms.delete(room.id)
    this.store.remove(room.id)
    for (const c of [...this.ctxs]) {
      if (c.roomId !== room.id) continue
      c.conn.send({ type: 'closed', reason: '방장이 방을 닫았습니다' })
      c.conn.close()
      this.ctxs.delete(c)
    }
  }

  /** 방의 모든 접속에 각자의 뷰를 보낸다. full=false면 방 정보만 */
  private broadcast(room: Room, full = true): void {
    const info = room.info((seat) => this.isConnected(room.id, seat))
    for (const c of this.ctxs) {
      if (c.roomId !== room.id) continue
      const seat = room.seatOf(c.token)
      if (seat < 0) continue
      c.conn.send({ type: 'room', room: info, you: { seat, host: room.isHost(seat) } })
      if (full && room.state) c.conn.send({ type: 'state', view: room.viewFor(seat)!, seq: room.log.length, undo: room.undoInfo(seat) })
    }
  }
}
