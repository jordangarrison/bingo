import { providers, state, Worker, DurableObject } from '@alchemy.run/cloudflare'
import { Stack, Stage } from 'alchemy'
import * as Config from 'effect/Config'
import * as Effect from 'effect/Effect'
import * as Redacted from 'effect/Redacted'

export default Stack(
  'ArringtonBingo',
  {
    providers: providers(),
    state: state(),
  },
  Effect.gen(function* deployBingo() {
    const production = (yield* Stage) === 'prod'
    const roomCode = Config.Redacted('BINGO_INVITE_CODE')
    const invite = yield* production ? roomCode : roomCode.pipe(Config.withDefault(Redacted.make('')))
    const useRoute = production && (yield* Config.Boolean('BINGO_ENABLE_ROUTE').pipe(Config.withDefault(true)))
    const worker = yield* Worker('Bingo', {
      workersDev: true,
      routes: useRoute ? [{ pattern: 'bingo.garrisonsbygrace.com/*', zoneName: 'garrisonsbygrace.com' }] : [],
      main: './apps/server/src/worker.ts',
      compatibility: { date: '2026-11-01', flags: ['nodejs_compat'] },
      assets: { directory: './dist', runWorkerFirst: ['/api/*', '/'] },
      env: {
        ROOM: DurableObject('BingoRoom'),
        BINGO_CALLER_PIN: yield* Config.Redacted('BINGO_CALLER_PIN'),
        BINGO_SESSION_SECRET: yield* Config.Redacted('BINGO_SESSION_SECRET'),
        BINGO_INVITE_CODE: invite,
      },
    })
    return { url: worker.url }
  })
)
