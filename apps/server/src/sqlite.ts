import { DatabaseSync } from 'node:sqlite'

import { CreatedRoom, SharedGameStateJsonString } from '@bingo/domain'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as MutableHashMap from 'effect/MutableHashMap'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import { AuthService } from './auth'
import { ServerConfig } from './config'
import { hostLinks } from './host-links'
import { Rooms } from './rooms'
import type { Room } from './rooms'
import { RoomCreationFailed } from './rooms.errors'
import { GameStore, defaultGameState, sanitizeGameState } from './store'

const decodeGameJson = Schema.decodeUnknownOption(SharedGameStateJsonString)
const decodeRow = (
  row:
    | {
        room_name?: unknown
        called_numbers?: unknown
        pattern_id?: unknown
        custom_pattern_mask?: unknown
        revision?: unknown
      }
    | undefined
) => {
  if (
    !row ||
    typeof row.called_numbers !== 'string' ||
    typeof row.pattern_id !== 'string' ||
    typeof row.custom_pattern_mask !== 'string' ||
    typeof row.revision !== 'number'
  ) {
    return defaultGameState()
  }
  const name = typeof row.room_name === 'string' ? row.room_name : undefined
  const combined = `{"calledNumbers":${row.called_numbers},"patternId":${JSON.stringify(row.pattern_id)},"customPatternMask":${row.custom_pattern_mask},"revision":${row.revision}}`
  return Option.match(decodeGameJson(combined), {
    onNone: defaultGameState,
    onSome: (game) => sanitizeGameState({ ...game, roomName: name }),
  })
}

const columns = 'room_name, called_numbers, pattern_id, custom_pattern_mask, revision'
const makeStorage = (db: DatabaseSync, table: 'game_state' | 'rooms') => {
  if (!db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = 'room_name'`).get()) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN room_name TEXT`)
  }
  const rename = db.prepare(
    `UPDATE ${table} SET room_name = ?, updated_at = CURRENT_TIMESTAMP, revision = revision + 1 WHERE id = ? RETURNING ${columns}`
  )
  const select = db.prepare(`SELECT ${columns} FROM ${table} WHERE id = ?`)
  // Preserve numbers and advance the revision in the same SQLite statement.
  const update = db.prepare(`UPDATE ${table} SET
    called_numbers = CASE WHEN ? THEN called_numbers ELSE ? END,
    pattern_id = ?, custom_pattern_mask = ?, updated_at = ?, revision = revision + 1
    WHERE id = ? RETURNING ${columns}`)
  return (id: string | number) =>
    GameStore.make(Effect.sync(() => decodeRow(select.get(id))).pipe(Effect.withSpan('bingo.store.read')), (change) =>
      Effect.gen(function* writeGame() {
        if ('name' in change) {
          return decodeRow(rename.get(change.name, id))
        }
        const { game, patternOnly } = change
        const clean = sanitizeGameState(game)
        const now = yield* Clock.currentTimeMillis
        return decodeRow(
          update.get(
            patternOnly ? 1 : 0,
            JSON.stringify(clean.calledNumbers),
            clean.patternId,
            JSON.stringify(clean.customPatternMask),
            new Date(now).toISOString(),
            id
          )
        )
      }).pipe(Effect.withSpan('bingo.store.write'))
    )
}

