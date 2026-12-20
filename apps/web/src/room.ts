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

export const CreateRoom = Command.make('CreateRoom', {}, () =>
  Effect.gen(function* createRoom() {
    const response = yield* Effect.tryPromise(() => fetch(roomUrl('/api/rooms'), { method: 'POST' }))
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
