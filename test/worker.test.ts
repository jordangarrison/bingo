// @vitest-environment node
import { describe, expect, it, onTestFinished } from 'vitest'
import { unstable_dev as startWorker } from 'wrangler'

describe('Worker invites', () => {
  it('returns the room redirect and viewer cookie to the browser before serving the app', async () => {
    const invite = crypto.randomUUID()
    const worker = await startWorker('apps/server/src/worker.ts', {
      local: true,
      persist: false,
      port: 0,
      inspectorPort: 0,
      logLevel: 'error',
      assets: 'test/fixtures/app',
      vars: {
        BINGO_CALLER_PIN: crypto.randomUUID(),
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
    const invalid = await navigate('/?join=invalid')
    expect(invalid.status).toBe(302)
    expect(invalid.headers.get('location')).toBe('/')
    expect(invalid.headers.has('set-cookie')).toBe(false)
  }, 15_000)
})