export const SQLiteRoomsLayer = Layer.effect(
  Rooms,
  Effect.gen(function* openDatabase() {
    const config = yield* ServerConfig
    const db = yield* Effect.acquireRelease(
      Effect.sync(() => new DatabaseSync(config.dbPath)),
      (database) => Effect.sync(() => database.close())
    )
    db.exec(`
      CREATE TABLE IF NOT EXISTS caller_overrides (id TEXT PRIMARY KEY, pin TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS game_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        called_numbers TEXT NOT NULL, pattern_id TEXT NOT NULL,
        custom_pattern_mask TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS rooms (
        id TEXT PRIMARY KEY, invite_code TEXT NOT NULL UNIQUE, caller_pin TEXT NOT NULL,
        called_numbers TEXT NOT NULL, pattern_id TEXT NOT NULL,
        custom_pattern_mask TEXT NOT NULL, updated_at TEXT NOT NULL,
        revision INTEGER NOT NULL DEFAULT 0
      );
    `)
    if (!db.prepare("SELECT 1 FROM pragma_table_info('game_state') WHERE name = 'revision'").get()) {
      db.exec('ALTER TABLE game_state ADD COLUMN revision INTEGER NOT NULL DEFAULT 0')
    }
    if (!db.prepare("SELECT 1 FROM pragma_table_info('rooms') WHERE name = 'single_room'").get()) {
      db.exec('ALTER TABLE rooms ADD COLUMN single_room INTEGER NOT NULL DEFAULT 0')
    }
    const initial = defaultGameState()
    const mask = JSON.stringify(initial.customPatternMask)
    db.prepare(`INSERT OR IGNORE INTO game_state (id,called_numbers,pattern_id,custom_pattern_mask,updated_at)
      VALUES(1,'[]',?,?,CURRENT_TIMESTAMP)`).run(initial.patternId, mask)
    const insert =
      db.prepare(`INSERT INTO rooms (id,invite_code,caller_pin,single_room,called_numbers,pattern_id,custom_pattern_mask,updated_at)
      VALUES(?,?,?,?,'[]',?,?,CURRENT_TIMESTAMP)`)
    const credentials = db.prepare(
      'SELECT id AS roomId, invite_code AS inviteCode, caller_pin AS callerPin, single_room FROM rooms WHERE id = ?'
    )
    const override = (id: string) => () => {
      const pin = db.prepare('SELECT pin FROM caller_overrides WHERE id=?').get(id)?.pin
      return typeof pin === 'string' ? pin : undefined
    }
    const family = {
      auth: yield* AuthService.forRoom(undefined, override('')),
      store: yield* makeStorage(db, 'game_state')(1),
    }
    const makeStore = makeStorage(db, 'rooms')
    // Share a single listener bus and rate limiter per active room.
    const active = MutableHashMap.empty<string, Effect.Effect<Room>>()
    const find = (id: string) =>
      Effect.gen(function* findRoom() {
        if (id === '') {
          return Option.some(family)
        }
        const existing = MutableHashMap.get(active, id)
        if (Option.isSome(existing)) {
          return Option.some(yield* existing.value)
        }
        const row = credentials.get(id)
        if (!row) {
          return Option.none<Room>()
        }
        const room = Schema.decodeUnknownSync(CreatedRoom)(row)
        const load = yield* Effect.cached(
          Effect.all({
            singleRoom: Effect.succeed(row.single_room === 1),
            auth: AuthService.forRoom(room, override(id)).pipe(Effect.provideService(ServerConfig, config)),
            store: makeStore(id),
          })
        )
        MutableHashMap.set(active, id, load)
        return Option.some(yield* load)
      })
    return {
      hostLinks: hostLinks((sql, ...args) => db.prepare(sql).all(...args)),
      list: Effect.sync(() =>
        db
          .prepare(`SELECT '' AS id,room_name,json_array_length(called_numbers) AS calls,pattern_id,unixepoch(updated_at) AS updated FROM game_state
      UNION ALL SELECT id,room_name,json_array_length(called_numbers),pattern_id,unixepoch(updated_at) FROM rooms ORDER BY updated DESC`)
          .all()
          .map((row) => ({
            id: String(row.id),
            name: String(row.room_name ?? ''),
            calls: Number(row.calls),
            pattern: String(row.pattern_id),
            updated: Number(row.updated) * 1000,
          }))
      ),
      resetPin: (id, pin) =>
        Effect.sync(() => {
          db.prepare('INSERT OR REPLACE INTO caller_overrides VALUES (?,?)').run(id, pin)
        }),
      remove: (id) =>
        Effect.sync(() => {
          db.prepare('DELETE FROM rooms WHERE id=?').run(id)
          db.prepare('DELETE FROM caller_overrides WHERE id=?').run(id)
          MutableHashMap.remove(active, id)
        }),
      find,
      create: (room: CreatedRoom) =>
        Effect.try({
          try: () => {
            insert.run(room.roomId, room.inviteCode, room.callerPin, room.singleRoom ? 1 : 0, initial.patternId, mask)
          },
          catch: () => new RoomCreationFailed(),
        }),
    }
  })
)
