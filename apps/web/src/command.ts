import { JoinedRoom, spokenBall } from '@bingo/domain'
import * as Array from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Random from 'effect/Random'
import * as Schema from 'effect/Schema'
import { Command } from 'effect/ui'

import { Message } from './message'
import type { Model } from './model'
import {
  AuthStatusJsonString,
  LocalPrefs,
  LocalPrefsJsonString,
  SharedGameState,
  ThemeId,
  toLocalPrefs,
  toSharedGameState,
} from './model'
import { currentRoom, roomUrl } from './room'
import { gameClient } from './rpc'

export const PREFS_STORAGE_KEY = 'arrington-christmas-prefs-v1'

export const AUTH_STATUS_URL = '/api/auth/status'

const AuthErrorBody = Schema.fromJsonString(Schema.Struct({ error: Schema.String }))
const PinPayload = Schema.fromJsonString(Schema.Struct({ pin: Schema.String }))
const InvitePayload = Schema.fromJsonString(Schema.Struct({ code: Schema.String }))

const readAuthError = (bodyText: string, fallback: string): string =>
  Option.match(Schema.decodeUnknownOption(AuthErrorBody)(bodyText), {
    onNone: () => fallback,
    onSome: (parsed) => parsed.error,
  })

export const RenameRoom = Command.make('RenameRoom', { args: { name: Schema.String } }, ({ name }) =>
  Effect.scoped(Effect.flatMap(gameClient(), (client) => client.renameRoom({ name }))).pipe(
    Effect.match({
      onSuccess: (game) => Message.RoomRenamed({ game }),
      onFailure: (failure) => Message.RenameFailed({ locked: failure === 'CallerRequired' }),
    })
  )
)

export const PersistSharedGame = Command.make(
  'PersistSharedGame',
  {
    args: { game: SharedGameState, patternOnly: Schema.Boolean },
    mode: 'queue',
  },
  ({ game, patternOnly }) =>
    Effect.scoped(Effect.flatMap(gameClient(), (client) => client.saveGame({ game, patternOnly }))).pipe(
      Effect.match({
        onSuccess: (saved) => Message.SavedGame({ game: saved }),
        onFailure: (failure) =>
          failure === 'CallerRequired' ? Message.RejectedCallerWrite() : Message.FailedGameWrite(),
      })
    )
)

export const persistSharedGameCommand = (model: Model, patternOnly: boolean): Command.Command<Message> =>
  PersistSharedGame.make({ game: toSharedGameState(model), patternOnly })

export const SubmitCallerPin = Command.make(
  'SubmitCallerPin',
  {
    args: { pin: Schema.String },
  },
  ({ pin }) =>
    Effect.gen(function* submitPin() {
      const body = yield* Schema.encodeEffect(PinPayload)({ pin })
      const response = yield* Effect.tryPromise({
        try: () =>
          fetch(roomUrl('/api/auth/caller'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
          }),
        catch: () => 'Could not reach server.',
      })
      const text = yield* Effect.tryPromise({
        try: () => response.text(),
        catch: () => 'Could not read response.',
      })
      if (!response.ok) {
        return Message.FailedAuth({ error: readAuthError(text, 'Incorrect caller PIN.') })
      }
      const status = yield* Schema.decodeEffect(AuthStatusJsonString)(text)
      return Message.SucceededAuth({ status })
    }).pipe(Effect.catch(() => Effect.succeed(Message.FailedAuth({ error: 'Could not verify PIN.' }))))
)

