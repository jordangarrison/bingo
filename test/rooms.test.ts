// @vitest-environment node
/* oxlint-disable import/no-nodejs-modules -- Exercise the on-disk Node database upgrade. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import nodePath from 'node:path'
import { DatabaseSync } from 'node:sqlite'
/* oxlint-enable import/no-nodejs-modules */

import { CreatedRoom, JoinedRoom } from '@bingo/domain'
import * as ConfigProvider from 'effect/ConfigProvider'
import { HttpRouter, HttpServer } from 'effect/http'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import { describe, expect, it, onTestFinished } from 'vitest'

import { ServerConfigLayer } from '../apps/server/src/config'
import { BingoRoutes } from '../apps/server/src/routes'
import { SQLiteRoomsLayer } from '../apps/server/src/sqlite'
import { defaultGameState } from '../apps/server/src/store'

const pin = crypto.randomUUID()
const familyCode = crypto.randomUUID()
const secret = crypto.randomUUID()
const cookie = (response: Response) => response.headers.get('set-cookie')?.split(';')[0] ?? ''

const openServer = (path = ':memory:') => {
  const config = ServerConfigLayer.pipe(
    Layer.provide(
      ConfigProvider.layer(
        ConfigProvider.fromUnknown({
          BINGO_DB_PATH: path,
          BINGO_CALLER_PIN: pin,
          BINGO_INVITE_CODE: familyCode,
          BINGO_SESSION_SECRET: secret,
        })
      )
    )
  )
  const app = HttpRouter.toWebHandler(
    BingoRoutes.pipe(Layer.provide([SQLiteRoomsLayer, HttpServer.layerServices]), Layer.provide(config)),
    { disableLogger: true }
  )
  onTestFinished(() => app.dispose())
  const request = (url: string, session = '', body?: unknown) =>
    app.handler(
      new Request(`http://localhost/api/${url}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { cookie: session, 'content-type': 'application/json' },
        body: body === undefined || body === null ? null : JSON.stringify(body),
      })
    )
  const create = async (session: string, query = '') => {
    const response = await request(`rooms${query}`, session, null)
    return { ...Schema.decodeUnknownSync(CreatedRoom)(await response.json()), caller: cookie(response) }
  }
  const rpc = async (
    query: string,
    session: string,
    payload: unknown = null,
    tag = payload ? 'saveGame' : 'readGame'
  ) => {
    const response = await request(`rpc/${query}`, session, [{ _tag: 'Request', id: '0', tag, payload, headers: [] }])
    return response.json()
  }
  return { request, create, rpc, dispose: app.dispose }
}

describe('room boundaries', () => {
  it('persists one-time invitations and confines guest callers to their room', async () => {
    const directory = mkdtempSync(nodePath.join(tmpdir(), 'bingo-'))
    onTestFinished(() => rmSync(directory, { recursive: true, force: true }))
    const path = nodePath.join(directory, 'bingo.db')
    const first = openServer(path)
    const owner = cookie(await first.request('auth/caller', '', { pin }))
    const viewer = cookie(await first.request('auth/join', '', { code: familyCode }))
    await expect(first.request('host-links', viewer, null)).resolves.toMatchObject({ status: 401 })
    const issued = await first.request('host-links', owner, null)
    expect(issued.headers.get('cache-control')).toBe('no-store')
    const ticket = await issued.json()
    await first.dispose()
    const { request } = openServer(path)
    const redeem = () => request('host-links/redeem', '', ticket)
    const responses = await Promise.all([redeem(), redeem()])
    expect(responses.map((r) => r.status).toSorted()).toEqual([200, 410])
    const accepted = responses.find((r) => r.ok)
    if (!accepted) {
      throw new Error('No successful redemption')
    }
    const guest = cookie(accepted)
    const room = Schema.decodeUnknownSync(CreatedRoom)(await accepted.json())
    const q = `?room=${room.roomId}`
    const mainStatus = await request('auth/status', guest)
    await expect(mainStatus.json()).resolves.toMatchObject({
      callerAuthenticated: false,
      viewerAuthenticated: false,
    })
    const guestStatus = await request(`auth/status${q}`, guest)
    await expect(guestStatus.json()).resolves.toMatchObject({
      callerAuthenticated: true,
      singleRoom: true,
    })
    await expect(request(`host-links${q}`, guest, null)).resolves.toMatchObject({ status: 403 })
    await expect(request(`rooms${q}`, guest, null)).resolves.toMatchObject({ status: 403 })
    await expect(request('host-links/redeem', '', { token: room.inviteCode })).resolves.toMatchObject({ status: 410 })
    const expiring = await request('host-links', owner, null)
    const expired = await expiring.json()
    const db = new DatabaseSync(path)
    db.exec('UPDATE host_links SET expires=0')
    db.close()
    await expect(request('host-links/redeem', '', expired)).resolves.toMatchObject({ status: 410 })
  })

  it('reports a room storage failure without exposing database details or signing in', async () => {
    const directory = mkdtempSync(nodePath.join(tmpdir(), 'bingo-'))
    onTestFinished(() => rmSync(directory, { recursive: true, force: true }))
    const path = nodePath.join(directory, 'bingo.db')
    const { request } = openServer(path)
    const family = cookie(await request('auth/caller', '', { pin }))
    const db = new DatabaseSync(path)
    db.exec("CREATE TRIGGER reject_room BEFORE INSERT ON rooms BEGIN SELECT RAISE(FAIL, 'private detail'); END")
    db.close()
    const response = await request('rooms', family, null)
    expect(response.status).toBe(503)
    expect(cookie(response)).toBe('')
    await expect(response.json()).resolves.toEqual({ error: 'Room creation failed' })
  })

  it('binds caller and viewer cookies to a room, including logout and invalid requests', async () => {
    const { request, create } = openServer()
    await expect(request('rooms', '', null)).resolves.toMatchObject({ status: 401 })
    const family = cookie(await request('auth/caller', '', { pin }))
    const first = await create(family)
    const query = `?room=${first.roomId}`
    const second = await create(first.caller, query)
    const other = `?room=${second.roomId}`
    await expect(request(`rooms${query}`, family, null)).resolves.toMatchObject({ status: 401 })
    await expect(request(`auth/caller${query}`, '', { pin })).resolves.toMatchObject({ status: 401 })
    await expect(request(`auth/status${query}&room=`, family)).resolves.toMatchObject({ status: 400 })
    await expect(request('auth/status?room=arrington', family)).resolves.toMatchObject({ status: 400 })
    await expect(request(`auth/status?room=${'0'.repeat(24)}`, family)).resolves.toMatchObject({ status: 404 })
    const renamed = first.caller.replace(first.roomId, second.roomId)
    await expect(request(`events${other}`, renamed)).resolves.toMatchObject({ status: 401 })
    const link = await request(`join?join=${first.inviteCode}`)
    expect(link.headers.get('location')).toBe(`/${query}`)
    const viewer = cookie(link)
    await expect(request(`events${other}`, viewer)).resolves.toMatchObject({ status: 401 })
    const joined = await request('auth/join', '', { code: first.inviteCode })
    expect(cookie(joined)).toBe(viewer)
    expect(Schema.decodeUnknownSync(JoinedRoom)(await joined.json())).toEqual({
      roomId: first.roomId,
      viewerAuthenticated: true,
      callerAuthenticated: false,
      inviteRequired: true,
    })
    const wrong = await request(`auth/join${other}`, '', { code: first.inviteCode })
    expect(wrong.status).toBe(400)
    expect(cookie(wrong)).toBe('')
    const logout = await request(`auth/logout${query}`, `${family}; ${first.caller}; ${viewer}`, null)
    expect(cookie(logout)).toBe(`bingo_caller_${first.roomId}=`)
    await expect(logout.json()).resolves.toMatchObject({ callerAuthenticated: false, viewerAuthenticated: true })
    const familyLink = await request(`join?join=${familyCode}`)
    expect(familyLink.headers.get('location')).toBe('/')
    const familyJoin = await request('auth/join', '', { code: familyCode })
    await expect(familyJoin.json()).resolves.toMatchObject({ roomId: '' })
  })

  it('upgrades the family row and keeps per-room revisions, invites and numbers across restarts', async () => {
    const directory = mkdtempSync(nodePath.join(tmpdir(), 'bingo-'))
    onTestFinished(() => rmSync(directory, { recursive: true }))
    const path = nodePath.join(directory, 'bingo.db')
    const db = new DatabaseSync(path)
    db.exec(`CREATE TABLE game_state (id INTEGER PRIMARY KEY CHECK(id=1), called_numbers TEXT NOT NULL,
      pattern_id TEXT NOT NULL,custom_pattern_mask TEXT NOT NULL,updated_at TEXT NOT NULL);
      INSERT INTO game_state VALUES(1,'[42]','tree','[]',CURRENT_TIMESTAMP)`)
    db.close()
    const app = openServer(path)
    const family = cookie(await app.request('auth/caller', '', { pin }))
    const room = await app.create(family)
    const query = `?room=${room.roomId}`
    const game = { ...defaultGameState(), calledNumbers: [4, 11], revision: 100 }
    await expect(app.rpc(query, room.caller, { game })).resolves.toMatchObject([
      { exit: { value: { revision: 1, calledNumbers: [4, 11] } } },
    ])
    await expect(app.rpc(query, family)).resolves.toMatchObject([{ exit: { cause: [{ error: 'InviteRequired' }] } }])
    await expect(app.rpc('', family, { name: ' Family Night ' }, 'renameRoom')).resolves.toMatchObject([
      { exit: { value: { roomName: 'Family Night', calledNumbers: [42] } } },
    ])
    await expect(app.rpc(query, room.caller, { name: 'Snow Day' }, 'renameRoom')).resolves.toMatchObject([
      { exit: { value: { roomName: 'Snow Day', calledNumbers: [4, 11], revision: 2 } } },
    ])
    await app.dispose()
    const { request, rpc } = openServer(path)
    expect(cookie(await request(`auth/caller${query}`, '', { pin: room.callerPin }))).toBe(room.caller)
    const viewer = cookie(await request('auth/join', '', { code: room.inviteCode }))
    await expect(rpc(query, viewer, { game })).resolves.toMatchObject([
      { exit: { cause: [{ error: 'CallerRequired' }] } },
    ])
    await expect(rpc(query, viewer, { name: 'Oops' }, 'renameRoom')).resolves.toMatchObject([
      { exit: { cause: [{ error: 'CallerRequired' }] } },
    ])
    await expect(rpc(query, room.caller, { name: '  ' }, 'renameRoom')).resolves.toMatchObject([
      { exit: { cause: [{ error: 'InvalidRoomName' }] } },
    ])
    const pattern = { ...defaultGameState(), patternId: 'tree' }
    const expected = { ...pattern, roomName: 'Snow Day', calledNumbers: [4, 11], revision: 3 }
    await expect(rpc(query, room.caller, { game: pattern, patternOnly: true })).resolves.toMatchObject([
      { exit: { value: expected } },
    ])
    await expect(rpc(query, viewer)).resolves.toMatchObject([{ exit: { value: expected } }])
    await expect(rpc('', family)).resolves.toMatchObject([
      { exit: { value: { roomName: 'Family Night', patternId: 'tree', calledNumbers: [42], revision: 1 } } },
    ])
    const events = await request(`events${query}`, viewer)
    const reader = events.body?.getReader()
    const initial = await reader?.read()
    await reader?.cancel()
    expect(new TextDecoder().decode(initial?.value)).toContain('"roomName":"Snow Day"')
    expect(new TextDecoder().decode(initial?.value)).toContain('"calledNumbers":[4,11]')
  })
})
