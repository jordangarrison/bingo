// @vitest-environment node
import { CreatedRoom, initialCardMarks } from '@bingo/domain'
import * as Schema from 'effect/Schema'
import { describe, expect, it, onTestFinished } from 'vitest'
import { unstable_dev as startWorker } from 'wrangler'

describe('Worker invites', () => {
  it('returns the room redirect and viewer cookie to the browser before serving the app', async () => {
    const invite = crypto.randomUUID()
    const pin = crypto.randomUUID()
    const worker = await startWorker('apps/server/src/worker.ts', {
      local: true,
      persist: false,
      port: 0,
      inspectorPort: 0,
      logLevel: 'error',
      assets: 'test/fixtures/app',
      vars: {
        BINGO_CALLER_PIN: pin,
        BINGO_SESSION_SECRET: crypto.randomUUID(),
        BINGO_INVITE_CODE: invite,
      },
      experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
    })
    onTestFinished(() => worker.stop())
    const navigate = (path: string) =>
      worker.fetch(path, { redirect: 'manual', headers: { 'Sec-Fetch-Mode': 'navigate' } })
    const joined = await navigate(`/?join=${invite}`)
    expect(joined.status).toBe(302)
    expect(joined.headers.get('location')).toBe('/')
    expect(joined.headers.get('set-cookie')).toContain('bingo_viewer=')
    const page = await navigate('/')
    expect(page.status).toBe(200)
    await expect(page.text()).resolves.toContain('Bingo')
    const login = await worker.fetch('/api/auth/caller', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pin }),
    })
    const issued = await worker.fetch('/api/host-links', {
      method: 'POST',
      headers: { cookie: login.headers.get('set-cookie')?.split(';')[0] ?? '' },
    })
    expect(issued.status).toBe(200)
    const body = await issued.text()
    const redeem = () =>
      worker.fetch('/api/host-links/redeem', { method: 'POST', headers: { 'content-type': 'application/json' }, body })
    const hosted = await redeem()
    expect(hosted.status).toBe(200)
    await expect(redeem()).resolves.toMatchObject({ status: 410 })
    const guestRoom = Schema.decodeUnknownSync(CreatedRoom)(await hosted.json())
    const guestCookie = hosted.headers.get('set-cookie')?.split(';')[0] ?? ''
    await expect(
      worker.fetch(`/api/rooms?room=${guestRoom.roomId}`, { method: 'POST', headers: { cookie: guestCookie } })
    ).resolves.toMatchObject({ status: 403 })
    const created = await worker.fetch('/api/rooms', {
      method: 'POST',
      headers: { cookie: login.headers.get('set-cookie')?.split(';')[0] ?? '' },
    })
    const room = Schema.decodeUnknownSync(CreatedRoom)(await created.json())
    const link = await navigate(`/?source=text&join=${room.inviteCode}`)
    expect(link.status).toBe(302)
    expect(link.headers.get('location')).toBe(`/?room=${room.roomId}`)
    const cookie = link.headers.get('set-cookie')?.split(';')[0] ?? ''
    const status = await worker.fetch(`/api/auth/status?room=${room.roomId}`, { headers: { cookie } })
    await expect(status.json()).resolves.toMatchObject({ viewerAuthenticated: true, callerAuthenticated: false })
    const family = await worker.fetch('/api/auth/status', { headers: { cookie } })
    await expect(family.json()).resolves.toMatchObject({ viewerAuthenticated: false })

    const caller = created.headers.get('set-cookie')?.split(';')[0] ?? ''
    const rpc = async (session: string, tag: string, payload: unknown) => {
      const response = await worker.fetch(`/api/rpc?room=${room.roomId}`, {
        method: 'POST',
        headers: { cookie: session, 'content-type': 'application/json' },
        body: JSON.stringify([{ _tag: 'Request', id: '0', tag, payload, headers: [] }]),
      })
      return response.json()
    }
    const game = { calledNumbers: [27], patternId: 'tree', customPatternMask: initialCardMarks() }
    await rpc(caller, 'saveGame', { game })
    await expect(rpc(cookie, 'renameRoom', { name: 'Viewer' })).resolves.toMatchObject([
      { exit: { cause: [{ error: 'CallerRequired' }] } },
    ])
    await expect(rpc(caller, 'renameRoom', { name: '  Snow Day  ' })).resolves.toMatchObject([
      { exit: { value: { ...game, roomName: 'Snow Day', revision: 2 } } },
    ])
    await rpc(caller, 'saveGame', { game: { ...game, roomName: 'Stale', calledNumbers: [27, 33] } })
    await expect(rpc(cookie, 'readGame', null)).resolves.toMatchObject([
      { exit: { value: { roomName: 'Snow Day', calledNumbers: [27, 33], revision: 3 } } },
    ])

    const invalid = await navigate('/?join=invalid')
    expect(invalid.status).toBe(302)
    expect(invalid.headers.get('location')).toBe('/')
    expect(invalid.headers.has('set-cookie')).toBe(false)
  }, 15_000)
})
