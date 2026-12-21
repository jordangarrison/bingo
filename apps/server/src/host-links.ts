import { createHash, randomBytes } from 'node:crypto'

import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'

import { RoomCreationFailed } from './rooms.errors'

const digest = (token: string) => createHash('sha256').update(token).digest('hex')
const lifetime = 24 * 60 * 60 * 1000

interface HostLinks {
  readonly issue: () => Effect.Effect<string, RoomCreationFailed>
  readonly redeem: (token: string) => Effect.Effect<boolean, RoomCreationFailed>
}

// Both runtimes use SQLite. A single DELETE decides which concurrent request wins.
export const hostLinks = (execute: (sql: string, ...args: (string | number)[]) => boolean): HostLinks => {
  const prepare = () =>
    execute('CREATE TABLE IF NOT EXISTS host_links (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL)')
  const issue = Effect.fn('bingo.hostLinks.issue')(function* issue() {
    const now = yield* Clock.currentTimeMillis
    return yield* Effect.try({
      try: () => {
        prepare()
        execute('DELETE FROM host_links WHERE expires <= ?', now)
        const token = randomBytes(32).toString('hex')
        execute('INSERT INTO host_links (digest, expires) VALUES (?, ?)', digest(token), now + lifetime)
        return token
      },
      catch: () => new RoomCreationFailed(),
    })
  })
  const redeem = Effect.fn('bingo.hostLinks.redeem')(function* redeem(token: string) {
    if (!/^[a-f0-9]{64}$/u.test(token)) {
      return false
    }
    const now = yield* Clock.currentTimeMillis
    return yield* Effect.try({
      try: () => {
        prepare()
        return execute('DELETE FROM host_links WHERE digest = ? AND expires > ? RETURNING digest', digest(token), now)
      },
      catch: () => new RoomCreationFailed(),
    })
  })
  return { issue, redeem }
}
