// @vitest-environment node
import { CreatedRoom } from '@bingo/domain'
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

    const invalid = await navigate('/?join=invalid')
    expect(invalid.status).toBe(302)
    expect(invalid.headers.get('location')).toBe('/')
    expect(invalid.headers.has('set-cookie')).toBe(false)
  }, 15_000)
})
