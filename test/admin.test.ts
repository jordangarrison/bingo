// @vitest-environment node
import { AdminResult, CreatedRoom } from '@bingo/domain'
import * as ConfigProvider from 'effect/ConfigProvider'
import { HttpRouter, HttpServer } from 'effect/http'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import { describe, expect, it, onTestFinished } from 'vitest'
import { unstable_dev as startWorker } from 'wrangler'

import { ServerConfigLayer } from '../apps/server/src/config'
import { BingoRoutes } from '../apps/server/src/routes'
import { SQLiteRoomsLayer } from '../apps/server/src/sqlite'

const setup = async (runtime: string, key: string = crypto.randomUUID()) => {
  const vars = {
    BINGO_DB_PATH: ':memory:',
    BINGO_ADMIN_KEY: key,
    BINGO_SESSION_SECRET: crypto.randomUUID(),
    BINGO_CALLER_PIN: crypto.randomUUID(),
    BINGO_INVITE_CODE: crypto.randomUUID(),
  }
  const start = async () => {
    if (runtime === 'Worker') {
      const worker = await startWorker('apps/server/src/worker.ts', {
        local: true,
        persist: false,
        port: 0,
        inspectorPort: 0,
        logLevel: 'error',
        assets: 'test/fixtures/app',
        vars,
        experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
      })
      onTestFinished(() => worker.stop())
      return (path: string, options: { method?: string; headers?: Record<string, string>; body?: string }) =>
        worker.fetch(path, options)
    }
    const config = ServerConfigLayer.pipe(Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(vars))))
    const app = HttpRouter.toWebHandler(
      BingoRoutes.pipe(Layer.provide([SQLiteRoomsLayer, HttpServer.layerServices]), Layer.provide(config)),
      { disableLogger: true }
    )
    onTestFinished(() => app.dispose())
    return (path: string, options: { method?: string; headers?: Record<string, string>; body?: string }) =>
      app.handler(new Request(`http://localhost${path}`, options))
  }
  const send = await start()
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    send(`/api/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
  const admin = (action: unknown, id = '') =>
    post(id ? `admin?room=${id}` : 'admin', action, { authorization: `Bearer ${key}` })
  const list = async () => {
    const response = await admin({ kind: 'list' })
    return Schema.decodeUnknownSync(AdminResult)(await response.json())
  }
  return { send, post, admin, list, vars }
}
describe.each(['SQLite', 'Worker'])('%s admin', (runtime) => {
  it('isolates access, manages rooms and invalidates old caller sessions', async () => {
    const { send, post, admin, list, vars } = await setup(runtime)
    const owner = await post('auth/caller', { pin: vars.BINGO_CALLER_PIN })
    const cookie = owner.headers.get('set-cookie')?.split(';')[0] ?? ''
    await expect(post('admin', { kind: 'list' }, { cookie })).resolves.toMatchObject({ status: 401 })
    await expect(admin({ kind: 'delete' })).resolves.toMatchObject({ status: 400 })
    const created = await admin({ kind: 'create' })
    expect(created.headers.get('cache-control')).toBe('no-store')
    const room = Schema.decodeUnknownSync(Schema.Struct({ created: CreatedRoom }))(await created.json()).created
    const id = room.roomId
    const login = (pin: string) => post(`auth/caller?room=${id}`, { pin })
    const previous = await login(room.callerPin)
    expect(previous.status).toBe(200)
    await expect(admin({ kind: 'rename', name: 'Table 1' }, id)).resolves.toMatchObject({ status: 200 })
    const before = await list()
    expect(before.rooms).toContainEqual(expect.objectContaining({ id, name: 'Table 1', calls: 0 }))
    const reset = await admin({ kind: 'reset' }, id)
    const { pin } = Schema.decodeUnknownSync(Schema.Struct({ pin: Schema.String }))(await reset.json())
    await expect(login(room.callerPin)).resolves.toMatchObject({ status: 401 })
    const status = await send(`/api/auth/status?room=${id}`, {
      headers: { cookie: previous.headers.get('set-cookie')?.split(';')[0] ?? '' },
    })
    await expect(status.json()).resolves.toMatchObject({ callerAuthenticated: false })
    await expect(login(pin)).resolves.toMatchObject({ status: 200 })
    await expect(admin({ kind: 'delete' }, id)).resolves.toMatchObject({ status: 200 })
    await expect(login(pin)).resolves.toMatchObject({ status: 404 })
    const after = await list()
    expect(after.rooms).toHaveLength(1)
  }, 15_000)

  it('revokes one unused host link without exposing the token in the directory', async () => {
    const { admin, list, post } = await setup(runtime)
    const response = await admin({ kind: 'issue' })
    const issued = await response.json()
    const data = await list()
    expect(data.links).toHaveLength(1)
    expect(JSON.stringify(data)).not.toContain(
      Schema.decodeUnknownSync(Schema.Struct({ token: Schema.String }))(issued).token
    )
    await expect(admin({ kind: 'revoke', digest: data.links?.[0]?.digest })).resolves.toMatchObject({ status: 200 })
    await expect(post('host-links/redeem', issued)).resolves.toMatchObject({ status: 410 })
    const after = await list()
    expect(after.links).toHaveLength(0)
  }, 15_000)
})

describe('Admin entry', () => {
  it('serves the app at the dashboard path', async () => {
    const { send } = await setup('Worker')
    await expect(send('/admin', {})).resolves.toMatchObject({ status: 200 })
  }, 15_000)

  it('disables the dashboard without a strong key', async () => {
    const { admin } = await setup('SQLite', '')
    await expect(admin({ kind: 'list' })).resolves.toMatchObject({ status: 503 })
  })
})
