import { initialCardMarks, TOTAL_CELLS } from '@bingo/domain'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Random from 'effect/Random'
import * as Schema from 'effect/Schema'

import { ApplyTheme, AUTH_STATUS_URL, PREFS_STORAGE_KEY } from './command'
import { Message } from './message'
import { AuthStatus, AuthStatusJsonString, LocalPrefs, LocalPrefsJsonString, Model, SharedGameState } from './model'
import { currentRoom, roomUrl } from './room'
import { gameClient } from './rpc'
import { subscriptions } from './subscription'
import { update } from './update'
import type { Transition } from './update'
import { view } from './view'

export const Flags = Schema.Struct({
  maybeGame: Schema.Option(SharedGameState),
  maybePrefs: Schema.Option(LocalPrefs),
  authStatus: AuthStatus,
  authUnavailable: Schema.optional(Schema.Boolean),
  initialPrintBaseSeed: Schema.Number,
})
export type Flags = typeof Flags.Type

const loadAuthStatus = Effect.tryPromise(() => fetch(roomUrl(AUTH_STATUS_URL))).pipe(
  Effect.filterOrFail(
    (response) => response.ok,
    () => 'status-unavailable'
  ),
  Effect.flatMap((response) => Effect.tryPromise(() => response.text())),
  Effect.flatMap(Schema.decodeEffect(AuthStatusJsonString)),
  Effect.option
)

const loadSharedGame = Effect.scoped(Effect.flatMap(gameClient(), (client) => client.readGame())).pipe(Effect.option)

const loadPrefs = Effect.try(() => localStorage.getItem(PREFS_STORAGE_KEY)).pipe(
  Effect.flatMap(Schema.decodeUnknownEffect(LocalPrefsJsonString)),
  Effect.option
)

export const flags: Effect.Effect<Flags> = Effect.gen(function* loadFlags() {
  const initialPrintBaseSeed = yield* Random.nextIntBetween(1000, 999_999)
  const maybePrefs = yield* loadPrefs
  const status = yield* loadAuthStatus
  const authStatus = Option.getOrElse(status, () => ({
    callerAuthenticated: false,
    viewerAuthenticated: false,
    inviteRequired: true,
  }))
  const maybeGame = authStatus.viewerAuthenticated ? yield* loadSharedGame : Option.none<SharedGameState>()
  return { maybeGame, maybePrefs, authStatus, initialPrintBaseSeed, authUnavailable: Option.isNone(status) }
})

export const init = (loadedFlags: Flags): Required<Transition> => {
  const fallbackMask = initialCardMarks()

  const theme = Option.match(loadedFlags.maybePrefs, {
    onNone: () => 'felt' as const,
    onSome: (prefs) => prefs.theme,
  })

  const syncedGame = Option.getOrElse(loadedFlags.maybeGame, () => ({
    calledNumbers: [],
    patternId: 'free-play' as const,
    customPatternMask: fallbackMask,
  }))

  const model: Model = {
    activeTab:
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('view') === 'caller' &&
      loadedFlags.authStatus.callerAuthenticated
        ? 'caller'
        : 'live',
    nameDraft: null,
    nameError: null,
    renaming: false,
    roomId: currentRoom(),
    singleRoom: loadedFlags.authStatus.singleRoom ?? false,
    hostToken: typeof window === 'undefined' ? null : new URLSearchParams(window.location.hash.slice(1)).get('host'),
    hostLink: null,
    issuingLink: false,
    hostCopied: null,
    createdRoom: Option.none(),
    creatingRoom: false,
    roomError: Option.none(),
    inviteCopied: Option.none(),
    theme,
    syncedGame,
    pendingWrites: [],
    calledNumbers: syncedGame.calledNumbers,
    patternId: syncedGame.patternId,
    customPatternMask:
      syncedGame.customPatternMask.length === TOTAL_CELLS ? syncedGame.customPatternMask : fallbackMask,
    voiceEnabled: Option.match(loadedFlags.maybePrefs, {
      onNone: () => false,
      onSome: (prefs) => prefs.voiceEnabled,
    }),
    showCalledOnly: Option.match(loadedFlags.maybePrefs, {
      onNone: () => false,
      onSome: (prefs) => prefs.showCalledOnly,
    }),
    confirmingNewGame: false,
    printBaseSeed: Option.match(loadedFlags.maybePrefs, {
      onNone: () => loadedFlags.initialPrintBaseSeed,
      onSome: (prefs) => prefs.printBaseSeed,
    }),
    printCount: Option.match(loadedFlags.maybePrefs, {
      onNone: () => 4 as const,
      onSome: (prefs) => prefs.printCount,
    }),
    syncConnected: Option.isSome(loadedFlags.maybeGame),
    callerAuthenticated: loadedFlags.authStatus.callerAuthenticated,
    viewerAuthenticated: loadedFlags.authStatus.viewerAuthenticated,
    inviteRequired: loadedFlags.authStatus.inviteRequired,
    pinInput: '',
    inviteInput: '',
    authError: loadedFlags.authUnavailable
      ? Option.some('Could not check your room. Reload the page or enter your code to try again.')
      : Option.none(),
    authSubmitting: false,
  }

  return {
    model,
    commands: [ApplyTheme.make({ theme })],
  }
}

export { Message, Model, subscriptions, update, view }
