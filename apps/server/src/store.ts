import {
  initialCardMarks,
  MAX_BINGO_NUMBER,
  MIN_BINGO_NUMBER,
  TOTAL_CELLS,
  SharedGameStateJsonString,
} from '@bingo/domain'
import type { SharedGameState } from '@bingo/domain'
import * as Array from 'effect/Array'
import * as Context from 'effect/Context'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as PubSub from 'effect/PubSub'
import * as Ref from 'effect/Ref'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'

import { TooManyListenersError } from './store.errors'

const MAX_SSE_LISTENERS = 50
const encoder = new TextEncoder()

export { TooManyListenersError } from './store.errors'

export const defaultGameState = (): SharedGameState => ({
  calledNumbers: [],
  patternId: 'free-play',
  customPatternMask: initialCardMarks(),
})

export const sanitizeGameState = (incoming: SharedGameState): SharedGameState => {
  const validNumbers = Array.dedupe(
    Array.filter(
      incoming.calledNumbers,
      (num) => Number.isInteger(num) && num >= MIN_BINGO_NUMBER && num <= MAX_BINGO_NUMBER
    )
  )
  const customPatternMask =
    incoming.customPatternMask.length === TOTAL_CELLS ? incoming.customPatternMask : initialCardMarks()

  return {
    roomName: incoming.roomName,
    revision: incoming.revision,
    calledNumbers: validNumbers,
    patternId: incoming.patternId,
    customPatternMask,
  }
}

const encodeGameJson = Schema.encodeUnknownSync(SharedGameStateJsonString)

const formatSseEvent = (state: SharedGameState): Uint8Array => encoder.encode(`data: ${encodeGameJson(state)}\n\n`)
const keepaliveChunk = encoder.encode(': keepalive\n\n')

export interface GameStoreShape {
  readonly read: Effect.Effect<SharedGameState>
  readonly write: (
    change: { readonly game: SharedGameState; readonly patternOnly?: boolean | undefined } | { readonly name: string }
  ) => Effect.Effect<SharedGameState>
  readonly eventStream: Effect.Effect<Stream.Stream<Uint8Array>, TooManyListenersError>
}

export class GameStore extends Context.Service<GameStore, GameStoreShape>()('bingo/GameStore') {
  public static readonly make = (
    read: GameStoreShape['read'],
    persist: GameStoreShape['write']
  ): Effect.Effect<GameStoreShape> =>
    Effect.gen(function* makeGameStore() {
      const pubsub = yield* PubSub.unbounded<SharedGameState>()
      const activeListeners = yield* Ref.make(0)

      const write: GameStoreShape['write'] = (change) =>
        persist(change).pipe(Effect.tap((clean) => PubSub.publish(pubsub, clean)))
      const eventStream: Effect.Effect<Stream.Stream<Uint8Array>, TooManyListenersError> = Effect.gen(
        function* makeEventStream() {
          const currentCount = yield* Ref.get(activeListeners)
          if (currentCount >= MAX_SSE_LISTENERS) {
            return yield* Effect.fail(new TooManyListenersError({ limit: MAX_SSE_LISTENERS }))
          }
          const initial = yield* read
          const liveUpdates = Stream.fromPubSub(pubsub).pipe(Stream.map(formatSseEvent))
          const keepalive = Stream.tick(Duration.seconds(20)).pipe(Stream.map(() => keepaliveChunk))
          const body = Stream.concat(Stream.succeed(formatSseEvent(initial)), Stream.merge(liveUpdates, keepalive))
          return Stream.ensuring(
            Stream.concat(
              Stream.fromEffect(Ref.update(activeListeners, (count) => count + 1)).pipe(Stream.drain),
              body
            ),
            Ref.update(activeListeners, (count) => Math.max(0, count - 1))
          )
        }
      ).pipe(Effect.withSpan('bingo.store.eventStream'))

      return {
        read,
        write,
        eventStream,
      }
    })
}
