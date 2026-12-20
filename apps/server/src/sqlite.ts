import { DatabaseSync } from 'node:sqlite'

import { SharedGameStateJsonString } from '@bingo/domain'
import type { SharedGameState } from '@bingo/domain'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import { ServerConfig } from './config'
import { GameStore, defaultGameState, sanitizeGameState } from './store'

const decodeGameJson = Schema.decodeUnknownOption(SharedGameStateJsonString)
interface SqliteGameRow {
  readonly called_numbers?: unknown
  readonly pattern_id?: unknown
  readonly custom_pattern_mask?: unknown
}

const decodeRow = (row: SqliteGameRow | undefined): SharedGameState => {
  if (row === undefined) {
    return defaultGameState()
  }
  if (
    typeof row.called_numbers !== 'string' ||
    typeof row.pattern_id !== 'string' ||
    typeof row.custom_pattern_mask !== 'string'
  ) {
    return defaultGameState()
  }
  const combined = `{"calledNumbers":${row.called_numbers},"patternId":${JSON.stringify(row.pattern_id)},"customPatternMask":${row.custom_pattern_mask}}`
  return Option.match(decodeGameJson(combined), {
    onNone: defaultGameState,
    onSome: sanitizeGameState,
  })
}

export const SQLiteLive = Layer.effect(
  GameStore,
  Effect.gen(function* openDatabase() {
    const config = yield* ServerConfig
    const db = yield* Effect.acquireRelease(
      Effect.sync(() => {
        const database = new DatabaseSync(config.dbPath)
        database.exec(`
          CREATE TABLE IF NOT EXISTS game_state (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            called_numbers TEXT NOT NULL,
            pattern_id TEXT NOT NULL,
            custom_pattern_mask TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )
        `)
        return database
      }),
      (database) =>
        Effect.sync(() => {
          database.close()
        })
    )

    const selectStmt = db.prepare('SELECT called_numbers, pattern_id, custom_pattern_mask FROM game_state WHERE id = 1')
    const upsertStmt = db.prepare(`
      INSERT INTO game_state (id, called_numbers, pattern_id, custom_pattern_mask, updated_at)
      VALUES (1, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        called_numbers = excluded.called_numbers,
        pattern_id = excluded.pattern_id,
        custom_pattern_mask = excluded.custom_pattern_mask,
        updated_at = excluded.updated_at
    `)

    const read: Effect.Effect<SharedGameState> = Effect.sync(() => {
      const row: SqliteGameRow | undefined = selectStmt.get()
      return decodeRow(row)
    }).pipe(Effect.withSpan('bingo.store.read'))

    const write = Effect.fn('bingo.store.write')(function* writeGame(incoming: SharedGameState) {
      const clean = sanitizeGameState(incoming)
      const nowMillis = yield* Clock.currentTimeMillis
      const updatedAt = new Date(nowMillis).toISOString()
      yield* Effect.sync(() => {
        upsertStmt.run(
          JSON.stringify(clean.calledNumbers),
          clean.patternId,
          JSON.stringify(clean.customPatternMask),
          updatedAt
        )
      })

      return clean
    })

    return yield* GameStore.make(read, write)
  })
)
