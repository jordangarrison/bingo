import { randomInt } from 'node:crypto'

import { AdminAction, MAX_ROOM_NAME_LENGTH } from '@bingo/domain'
import type { AdminResult } from '@bingo/domain'
import * as Effect from 'effect/Effect'
import * as HttpServerRequest from 'effect/http/HttpServerRequest'
import * as HttpServerResponse from 'effect/http/HttpServerResponse'
import * as Option from 'effect/Option'

import { safeEqual } from './auth'
import type { ServerConfigData } from './config'
import { hostLinkDigest } from './host-links'
import { newRoom, requestedRoom } from './rooms'
import type { Rooms } from './rooms'

export const validName = (name: string): boolean =>
  name.length > 0 && name.length <= MAX_ROOM_NAME_LENGTH && !/[\p{Cc}]/u.test(name)

const failure = (status: number, message: string) => Effect.fail({ status, message })
const execute = Effect.fn('bingo.admin.execute')(function* execute(
  rooms: Rooms['Service'],
  id: string,
  action: AdminAction
) {
  if (action.kind === 'rename' || action.kind === 'reset' || action.kind === 'delete') {
    const found = yield* rooms.find(id)
    if (Option.isNone(found)) {
      return yield* failure(404, 'Room not found.')
    }
    if (action.kind === 'rename') {
      const name = action.name.trim()
      if (!validName(name)) {
        return yield* failure(400, 'Use a room name of 1–48 characters.')
      }
      yield* found.value.store.write({ name })
      return {}
    }
    if (action.kind === 'reset') {
      const pin = String(randomInt(10_000_000, 100_000_000))
      yield* rooms.resetPin(id, pin)
      return { pin }
    }
    if (!id) {
      return yield* failure(400, 'The main room cannot be deleted.')
    }
    yield* rooms.remove(id)
    return {}
  }
  if (id) {
    return yield* failure(400, 'Use the main directory.')
  }
  if (action.kind === 'list') {
    return { rooms: yield* rooms.list, links: yield* rooms.hostLinks.list() }
  }
  if (action.kind === 'issue') {
    const token = yield* rooms.hostLinks.issue()
    return { token, linkId: hostLinkDigest(token).slice(0, 8) }
  }
  if (action.kind === 'revoke') {
    if (!(yield* rooms.hostLinks.revoke(action.digest))) {
      return yield* failure(410, 'Link expired, used or revoked.')
    }
    return {}
  }
  const created = newRoom()
  yield* rooms.create(created)
  return { created }
})

export const adminRequest = (
  rooms: Rooms['Service'],
  config: ServerConfigData,
  request: HttpServerRequest.HttpServerRequest
): Effect.Effect<HttpServerResponse.HttpServerResponse, never, HttpServerRequest.HttpServerRequest> =>
  Effect.gen(function* authorize() {
    const key = config.adminKey
    if (!key || key.length < 32) {
      return yield* failure(503, 'Admin access is disabled. Configure BINGO_ADMIN_KEY.')
    }
    if (!safeEqual(request.headers.authorization ?? '', `Bearer ${key}`)) {
      return yield* failure(401, 'Invalid admin key.')
    }
    const id = requestedRoom(new URL(request.originalUrl, 'http://localhost'))
    if (id === undefined) {
      return yield* failure(400, 'Invalid room.')
    }
    const action = yield* HttpServerRequest.schemaBodyJson(AdminAction).pipe(
      Effect.mapError(() => ({ status: 400, message: 'Invalid action.' }))
    )
    const result: AdminResult = yield* execute(rooms, id, action)
    return HttpServerResponse.jsonUnsafe(result)
  }).pipe(
    Effect.catch(({ message, status }) =>
      Effect.succeed(HttpServerResponse.jsonUnsafe({ error: message }, { status }))
    ),
    Effect.map((response) => HttpServerResponse.setHeader(response, 'cache-control', 'no-store'))
  )
