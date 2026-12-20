import { SharedGameState } from '@bingo/domain'
import type { DurableObjectState, DurableObjectNamespace, Fetcher } from '@cloudflare/workers-types'
import * as ConfigProvider from 'effect/ConfigProvider'
import * as Effect from 'effect/Effect'
import { HttpRouter, HttpServer } from 'effect/http'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'

import { AuthService } from './auth'
import { ServerConfig } from './config'
import { BingoRoutes } from './routes'
import { defaultGameState, GameStore, sanitizeGameState } from './store'

interface Env {
  ROOM: DurableObjectNamespace
  ASSETS: Fetcher
  BINGO_CALLER_PIN: string
  BINGO_SESSION_SECRET: string
  BINGO_INVITE_CODE?: string
}

export class BingoRoom {
  private readonly app
  constructor(ctx: DurableObjectState, env: Env) {
    const { kv } = ctx.storage
    const read = Effect.sync(() => Schema.decodeUnknownSync(SharedGameState)(kv.get('game') ?? defaultGameState()))
    const store = Layer.effect(
      GameStore,
      GameStore.make(read, (game) =>
        Effect.sync(() => {
          const clean = sanitizeGameState(game)
          kv.put('game', clean)
          return clean
        })
      )
    )
    const config = ServerConfig.layer.pipe(Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env))))
    this.app = HttpRouter.toWebHandler(
      BingoRoutes.pipe(Layer.provide([store, AuthService.layer.pipe(Layer.provide(config)), HttpServer.layerServices])),
      { disableLogger: true }
    )
  }
  fetch(request: Request): Promise<Response> {
    return this.app.handler(request)
  }
}

export default {
  fetch(request: Request, env: Env): Promise<Awaited<ReturnType<Fetcher['fetch']>>> | Response {
    const url = new URL(request.url)
    if (url.pathname === '/' && url.searchParams.has('join')) {
      url.pathname = '/api/join'
    }
    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request.url)
    }
    if (!env.BINGO_CALLER_PIN?.trim() || !env.BINGO_SESSION_SECRET?.trim()) {
      return new Response('Missing room configuration', { status: 503 })
    }
    const headers = new Headers(request.headers)
    headers.set('x-forwarded-for', headers.get('cf-connecting-ip') ?? 'local')
    headers.set('x-forwarded-proto', url.protocol.slice(0, -1))
    return env.ROOM.getByName('arrington').fetch(url.href, { method: request.method, headers, body: request.body })
  },
}
