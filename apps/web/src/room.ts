import { CreatedRoom } from '@bingo/domain'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import { Command } from 'effect/ui'

import { Message } from './message'

// Each tab keeps its room in the URL. A cookie or a preference here would switch every open board.
export const currentRoom = (): string =>
  typeof window === 'undefined' ? '' : (new URLSearchParams(window.location.search).get('room') ?? '')

export const roomUrl = (path: string, roomId = currentRoom()): string =>
  roomId === '' ? path : `${path}?room=${encodeURIComponent(roomId)}`

export const inviteUrl = (code: string): string =>
  new URL(`/?join=${encodeURIComponent(code)}`, window.location.origin).href

export const CreateRoom = Command.make('CreateRoom', { args: { token: Schema.NullOr(Schema.String) } }, ({ token }) =>
  Effect.gen(function* createRoom() {
    const response = yield* Effect.tryPromise(() =>
      token === null
        ? fetch(roomUrl('/api/rooms'), { method: 'POST' })
        : fetch('/api/host-links/redeem', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ token }),
          })
    )
    if (response.status === 410 || response.status === 400) {
      return Message.RoomCreationFailed({
        reason: 'This host link is invalid, expired or already used. Ask for a new link.',
      })
    }
    if (response.status === 401) {
      return Message.RejectedCallerWrite()
    }
    if (!response.ok) {
      return Message.RoomCreationFailed({
        reason:
          response.status === 429 ? 'Too many rooms created. Try again later.' : 'Could not create a room. Try again.',
      })
    }
    const data = yield* Effect.tryPromise(() => response.json())
    const room = yield* Schema.decodeUnknownEffect(CreatedRoom)(data)
    if (token !== null) {
      yield* Effect.try(() => window.history.replaceState(null, '', roomUrl('/', room.roomId))).pipe(Effect.ignore)
    }
    return Message.RoomCreated({ room })
  }).pipe(
    Effect.catch(() =>
      Effect.succeed(Message.RoomCreationFailed({ reason: 'Could not reach the server. Check your connection.' }))
    )
  )
)

export const CopyInvite = Command.make('CopyInvite', { args: { code: Schema.String } }, ({ code }) =>
  Effect.tryPromise(() => navigator.clipboard.writeText(inviteUrl(code))).pipe(
    Effect.match({
      onSuccess: () => Message.InviteCopied({ copied: true }),
      onFailure: () => Message.InviteCopied({ copied: false }),
    })
  )
)

export const IssueHostLink = Command.make('IssueHostLink', {}, () =>
  Effect.gen(function* issueHostLink() {
    const response = yield* Effect.tryPromise(() => fetch('/api/host-links', { method: 'POST' }))
    if (response.status === 401) {
      return Message.RejectedCallerWrite()
    }
    if (!response.ok) {
      return Message.HostLinkFailed()
    }
    const data = yield* Effect.tryPromise(() => response.json())
    const { token } = yield* Schema.decodeUnknownEffect(Schema.Struct({ token: Schema.String }))(data)
    return Message.HostLinkIssued({ url: new URL(`/#host=${encodeURIComponent(token)}`, window.location.origin).href })
  }).pipe(Effect.catch(() => Effect.succeed(Message.HostLinkFailed())))
)

export const CopyHostLink = Command.make('CopyHostLink', { args: { url: Schema.String } }, ({ url }) =>
  Effect.tryPromise(() => navigator.clipboard.writeText(url)).pipe(
    Effect.match({
      onSuccess: () => Message.HostLinkCopied({ copied: true }),
      onFailure: () => Message.HostLinkCopied({ copied: false }),
    })
  )
)
