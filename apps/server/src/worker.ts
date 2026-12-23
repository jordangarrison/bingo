import { RoomSummary, CreatedRoom, SharedGameState } from '@bingo/domain'
import type { DurableObjectState, DurableObjectNamespace, Fetcher } from '@cloudflare/workers-types'
import * as ConfigProvider from 'effect/ConfigProvider'
import * as Effect from 'effect/Effect'
import { HttpRouter, HttpServer } from 'effect/http'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import { AuthService } from './auth'
import { ServerConfigLayer } from './config'
import { hostLinks } from './host-links'
import { Rooms, invitedRoom, requestedRoom } from './rooms'
import { RoomCreationFailed } from './rooms.errors'
import { BingoRoutes, InviteBody } from './routes'
import { defaultGameState, GameStore, sanitizeGameState } from './store'

interface Env {
  ROOM: DurableObjectNamespace
  ASSETS: Fetcher
  BINGO_ADMIN_KEY?: string
  BINGO_CALLER_PIN: string
  BINGO_SESSION_SECRET: string
  BINGO_INVITE_CODE?: string
}

const familyName = 'arrington'
const initialize = Effect.fn('bingo.rooms.initialize')(function* initialize(env: Env, room: CreatedRoom) {
  const response = yield* Effect.tryPromise({
    try: () =>
      env.ROOM.getByName(room.roomId).fetch('https://room/initialize', {
        method: 'POST',
        body: JSON.stringify(room),
      }),
    catch: () => new RoomCreationFailed(),
  })
  if (!response.ok) {
    return yield* Effect.fail(new RoomCreationFailed())
  }
})

