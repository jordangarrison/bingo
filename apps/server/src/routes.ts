import { GameRpc } from '@bingo/contracts'
import * as Effect from 'effect/Effect'
import * as HttpRouter from 'effect/http/HttpRouter'
import * as HttpServerRequest from 'effect/http/HttpServerRequest'
import * as HttpServerResponse from 'effect/http/HttpServerResponse'
import * as Option from 'effect/Option'
import { RpcSerialization, RpcServer } from 'effect/rpc'
import * as Schema from 'effect/Schema'

import { adminRequest, validName } from './admin'
import type { AuthRequestMeta } from './auth'
import { AuthService } from './auth'
import { ServerConfig } from './config'
import { Rooms, invitedRoom, newRoom, requestedRoom } from './rooms'

const PinBody = Schema.Struct({ pin: Schema.String })
export const InviteBody = Schema.Struct({ code: Schema.String })

const extractMeta = (request: HttpServerRequest.HttpServerRequest): AuthRequestMeta => {
  const forwarded = request.headers['x-forwarded-for']
  const forwardedIp = forwarded !== undefined && forwarded.length > 0 ? (forwarded.split(',')[0]?.trim() ?? '') : ''
  const clientIp = forwardedIp.length > 0 ? forwardedIp : Option.getOrElse(request.remoteAddress, () => 'local')
  const secure = request.headers['x-forwarded-proto'] === 'https'
  return {
    cookies: request.cookies,
    clientIp,
    secure,
  }
}

export const jsonResponse = (body: unknown, status = 200): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.jsonUnsafe(body, { status })

const withOptionalSetCookie = (
  response: HttpServerResponse.HttpServerResponse,
  cookieHeader: Option.Option<string>
): HttpServerResponse.HttpServerResponse =>
  Option.match(cookieHeader, {
    onNone: () => response,
    onSome: (cookie) => HttpServerResponse.setHeader(response, 'set-cookie', cookie),
  })

const requestUrl = (request: HttpServerRequest.HttpServerRequest) => new URL(request.originalUrl, 'http://localhost')
const errorResponse = (error: { message: string; status: number }) =>
  Effect.succeed(jsonResponse({ error: error.message }, error.status))

const resolveRoom = (rooms: Rooms['Service'], request: HttpServerRequest.HttpServerRequest, inviteId?: string) =>
  Effect.gen(function* resolve() {
    const selected = requestedRoom(requestUrl(request))
    if (selected === undefined || (selected && inviteId !== undefined && selected !== inviteId)) {
      return yield* Effect.fail({ status: 400, message: 'Invalid room' })
    }
    const room = yield* rooms.find(inviteId ?? selected)
    if (Option.isNone(room)) {
      return yield* Effect.fail(
        inviteId === undefined
          ? { status: 404, message: 'Room not found' }
          : { status: 401, message: 'Incorrect room code.' }
      )
    }
    return room.value
  })

const join = (
  rooms: Rooms['Service'],
  config: ServerConfig['Service'],
  request: HttpServerRequest.HttpServerRequest,
  code: string
) =>
  Effect.gen(function* joinRoom() {
    const roomId = invitedRoom(code, Option.getOrUndefined(config.inviteCode))
    const { auth } = yield* resolveRoom(rooms, request, roomId)
    const result = yield* auth.verifyInviteCode(extractMeta(request), code)
    return { ...result, roomId }
  })

export const joinLink =
  (
    rooms: Rooms['Service'],
    config: ServerConfig['Service']
  ): ((request: HttpServerRequest.HttpServerRequest) => Effect.Effect<HttpServerResponse.HttpServerResponse>) =>
  (request) =>
    Effect.gen(function* handleLink() {
      const code = requestUrl(request).searchParams.get('join')
      if (code === null) {
        return HttpServerResponse.redirect('/', { status: 302 })
      }
      const result = yield* join(rooms, config, request, code)
      const location = result.roomId ? `/?room=${result.roomId}` : '/'
      return withOptionalSetCookie(HttpServerResponse.redirect(location, { status: 302 }), result.cookieHeader)
    }).pipe(Effect.catch(() => Effect.succeed(HttpServerResponse.redirect('/', { status: 302 }))))

