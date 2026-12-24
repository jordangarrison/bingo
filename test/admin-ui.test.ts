import * as Effect from 'effect/Effect'
import { BrowserHost } from 'effect/ui/html'
import { describe, expect, it, vi } from 'vitest'

import { Admin } from '../apps/web/src/admin'

describe('Admin dashboard', () => {
  it('signs in separately, confirms before deletion and clears the key on sign out', async ({ onTestFinished }) => {
    const id = crypto.randomUUID()
    const key = crypto.randomUUID()
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json({ rooms: [{ id, name: 'Kitchen', pattern: 'tree', calls: 4, updated: 0 }], links: [] })
      )
    const root = document.createElement('div')
    document.body.append(root)
    onTestFinished(() => {
      fetchMock.mockRestore()
      root.remove()
    })
    const button = (name: string) => [...root.querySelectorAll('button')].find((item) => item.textContent === name)
    const program = Effect.gen(function* dashboard() {
      yield* BrowserHost.mountEffect(Admin, {}, root)
      const input = root.querySelector('input')
      if (!input) {
        return yield* Effect.fail('Missing sign in')
      }
      input.value = key
      input.dispatchEvent(new Event('input', { bubbles: true }))
      yield* Effect.tryPromise(() => expect.poll(() => button('Sign in')?.disabled).toBe(false))
      button('Sign in')?.click()
      yield* Effect.tryPromise(() => expect.poll(() => root.textContent).toContain('Kitchen'))
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/admin',
        expect.objectContaining({ headers: expect.objectContaining({ Authorization: `Bearer ${key}` }) })
      )
      button('Delete')?.click()
      yield* Effect.tryPromise(() => expect.poll(() => root.textContent).toContain('Confirm deletion'))
      expect(fetchMock).toHaveBeenCalledOnce()
      button('Sign out')?.click()
      yield* Effect.tryPromise(() => expect.poll(() => root.querySelector('input')?.value).toBe(''))
      expect(root.textContent).not.toContain('Kitchen')
    })
    // oxlint-disable-next-line no-restricted-properties -- Run the mounted Effect UI in a scoped test.
    await Effect.runPromise(Effect.scoped(program))
  })
})
