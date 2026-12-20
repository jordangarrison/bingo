import { CreatedRoom, GamePatternId } from '@bingo/domain'
import * as Schema from 'effect/Schema'
import { UiSchema } from 'effect/ui'

import { ActiveTab, AuthStatus, PrintCount, SharedGameState, ThemeId } from './model'

export const Message = UiSchema.TaggedEnum({
  ChangedRoomName: { value: Schema.String },
  SubmittedRoomName: {},
  RoomRenamed: { game: SharedGameState },
  RenameFailed: { locked: Schema.Boolean },
  ClickedCreateRoom: {},
  RoomCreated: { room: CreatedRoom },
  RoomCreationFailed: { reason: Schema.String },
  DismissedRoomDetails: {},
  ClickedCopyInvite: {},
  InviteCopied: { copied: Schema.Boolean },
  SelectedTab: { tab: ActiveTab },
  SelectedTheme: { theme: ThemeId },
  ToggledShowCalledOnly: {},
  ReceivedSyncedGame: { game: SharedGameState },
  ChangedSyncConnection: { connected: Schema.Boolean },
  ChangedPinInput: { value: Schema.String },
  SubmittedCallerPin: {},
  ChangedInviteInput: { value: Schema.String },
  SubmittedInviteCode: {},
  ClickedLockCaller: {},
  SucceededAuth: { status: AuthStatus },
  FailedAuth: { error: Schema.String },
  SavedGame: { game: SharedGameState },
  FailedGameWrite: {},
  RejectedCallerWrite: {},
  ClickedDrawBall: {},
  DrewBall: { number: Schema.Number },
  ToggledBoardNumber: { number: Schema.Number },
  ClickedUndoLastCall: {},
  ClickedNewGame: {},
  ConfirmedNewGame: {},
  CancelledNewGame: {},
  SelectedPattern: { patternId: GamePatternId },
  ToggledCustomPatternCell: { index: Schema.Number },
  ToggledVoice: {},
  SelectedPrintCount: { count: PrintCount },
  ClickedShufflePrintCards: {},
  GeneratedPrintBaseSeed: { seed: Schema.Number },
  ClickedPrintSheet: {},
  CompletedSideEffect: {},
})

export type Message = typeof Message.Type