export class BingoRoom {
  private app: undefined | ReturnType<BingoRoom['makeApp']>
  private readonly ctx: DurableObjectState
  private readonly env: Env
  constructor(ctx: DurableObjectState, env: Env) {
    this.ctx = ctx
    this.env = env
  }
  private directory(id: string, add: boolean) {
    const key = `room:${id}`
    if (add) {
      this.ctx.storage.kv.put(key, true)
    } else {
      this.ctx.storage.kv.delete(key)
    }
  }
  private async register(id: string, add: boolean) {
    const response = await this.env.ROOM.getByName(familyName).fetch(`https://room/directory/${id}`, {
      method: add ? 'PUT' : 'DELETE',
    })
    if (!response.ok) {
      throw new Error('Directory unavailable')
    }
  }
  private async registerLegacy(id: string) {
    await this.register(id, true)
    this.ctx.storage.kv.put('registered', true)
  }
  private summary(id: string) {
    const { kv } = this.ctx.storage
    const game = kv.get<SharedGameState>('game') ?? defaultGameState()
    return {
      id,
      name: game.roomName ?? '',
      calls: game.calledNumbers.length,
      pattern: game.patternId,
      updated: kv.get<number>('updated') ?? 0,
    }
  }
  private makeApp() {
    const { ctx, env } = this
    const { kv } = ctx.storage
    const read = () => {
      const game = Schema.decodeUnknownSync(SharedGameState)(kv.get('game') ?? defaultGameState())
      return { ...game, revision: game.revision ?? 0 }
    }
    const rooms = Layer.effect(
      Rooms,
      Effect.gen({ self: this }, function* loadRoom() {
        const credentials = kv.get<CreatedRoom>('credentials')
        const family = ctx.id.equals(env.ROOM.idFromName(familyName))
        const auth = yield* AuthService.forRoom(credentials, () => kv.get<string>('pin'))
        const store = yield* GameStore.make(Effect.sync(read), (change) =>
          Effect.sync(() => {
            const current = read()
            const revision = current.revision + 1
            const clean =
              'name' in change
                ? { ...current, roomName: change.name, revision }
                : sanitizeGameState({
                    ...change.game,
                    roomName: current.roomName,
                    calledNumbers: change.patternOnly ? current.calledNumbers : change.game.calledNumbers,
                    revision,
                  })
            if (!family && !kv.get('credentials')) {
              return current
            }
            kv.put('game', clean)
            kv.put('updated', Date.now())
            return clean
          })
        )
        const id = family ? '' : credentials?.roomId
        return {
          hostLinks: hostLinks((sql, ...args) => ctx.storage.sql.exec(sql, ...args).toArray()),
          list: Effect.gen({ self: this }, function* listRooms() {
            const ids = [...kv.list({ prefix: 'room:' })].map(([key]) => key)
            const summaries = yield* Effect.forEach(
              ids,
              (key) =>
                Effect.tryPromise({
                  try: async () => {
                    const response = await env.ROOM.getByName(key.slice(5)).fetch('https://room/summary')
                    if (response.status === 404) {
                      kv.delete(key)
                      return []
                    }
                    return [Schema.decodeUnknownSync(RoomSummary)(await response.json())]
                  },
                  catch: () => new RoomCreationFailed(),
                }),
              { concurrency: 4 }
            )
            return [this.summary(''), ...summaries.flat()]
          }),
          resetPin: (_id: string, pin: string) =>
            Effect.sync(() => {
              kv.put('pin', pin)
            }),
          remove: (roomId: string) =>
            Effect.tryPromise({
              try: async () => {
                kv.delete('credentials')
                kv.delete('game')
                kv.delete('pin')
                kv.delete('updated')
                kv.delete('registered')
                this.app = undefined
                await this.register(roomId, false)
              },
              catch: () => new RoomCreationFailed(),
            }),
          find: (roomId: string) =>
            Effect.succeed(
              roomId === id ? Option.some({ auth, store, singleRoom: credentials?.singleRoom }) : Option.none()
            ),
          create: (room: CreatedRoom) =>
            initialize(env, room).pipe(
              Effect.flatMap(() =>
                family
                  ? Effect.sync(() => this.directory(room.roomId, true))
                  : Effect.tryPromise({
                      try: () => this.register(room.roomId, true),
                      catch: () => new RoomCreationFailed(),
                    })
              )
            ),
        }
      })
    )
    const config = ServerConfigLayer.pipe(Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env))))
    return HttpRouter.toWebHandler(
      BingoRoutes.pipe(Layer.provide([rooms, HttpServer.layerServices]), Layer.provide(config)),
      { disableLogger: true }
    )
  }
  async fetch(request: Request): Promise<Response> {
    // Only object-to-object calls can reach this path. The public Worker forwards /api/ only.
    const path = new URL(request.url).pathname
    const { kv } = this.ctx.storage
    if (path.startsWith('/directory/') && this.ctx.id.equals(this.env.ROOM.idFromName(familyName))) {
      this.directory(path.slice(11), request.method === 'PUT')
      return new Response(null, { status: 204 })
    }
    const existing = kv.get<CreatedRoom>('credentials')
    if (path === '/summary') {
      return existing ? Response.json(this.summary(existing.roomId)) : new Response(null, { status: 404 })
    }
    if (path === '/initialize') {
      const room = Schema.decodeUnknownSync(CreatedRoom)(await request.json())

      if (!this.ctx.id.equals(this.env.ROOM.idFromName(room.roomId)) || kv.get('credentials')) {
        return new Response(null, { status: 409 })
      }
      kv.put('credentials', room)
      kv.put('updated', Date.now())
      kv.put('registered', true)
      this.app = undefined
      return new Response(null, { status: 204 })
    }
    if (existing && !kv.get('registered')) {
      this.ctx.waitUntil(this.registerLegacy(existing.roomId))
    }
    this.app ??= this.makeApp()
    return this.app.handler(request)
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Awaited<ReturnType<Fetcher['fetch']>> | Response> {
    const url = new URL(request.url)
    if (url.pathname === '/' && url.searchParams.has('join')) {
      url.pathname = '/api/join'
    }
    if (url.pathname === '/admin' || url.pathname === '/admin/') {
      return env.ASSETS.fetch(new URL('/', url).href)
    }
    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request.url)
    }
    if (!env.BINGO_CALLER_PIN?.trim() || !env.BINGO_SESSION_SECRET?.trim()) {
      return new Response('Missing room configuration', { status: 503 })
    }
    let roomId = requestedRoom(url)
    if (roomId === undefined) {
      return Response.json({ error: 'Invalid room' }, { status: 400 })
    }
    const path = url.pathname.replace(/\/$/u, '')
    if (path === '/api/join') {
      roomId = invitedRoom(url.searchParams.get('join') ?? '', env.BINGO_INVITE_CODE?.trim())
    }
    if (path === '/api/auth/join' && request.method === 'POST') {
      const body = Schema.decodeUnknownOption(InviteBody)(
        await request
          .clone()
          .json()
          .catch(() => null)
      )
      if (Option.isNone(body)) {
        return Response.json({ error: 'Invalid request' }, { status: 400 })
      }
      roomId = invitedRoom(body.value.code, env.BINGO_INVITE_CODE?.trim())
    }
    const headers = new Headers(request.headers)
    headers.set('x-forwarded-for', headers.get('cf-connecting-ip') ?? 'local')
    headers.set('x-forwarded-proto', url.protocol.slice(0, -1))
    return env.ROOM.getByName(roomId || familyName).fetch(url.href, {
      // Following a join redirect here sends / back to the API-only room and loses the viewer cookie.
      redirect: 'manual',
      method: request.method,
      headers,
      body: request.body,
    })
  },
}
