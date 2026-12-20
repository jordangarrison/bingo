import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import { BrowserHost } from 'effect/ui/html'
import { describe, expect, it } from 'vitest'

import { Bingo } from '../apps/web/src/bingo'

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
})