export const SubmitInviteCode = Command.make(
  'SubmitInviteCode',
  {
    args: { code: Schema.String },
  },
  ({ code }) =>
    Effect.gen(function* submitInvite() {
      const body = yield* Schema.encodeEffect(InvitePayload)({ code })
      const response = yield* Effect.tryPromise({
        try: () =>
          fetch('/api/auth/join', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
          }),
        catch: () => 'Could not reach server.',
      })
      const text = yield* Effect.tryPromise({
        try: () => response.text(),
        catch: () => 'Could not read response.',
      })
      if (!response.ok) {
        return Message.FailedAuth({ error: readAuthError(text, 'Incorrect room code.') })
      }
      const status = yield* Schema.decodeEffect(Schema.fromJsonString(JoinedRoom))(text)
      if (status.roomId !== currentRoom()) {
        window.location.assign(roomUrl('/', status.roomId))
        return Message.CompletedSideEffect()
      }
      return Message.SucceededAuth({ status })
    }).pipe(Effect.catch(() => Effect.succeed(Message.FailedAuth({ error: 'Could not verify room code.' }))))
)

export const LogoutCaller = Command.make(
  'LogoutCaller',
  {
    args: {},
  },
  () =>
    Effect.gen(function* logoutCaller() {
      const response = yield* Effect.tryPromise({
        try: () => fetch(roomUrl('/api/auth/logout'), { method: 'POST' }),
        catch: () => 'network-error',
      })
      const text = yield* Effect.tryPromise({
        try: () => response.text(),
        catch: () => 'read-error',
      })
      const status = yield* Schema.decodeEffect(AuthStatusJsonString)(text)
      return Message.SucceededAuth({ status })
    }).pipe(Effect.catch(() => Effect.succeed(Message.CompletedSideEffect())))
)

export const SaveLocalPrefs = Command.make(
  'SaveLocalPrefs',
  {
    args: { prefs: LocalPrefs },
  },
  ({ prefs }) =>
    Schema.encodeEffect(LocalPrefsJsonString)(prefs).pipe(
      Effect.flatMap((encoded) => Effect.try(() => localStorage.setItem(PREFS_STORAGE_KEY, encoded))),
      Effect.ignore,
      Effect.as(Message.CompletedSideEffect())
    )
)

export const ScrollToTop = Command.make('ScrollToTop', {}, () =>
  Effect.sync(() => {
    window.scrollTo(0, 0)
    return Message.CompletedSideEffect()
  })
)

export const saveLocalPrefsCommand = (model: Model): Command.Command<Message> =>
  SaveLocalPrefs.make({ prefs: toLocalPrefs(model) })

export const ApplyTheme = Command.make(
  'ApplyTheme',
  {
    args: { theme: ThemeId },
  },
  ({ theme }) =>
    Effect.sync(() => {
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.theme = theme
      }
      return Message.CompletedSideEffect()
    })
)

export const DrawRandomBall = Command.make(
  'DrawRandomBall',
  {
    args: { pool: Schema.Array(Schema.Number) },
  },
  ({ pool }) =>
    Effect.gen(function* drawRandomBall() {
      if (pool.length === 0) {
        return Message.CompletedSideEffect()
      }
      const index = yield* Random.nextIntBetween(0, pool.length)
      return Option.match(Array.get(pool, index), {
        onNone: () => Message.CompletedSideEffect(),
        onSome: (number) => Message.DrewBall({ number }),
      })
    })
)

export const GeneratePrintSeed = Command.make(
  'GeneratePrintSeed',
  {
    args: {},
  },
  () => Random.nextIntBetween(1000, 999_999).pipe(Effect.map((seed) => Message.GeneratedPrintBaseSeed({ seed })))
)

export const AnnounceBall = Command.make(
  'AnnounceBall',
  {
    args: { number: Schema.Number },
  },
  ({ number }) =>
    Effect.sync(() => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel()
        const utterance = new SpeechSynthesisUtterance(spokenBall(number))
        utterance.rate = 0.92
        window.speechSynthesis.speak(utterance)
      }
      return Message.CompletedSideEffect()
    })
)

export const TriggerPrint = Command.make(
  'TriggerPrint',
  {
    args: {},
  },
  () =>
    Effect.sync(() => {
      if (typeof window !== 'undefined') {
        window.print()
      }
      return Message.CompletedSideEffect()
    })
)
