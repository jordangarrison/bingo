import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import { BrowserHost } from 'effect/ui/html'
import { describe, expect, it, vi } from 'vitest'

import { Bingo } from '../apps/web/src/bingo'
import { inviteQrSource } from '../apps/web/src/view/invite-qr'

describe('Effect UI', () => {
  it('mounts the live board, switches to caller controls and renders printable cards', async () => {
    const root = document.createElement('div')
    document.body.append(root)
    const program = Effect.gen(function* exerciseBoard() {
      yield* BrowserHost.mountEffect(
        Bingo,
        {
          maybePrefs: Option.none(),
          maybeGame: Option.none(),
          initialPrintBaseSeed: 1234,
          authStatus: { callerAuthenticated: true, viewerAuthenticated: true, inviteRequired: false },
        },
        root
      )
      expect(root.textContent).toContain('Christmas Bingo')
      expect(root.textContent).toContain('Waiting for the first call')
      root.querySelector<HTMLButtonElement>('nav button:nth-child(2)')?.click()
      yield* Effect.tryPromise(() => expect.poll(() => root.textContent).toContain('Christmas Tree'))
      expect(root.textContent).toContain('Wrapped Gift')
      expect(root.textContent).toContain('Snowflake')
      expect(root.textContent).toContain('Candy Cane')
      expect(root.textContent).toContain('Star')
      root.querySelector<HTMLButtonElement>('nav button:last-child')?.click()
      yield* Effect.tryPromise(() => expect.poll(() => root.querySelectorAll('.print-card').length).toBe(4))
    })
    // oxlint-disable-next-line no-restricted-properties -- Run the mounted UI in a scoped test.
    await Effect.runPromise(Effect.scoped(program).pipe(Effect.ensuring(Effect.sync(() => root.remove()))))
  })

  it('offers a downloadable player QR code until the caller hides the new room', async ({ onTestFinished }) => {
    const room = { roomId: 'new-room', inviteCode: 'A+B&C', callerPin: '987654' }
    const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(room))
    onTestFinished(() => {
      request.mockRestore()
    })
    const root = document.createElement('div')
    document.body.append(root)
    onTestFinished(() => root.remove())
    const button = (label: string) => [...root.querySelectorAll('button')].find((item) => item.textContent === label)
    const program = Effect.gen(function* createRoom() {
      yield* BrowserHost.mountEffect(
        Bingo,
        {
          maybePrefs: Option.none(),
          maybeGame: Option.none(),
          initialPrintBaseSeed: 1234,
          authStatus: { callerAuthenticated: true, viewerAuthenticated: true, inviteRequired: false },
        },
        root
      )
      button('Rooms')?.click()
      yield* Effect.tryPromise(() => expect.poll(() => button('Create room')).toBeDefined())
      expect(root.querySelector('figure img')).toBeNull()
      button('Create room')?.click()
      yield* Effect.tryPromise(() => expect.poll(() => root.querySelector('figure img')).not.toBeNull())
      const src = inviteQrSource(`${window.location.origin}/?join=A%2BB%26C`)
      expect(src).toMatch(/^data:image\/svg\+xml,/u)
      expect(root.querySelector('figure img')?.getAttribute('src')).toBe(src)
      expect(root.querySelector('a[download]')?.getAttribute('href')).toBe(src)
      expect(root.querySelector('details')?.open).toBe(false)
      button('I saved the codes. Hide them.')?.click()
      yield* Effect.tryPromise(() => expect.poll(() => root.querySelector('figure img')).toBeNull())
    })
    // oxlint-disable-next-line no-restricted-properties -- Run the mounted UI in a scoped test.
    await Effect.runPromise(Effect.scoped(program))
  })
})
