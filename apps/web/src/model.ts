import { CreatedRoom, GamePatternId, SharedGameState } from '@bingo/domain'
import * as Schema from 'effect/Schema'

export const ActiveTab = Schema.Literals(['live', 'caller', 'rooms', 'print', 'tv'])
export type ActiveTab = typeof ActiveTab.Type

export const ThemeId = Schema.Literals(['noel', 'snow', 'felt', 'parchment', 'high-contrast', 'hearth'])
export type ThemeId = typeof ThemeId.Type

export const PrintCount = Schema.Literals([2, 4, 6, 8, 12])
export type PrintCount = typeof PrintCount.Type

export { AuthStatus, AuthStatusJsonString, SharedGameState, SharedGameStateJsonString } from '@bingo/domain'
export const LocalPrefs = Schema.Struct({
  theme: ThemeId,
  voiceEnabled: Schema.Boolean,
  showCalledOnly: Schema.Boolean,
  printBaseSeed: Schema.Number,
  printCount: PrintCount,
})
export type LocalPrefs = typeof LocalPrefs.Type

export const LocalPrefsJsonString = Schema.fromJsonString(LocalPrefs)

export const Model = Schema.Struct({
  activeTab: ActiveTab,
  nameDraft: Schema.NullOr(Schema.String),
  renaming: Schema.Boolean,
  nameError: Schema.NullOr(Schema.String),
  roomId: Schema.String,
  singleRoom: Schema.Boolean,
  hostToken: Schema.NullOr(Schema.String),
  hostLink: Schema.NullOr(Schema.String),
  issuingLink: Schema.Boolean,
  hostCopied: Schema.NullOr(Schema.Boolean),
  createdRoom: Schema.Option(CreatedRoom),
  creatingRoom: Schema.Boolean,
  roomError: Schema.Option(Schema.String),
  inviteCopied: Schema.Option(Schema.Boolean),
  theme: ThemeId,
  calledNumbers: Schema.Array(Schema.Number),
  patternId: GamePatternId,
  customPatternMask: Schema.Array(Schema.Boolean),
  voiceEnabled: Schema.Boolean,
  showCalledOnly: Schema.Boolean,
  confirmingNewGame: Schema.Boolean,
  printBaseSeed: Schema.Number,
  printCount: PrintCount,
  syncConnected: Schema.Boolean,
  syncedGame: SharedGameState,
  pendingWrites: Schema.Array(Schema.Literals(['board', 'pattern'])),
  callerAuthenticated: Schema.Boolean,
  viewerAuthenticated: Schema.Boolean,
  inviteRequired: Schema.Boolean,
  pinInput: Schema.String,
  inviteInput: Schema.String,
  authError: Schema.Option(Schema.String),
  authSubmitting: Schema.Boolean,
})
export type Model = typeof Model.Type

export const toSharedGameState = (model: Model): SharedGameState => ({
  calledNumbers: model.calledNumbers,
  patternId: model.patternId,
  customPatternMask: model.customPatternMask,
})

export const toLocalPrefs = (model: Model): LocalPrefs => ({
  theme: model.theme,
  voiceEnabled: model.voiceEnabled,
  showCalledOnly: model.showCalledOnly,
  printBaseSeed: model.printBaseSeed,
  printCount: model.printCount,
})
