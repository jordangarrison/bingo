import { providers, state, Worker, DurableObject } from '@alchemy.run/cloudflare'
import { Stack, Stage } from 'alchemy'
import * as Config from 'effect/Config'
import * as Effect from 'effect/Effect'
import * as Redacted from 'effect/Redacted'

const workerRouting = (stage: string) => {
  if (stage === 'prod') {
    return { domain: 'bingo.garrisonsbygrace.com' }
  }
  if (/^pr-[1-9]\d*$/u.test(stage)) {
    return { name: `bingo-${stage}` }
  }
  return {}
}

export default Stack(
  'ArringtonBingo',
  {
    providers: providers(),
    state: state(),
  },
  Effect.gen(function* deployBingo() {
    const stage = yield* Stage
    const roomCode = Config.Redacted('BINGO_INVITE_CODE')
    const invite = yield* stage === 'prod' ? roomCode : roomCode.pipe(Config.withDefault(Redacted.make('')))
    const worker = yield* Worker('Bingo', {
      ...workerRouting(stage),
      workersDev: true,
      routes: [],
      main: './apps/server/src/worker.ts',
      compatibility: { date: '2026-11-01', flags: ['nodejs_compat'] },
      assets: { directory: './dist', runWorkerFirst: ['/api/*', '/', '/admin', '/admin/'] },
      env: {
        ROOM: DurableObject('BingoRoom'),
        BINGO_ADMIN_KEY: yield* Config.Redacted('BINGO_ADMIN_KEY').pipe(Config.withDefault(Redacted.make(''))),
        BINGO_CALLER_PIN: yield* Config.Redacted('BINGO_CALLER_PIN'),
        BINGO_SESSION_SECRET: yield* Config.Redacted('BINGO_SESSION_SECRET'),
        BINGO_INVITE_CODE: invite,
      },
    })
    return { url: worker.url }
  })
)
