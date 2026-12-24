import { createHash, randomBytes, randomInt } from 'node:crypto'

import type { CreatedRoom, RoomSummary } from '@bingo/domain'
import * as Context from 'effect/Context'
import type * as Effect from 'effect/Effect'
import type * as Option from 'effect/Option'

import type { AuthServiceShape } from './auth'
import type { hostLinks } from './host-links'
import type { RoomCreationFailed } from './rooms.errors'
import type { GameStoreShape } from './store'

export interface Room {
  readonly singleRoom?: boolean | undefined
  readonly auth: AuthServiceShape
  readonly store: GameStoreShape
}

export class Rooms extends Context.Service<
  Rooms,
  {
    readonly list: Effect.Effect<readonly RoomSummary[], RoomCreationFailed>
    readonly resetPin: (id: string, pin: string) => Effect.Effect<void>
    readonly remove: (id: string) => Effect.Effect<void, RoomCreationFailed>
    readonly hostLinks: ReturnType<typeof hostLinks>
    readonly find: (roomId: string) => Effect.Effect<Option.Option<Room>>
    readonly create: (room: CreatedRoom) => Effect.Effect<void, RoomCreationFailed>
  }
>()('bingo/Rooms') {}

const roomPattern = /^[a-f0-9]{24}$/u
const invitePattern = /^B-[a-f0-9]{20}$/u

// The invite locates its own object without a global directory. The public id
// does not reveal the invite, and each room still verifies the full code.
const idFor = (code: string) => createHash('sha256').update(code).digest('hex').slice(0, 24)

export const newRoom = (): CreatedRoom => {
  const inviteCode = `B-${randomBytes(10).toString('hex')}`
  return { roomId: idFor(inviteCode), inviteCode, callerPin: String(randomInt(100_000, 1_000_000)) }
}

export const requestedRoom = (url: URL): string | undefined => {
  const ids = url.searchParams.getAll('room')
  if (ids.length === 0) {
    return ''
  }
  const [id] = ids
  return ids.length === 1 && id && roomPattern.test(id) ? id : undefined
}

export const invitedRoom = (code: string, familyCode: string | undefined): string => {
  const trimmed = code.trim()
  return trimmed !== familyCode && invitePattern.test(trimmed) ? idFor(trimmed) : ''
}
