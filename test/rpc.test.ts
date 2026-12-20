// @vitest-environment node
import { CreatedRoom } from '@bingo/domain'
import * as ConfigProvider from 'effect/ConfigProvider'
import * as Effect from 'effect/Effect'
import { FetchHttpClient, HttpRouter, HttpServer } from 'effect/http'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import { describe, expect, it } from 'vitest'

import { ServerConfigLayer } from '../apps/server/src/config'
import { BingoRoutes } from '../apps/server/src/routes'
import { SQLiteRoomsLayer } from '../apps/server/src/sqlite'
import { defaultGameState } from '../apps/server/src/store'
import { gameClient } from '../apps/web/src/rpc'

describe('game RPC', () => {
  it('checks the request cookie and shares Christmas rounds with viewers', async () => {
    const pin = crypto.randomUUID()
    const config = ServerConfigLayer.pipe(
      Layer.provide(
        ConfigProvider.layer(ConfigProvider.fromUnknown({ BINGO_DB_PATH: ':memory:', BINGO_CALLER_PIN: pin }))
      )
    )
    const app = HttpRouter.toWebHandler(
      BingoRoutes.pipe(Layer.provide([SQLiteRoomsLayer, HttpServer.layerServices]), Layer.provide(config)),
      { disableLogger: true }
    )
    const session = { cookie: '' }
    const transport: typeof fetch = (input, init) => {
      const request = new Request(input, init)
      request.headers.set('cookie', session.cookie)
      return app.handler(request)
    }
    const game = { ...defaultGameState(), patternId: 'tree' as const, calledNumbers: [2, 19] }
    const program = Effect.gen(function* verifyRpc() {
      const connect = gameClient('http://localhost/api/rpc')
      const client = yield* connect
      const denied = yield* Effect.flip(client.saveGame({ game }))
      expect(denied).toBe('CallerRequired')
      const login = yield* Effect.tryPromise(() =>
        app.handler(
          new Request('http://localhost/api/auth/caller', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ pin }),
          })
        )
      )
      const cookie = login.headers.get('set-cookie')?.split(';')[0] ?? ''
      expect(login.status).toBe(200)
      expect(cookie.length).toBeGreaterThan(0)
      session.cookie = cookie
      const saved = yield* client.saveGame({ game })
      const created = yield* Effect.tryPromise(() =>
        app.handler(new Request('http://localhost/api/rooms', { method: 'POST', headers: { cookie } }))
      )
      const room = yield* Schema.decodeUnknownEffect(CreatedRoom)(yield* Effect.tryPromise(() => created.json()))
      session.cookie = created.headers.get('set-cookie')?.split(';')[0] ?? ''
      const other = yield* gameClient('http://localhost/api/rpc', room.roomId)
      expect((yield* other.readGame()).calledNumbers).toEqual([])
      yield* other.saveGame({ game: { ...game, calledNumbers: [7] } })
      expect((yield* other.readGame()).calledNumbers).toEqual([7])
      for (const patternId of ['snowflake', 'candy-cane', 'star'] as const) {
        yield* other.saveGame({ game: { ...game, patternId }, patternOnly: true })
        expect(yield* other.readGame()).toMatchObject({ patternId, calledNumbers: [7] })
      }
      session.cookie = ''
      expect(saved).toEqual({ ...game, revision: 1 })
      expect(yield* client.readGame()).toEqual(saved)
    })
    // oxlint-disable-next-line no-restricted-properties -- Run the client and close the test database.
    await Effect.runPromise(
      Effect.scoped(program).pipe(
        Effect.provideService(FetchHttpClient.Fetch, transport),
        Effect.ensuring(Effect.tryPromise(() => app.dispose()).pipe(Effect.orDie))
      )
    )
  })
})
