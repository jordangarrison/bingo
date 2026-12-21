import { initialCardMarks } from '@bingo/domain'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import { BrowserHost } from 'effect/ui/html'
import { describe, expect, it, vi } from 'vitest'

import { Bingo } from '../apps/web/src/bingo'
import { Message } from '../apps/web/src/message'
import { inviteQrSource } from '../apps/web/src/view/invite-qr'

describe('Effect UI', () => {
  it('waits for confirmation before exchanging a host link for the caller details', async ({ onTestFinished }) => {
    const token = crypto.randomUUID()
    const room = { roomId: 'example', inviteCode: 'test', callerPin: crypto.randomUUID(), singleRoom: true }
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(room))
    window.history.replaceState(null, '', `/#host=${token}`)
    const root = document.createElement('div')
    document.body.append(root)
    onTestFinished(() => {
      fetchMock.mockRestore()
      window.history.replaceState(null, '', '/')
      root.remove()
    })
    const program = Effect.gen(function* host() {
      yield* BrowserHost.mountEffect(
        Bingo,
        {
          maybePrefs: Option.none(),
          maybeGame: Option.none(),
          initialPrintBaseSeed: 1234,
          authStatus: { callerAuthenticated: false, viewerAuthenticated: false, inviteRequired: true },
        },
        root
      )
      expect(root.textContent).toContain('Create my room')
      expect(fetchMock).not.toHaveBeenCalled()
      root.querySelector('button')?.click()
      yield* Effect.tryPromise(() => expect.poll(() => root.querySelector('figure img')).not.toBeNull())
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/host-links/redeem',
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ token }) })
      )
      expect(window.location.hash).toBe('')
      expect(window.location.search).toBe('?room=example')
      expect(root.querySelector('a[target]')?.getAttribute('href')).toBe('/?room=example&view=caller')
      expect(root.textContent).toContain(room.callerPin)
    })
    // oxlint-disable-next-line no-restricted-properties -- Run the mounted UI in a scoped test.
    await Effect.runPromise(Effect.scoped(program))
  })

  it.each([true, false])('shows the name and limits editing to callers (caller=%s)', async (callerAuthenticated) => {
    const root = document.createElement('div')
    document.body.append(root)
    const program = Effect.gen(function* viewRoom() {
      yield* BrowserHost.mountEffect(
        Bingo,
        {
          maybePrefs: Option.none(),
          maybeGame: Option.some({
            roomName: 'Snow Day',
            calledNumbers: [],
            patternId: 'tree' as const,
            customPatternMask: initialCardMarks(),
          }),
          initialPrintBaseSeed: 1234,
          authStatus: { callerAuthenticated, viewerAuthenticated: true, inviteRequired: false },
        },
        root
      )
      expect(root.querySelector('.room-name')?.textContent?.trim()).toBe('Snow Day')
      root.querySelector<HTMLButtonElement>('nav button:nth-child(3)')?.click()
      yield* Effect.tryPromise(() => expect.poll(() => root.textContent).toContain('Playing in Snow Day'))
      expect(root.textContent?.includes('Save name')).toBe(callerAuthenticated)
      root.querySelector<HTMLButtonElement>('nav button:last-child')?.click()
      yield* Effect.tryPromise(() =>
        expect.poll(() => root.querySelector('.print-card span')?.textContent).toBe('Snow Day')
      )
    })
    // oxlint-disable-next-line no-restricted-properties -- Run the mounted UI in a scoped test.
    await Effect.runPromise(Effect.scoped(program).pipe(Effect.ensuring(Effect.sync(() => root.remove()))))
  })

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
      expect(root.querySelector('h1')?.textContent).toBe('Bingo')
      expect(root.textContent).toContain('Waiting for the first call')
      root.querySelector<HTMLButtonElement>('nav button:nth-child(2)')?.click()
      yield* Effect.tryPromise(() => expect.poll(() => root.textContent).toContain('Christmas Tree'))
      expect(root.textContent).toContain('Wrapped Gift')
      expect(root.textContent).toContain('Snowflake')
      expect(root.textContent).toContain('Candy Cane')
      expect(root.textContent).toContain('Star')
      root.querySelector<HTMLButtonElement>('nav button:last-child')?.click()
      yield* Effect.tryPromise(() => expect.poll(() => root.querySelectorAll('.print-card').length).toBe(4))
      expect(root.querySelector('.print-card span')?.textContent).toBe('Bingo')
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

  it('shows a read-only TV board, follows live updates and returns to the filtered board', async () => {
    const root = document.createElement('div')
    document.body.append(root)
    const program = Effect.gen(function* exerciseTv() {
      const app = yield* BrowserHost.mountEffect(
        Bingo,
        {
          maybePrefs: Option.some({
            theme: 'snow' as const,
            voiceEnabled: false,
            showCalledOnly: true,
            printBaseSeed: 1234,
            printCount: 4 as const,
          }),
          maybeGame: Option.none(),
          initialPrintBaseSeed: 1234,
          authStatus: { callerAuthenticated: true, viewerAuthenticated: true, inviteRequired: true },
        },
        root
      )
      const room = { roomId: crypto.randomUUID(), inviteCode: crypto.randomUUID(), callerPin: crypto.randomUUID() }
      app.send(Message.RoomCreated({ room }))
      root.querySelector<HTMLButtonElement>('main button')?.click()
      yield* Effect.tryPromise(() => expect.poll(() => root.textContent).toContain('Exit TV mode'))
      expect(root.textContent).toContain('Waiting for the first call')
      expect(root.querySelectorAll('button')).toHaveLength(1)
      expect(root.querySelector('nav, input, a')).toBeNull()
      expect(root.innerHTML).not.toContain(room.inviteCode)
      expect(root.innerHTML).not.toContain(room.callerPin)
      expect(root.querySelectorAll('.tv-board [aria-label]')).toHaveLength(75)
      app.send(
        Message.ReceivedSyncedGame({
          game: {
            roomName: 'Christmas Eve',
            calledNumbers: [2, 75],
            patternId: 'custom',
            customPatternMask: Array.from({ length: 25 }, (_, index) => index === 0),
          },
        })
      )
      yield* Effect.tryPromise(() => expect.poll(() => root.textContent).toContain('Last called: O-75'))
      expect(root.querySelector('.tv-mode h1')?.textContent).toBe('Christmas Eve')
      expect(root.textContent).toContain('B-2')
      expect(root.textContent).toContain('Custom pattern')
      expect(root.querySelector('.pattern-grid span')?.classList.contains('theme-letter-badge')).toBe(true)
      expect(root.querySelector('.theme-latest')?.textContent).toBe('75')
      root.querySelector('button')?.click()
      yield* Effect.tryPromise(() => expect.poll(() => root.textContent).toContain('Called only'))
      expect(root.querySelector('[aria-label="B 1"]')).toBeNull()
      expect(root.querySelector('[aria-label="O 75 called"]')).not.toBeNull()
      app.send(
        Message.SucceededAuth({
          status: { callerAuthenticated: false, viewerAuthenticated: false, inviteRequired: true },
        })
      )
      app.send(Message.SelectedTab({ tab: 'tv' }))
      yield* Effect.tryPromise(() => expect.poll(() => root.textContent).toContain('Join a room'))
      expect(root.querySelector('.tv-mode')).toBeNull()
      expect(root.textContent).not.toContain('O-75')
    })
    // oxlint-disable-next-line no-restricted-properties -- Run the mounted UI in a scoped test.
    await Effect.runPromise(Effect.scoped(program).pipe(Effect.ensuring(Effect.sync(() => root.remove()))))
  })
})