// oxlint-disable-next-line react-hooks/rules-of-hooks -- HttpRouter.use registers routes.
export const BingoRoutes = HttpRouter.use((router) =>
  Effect.gen(function* registerRoutes() {
    const rooms = yield* Rooms
    const config = yield* ServerConfig
    yield* router.add('GET', '/api/join', joinLink(rooms, config))
    yield* router.add('POST', '/api/admin', (request) => adminRequest(rooms, config, request))
    yield* router.add('POST', '/api/host-links', (request) =>
      Effect.gen(function* issueHostLink() {
        if (requestedRoom(requestUrl(request)) !== '') {
          return jsonResponse({ error: 'Main room required' }, 403)
        }
        const { auth } = yield* resolveRoom(rooms, request)
        if (!(yield* auth.isCaller(extractMeta(request)))) {
          return jsonResponse({ error: 'Caller required' }, 401)
        }
        return HttpServerResponse.setHeader(
          jsonResponse({ token: yield* rooms.hostLinks.issue() }),
          'cache-control',
          'no-store'
        )
      }).pipe(Effect.catch(errorResponse))
    )
    const create = (request: HttpServerRequest.HttpServerRequest, redeem: boolean) =>
      Effect.gen(function* createRoom() {
        const meta = extractMeta(request)
        if (redeem) {
          if (requestedRoom(requestUrl(request)) !== '') {
            return jsonResponse({ error: 'Invalid room' }, 400)
          }
          const body = yield* HttpServerRequest.schemaBodyJson(Schema.Struct({ token: Schema.String })).pipe(
            Effect.mapError(() => ({ status: 400, message: 'Invalid host link' }))
          )
          if (!(yield* rooms.hostLinks.redeem(body.token))) {
            return jsonResponse({ error: 'Host link expired or used' }, 410)
          }
        } else {
          const { auth, singleRoom } = yield* resolveRoom(rooms, request)
          if (!(yield* auth.isCaller(meta))) {
            return jsonResponse({ error: 'Caller required' }, 401)
          }
          if (singleRoom) {
            return jsonResponse({ error: 'This caller can only host their own room' }, 403)
          }
        }
        const room = redeem ? { ...newRoom(), singleRoom: true } : newRoom()
        yield* rooms.create(room)
        const created = yield* AuthService.forRoom(room).pipe(Effect.provideService(ServerConfig, config))
        const result = yield* created.verifyCallerPin(meta, room.callerPin)
        return withOptionalSetCookie(
          HttpServerResponse.setHeader(jsonResponse(room), 'cache-control', 'no-store'),
          result.cookieHeader
        )
      }).pipe(Effect.catch(errorResponse))
    yield* router.add('POST', '/api/rooms', (request) => create(request, false))
    yield* router.add('POST', '/api/host-links/redeem', (request) => create(request, true))
    yield* router.add('GET', '/api/auth/status', (request) =>
      Effect.gen(function* readStatus() {
        const { auth, singleRoom } = yield* resolveRoom(rooms, request)
        const status = yield* auth.statusFor(extractMeta(request))
        return jsonResponse(singleRoom ? { ...status, singleRoom: true } : status)
      }).pipe(Effect.catch(errorResponse))
    )

    yield* router.add('POST', '/api/auth/caller', (request) =>
      Effect.gen(function* handleCallerAuth() {
        const { auth } = yield* resolveRoom(rooms, request)
        const body = yield* HttpServerRequest.schemaBodyJson(PinBody).pipe(
          Effect.mapError(() => ({ status: 400, message: 'Invalid request' }))
        )
        const result = yield* auth.verifyCallerPin(extractMeta(request), body.pin)
        return withOptionalSetCookie(jsonResponse(result.status), result.cookieHeader)
      }).pipe(Effect.catch(errorResponse))
    )

    yield* router.add('POST', '/api/auth/join', (request) =>
      Effect.gen(function* handleJoinAuth() {
        const body = yield* HttpServerRequest.schemaBodyJson(InviteBody).pipe(
          Effect.mapError(() => ({ status: 400, message: 'Invalid request' }))
        )
        const result = yield* join(rooms, config, request, body.code)
        return withOptionalSetCookie(jsonResponse({ ...result.status, roomId: result.roomId }), result.cookieHeader)
      }).pipe(Effect.catch(errorResponse))
    )

    yield* router.add('POST', '/api/auth/logout', (request) =>
      Effect.gen(function* handleLogout() {
        const { auth } = yield* resolveRoom(rooms, request)
        const meta = extractMeta(request)
        const clearedCookie = yield* auth.clearCallerCookie(meta)
        const status = yield* auth.statusFor({
          ...meta,
          cookies: { ...meta.cookies, [auth.callerCookieName]: undefined },
        })
        return HttpServerResponse.setHeader(jsonResponse(status), 'set-cookie', clearedCookie)
      }).pipe(Effect.catch(errorResponse))
    )

    yield* router.add('POST', '/api/rpc', (request) =>
      Effect.gen(function* handleGameRpc() {
        const { auth, store } = yield* resolveRoom(rooms, request)
        const meta = extractMeta(request)
        const handlers = GameRpc.toLayer({
          readGame: () =>
            Effect.flatMap(auth.isViewer(meta), (allowed) =>
              allowed ? store.read : Effect.fail('InviteRequired' as const)
            ),
          renameRoom: ({ name }) =>
            Effect.gen(function* renameRoom() {
              if (!(yield* auth.isCaller(meta))) {
                return yield* Effect.fail('CallerRequired' as const)
              }
              const trimmed = name.trim()
              if (!validName(trimmed)) {
                return yield* Effect.fail('InvalidRoomName' as const)
              }
              return yield* store.write({ name: trimmed })
            }),
          saveGame: ({ game, patternOnly }) =>
            Effect.flatMap(auth.isCaller(meta), (allowed) =>
              allowed ? store.write({ game, patternOnly }) : Effect.fail('CallerRequired' as const)
            ),
        })
        const handle = yield* RpcServer.toHttpEffect(GameRpc).pipe(
          Effect.provide([handlers, RpcSerialization.layerJson])
        )
        return yield* handle
      }).pipe(Effect.catch(errorResponse))
    )

    yield* router.add('GET', '/api/events', (request) =>
      Effect.gen(function* handleEvents() {
        const { auth, store } = yield* resolveRoom(rooms, request)
        const allowed = yield* auth.isViewer(extractMeta(request))
        if (!allowed) {
          return jsonResponse({ error: 'Room code required' }, 401)
        }
        const stream = yield* store.eventStream
        return HttpServerResponse.stream(stream, {
          contentType: 'text/event-stream',
          headers: {
            'cache-control': 'no-cache, no-transform',
            connection: 'keep-alive',
          },
        })
      }).pipe(
        Effect.catch((error) =>
          'status' in error
            ? errorResponse(error)
            : Effect.succeed(jsonResponse({ error: 'Too many live listeners' }, 503))
        )
      )
    )
  })
)
