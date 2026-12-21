import { patternMaskFor, remainingNumbers, toggleMaskCell, TOTAL_CELLS } from '@bingo/domain'
import * as Array from 'effect/Array'
import * as Option from 'effect/Option'
import { evolve as modifyFields } from 'effect/Struct'
import type { Command } from 'effect/ui'

import {
  AnnounceBall,
  ApplyTheme,
  DrawRandomBall,
  GeneratePrintSeed,
  LogoutCaller,
  RenameRoom,
  ScrollToTop,
  persistSharedGameCommand,
  saveLocalPrefsCommand,
  SubmitCallerPin,
  SubmitInviteCode,
  TriggerPrint,
} from './command'
import { Message } from './message'
import type { Model } from './model'
import { CreateRoom, CopyInvite, CopyHostLink, IssueHostLink } from './room'

export interface Transition {
  model: Model
  commands?: readonly Command.Command<Message>[]
}

const saveGame = (model: Model, change: 'board' | 'pattern', announce?: number): Transition => {
  const save = persistSharedGameCommand(model, change === 'pattern')
  return {
    model: { ...model, pendingWrites: Array.append(model.pendingWrites, change) },
    commands: model.voiceEnabled && announce !== undefined ? [save, AnnounceBall.make({ number: announce })] : [save],
  }
}

// RPC replies and SSE snapshots can arrive in either order. Keep the newest
// server state, but show local edits until their queued writes finish.
const reconcile = (model: Model, game: Model['syncedGame'], pendingWrites = model.pendingWrites): Model => {
  const syncedGame = (game.revision ?? 0) < (model.syncedGame.revision ?? 0) ? model.syncedGame : game
  return {
    ...model,
    syncedGame,
    pendingWrites,
    calledNumbers: Array.contains(pendingWrites, 'board') ? model.calledNumbers : syncedGame.calledNumbers,
    patternId: pendingWrites.length > 0 ? model.patternId : syncedGame.patternId,
    customPatternMask:
      pendingWrites.length > 0 || syncedGame.customPatternMask.length !== TOTAL_CELLS
        ? model.customPatternMask
        : syncedGame.customPatternMask,
  }
}

export const update = (model: Model, message: Message): Transition =>
  Message.match(message, {
    ChangedRoomName: ({ value }) => ({ model: { ...model, nameDraft: value, nameError: null } }),
    SubmittedRoomName: () => {
      const name = model.nameDraft?.trim()
      if (!model.callerAuthenticated || model.renaming || !name || name === model.syncedGame.roomName) {
        return { model }
      }
      return { model: { ...model, renaming: true, nameError: null }, commands: [RenameRoom.make({ name })] }
    },
    RoomRenamed: ({ game }) => ({ model: { ...reconcile(model, game), renaming: false, nameDraft: null } }),
    RenameFailed: ({ locked }) => ({
      model: locked
        ? {
            ...model,
            callerAuthenticated: false,
            hostLink: null,
            issuingLink: false,
            createdRoom: Option.none(),
            renaming: false,
            nameDraft: null,
            authError: Option.some('Enter the Caller PIN to rename this room.'),
          }
        : { ...model, renaming: false, nameError: 'Could not save the room name. Please try again.' },
    }),
    ClickedIssueHostLink: () => {
      if (!model.callerAuthenticated || model.roomId !== '' || model.issuingLink || model.hostLink) {
        return { model }
      }
      return { model: { ...model, issuingLink: true, roomError: Option.none() }, commands: [IssueHostLink.make()] }
    },
    HostLinkIssued: ({ url }) => ({
      model: {
        ...model,
        issuingLink: false,
        hostLink: model.issuingLink && model.callerAuthenticated ? url : null,
        hostCopied: null,
      },
    }),
    HostLinkFailed: () => ({
      model: { ...model, issuingLink: false, roomError: Option.some('Could not create the host link. Try again.') },
    }),
    ClickedCopyHostLink: () =>
      model.hostLink ? { model, commands: [CopyHostLink.make({ url: model.hostLink })] } : { model },
    HostLinkCopied: ({ copied }) => ({ model: { ...model, hostCopied: copied } }),
    DismissedHostLink: () => ({ model: { ...model, hostLink: null, hostCopied: null } }),
    ClickedCreateRoom: () => {
      if (
        (model.hostToken === null && (!model.callerAuthenticated || model.singleRoom)) ||
        model.creatingRoom ||
        Option.isSome(model.createdRoom)
      ) {
        return { model }
      }
      return {
        model: { ...model, creatingRoom: true, roomError: Option.none() },
        commands: [CreateRoom.make({ token: model.hostToken })],
      }
    },
    RoomCreated: ({ room }) => ({
      model: {
        ...model,
        creatingRoom: false,
        createdRoom:
          model.callerAuthenticated || (model.hostToken !== null && model.creatingRoom)
            ? Option.some(room)
            : Option.none(),
        inviteCopied: Option.none(),
      },
    }),
    RoomCreationFailed: ({ reason }) => ({ model: { ...model, creatingRoom: false, roomError: Option.some(reason) } }),
    DismissedRoomDetails: () => ({
      model: { ...model, createdRoom: Option.none(), hostToken: null, inviteCopied: Option.none() },
    }),
    ClickedCopyInvite: () =>
      Option.match(model.createdRoom, {
        onNone: () => ({ model }),
        onSome: (room) => ({ model, commands: [CopyInvite.make({ code: room.inviteCode })] }),
      }),
    InviteCopied: ({ copied }) => ({ model: { ...model, inviteCopied: Option.some(copied) } }),
    SelectedTab: ({ tab }) => ({
      commands: [ScrollToTop.make()],
      model: modifyFields(model, {
        activeTab: () => tab,
        confirmingNewGame: () => false,
        authError: () => Option.none(),
      }),
    }),

    SelectedTheme: ({ theme }) => {
      const nextModel = modifyFields(model, { theme: () => theme })
      return {
        model: nextModel,
        commands: [ApplyTheme.make({ theme }), saveLocalPrefsCommand(nextModel)],
      }
    },

    ToggledShowCalledOnly: () => {
      const nextModel = modifyFields(model, { showCalledOnly: (value) => !value })
      return {
        model: nextModel,
        commands: [saveLocalPrefsCommand(nextModel)],
      }
    },

    ReceivedSyncedGame: ({ game }) => ({
      model: { ...reconcile(model, game), syncConnected: true },
    }),

    SavedGame: ({ game }) => ({
      model: reconcile(model, game, Array.drop(model.pendingWrites, 1)),
    }),

    FailedGameWrite: () => ({
      model: { ...reconcile(model, model.syncedGame, Array.drop(model.pendingWrites, 1)), syncConnected: false },
    }),

    ChangedSyncConnection: ({ connected }) => ({
      model: modifyFields(model, { syncConnected: () => connected }),
    }),

    ChangedPinInput: ({ value }) => ({
      model: modifyFields(model, {
        pinInput: () => value,
        authError: () => Option.none(),
      }),
    }),

    SubmittedCallerPin: () => {
      const trimmed = model.pinInput.trim()
      if (trimmed.length === 0 || model.authSubmitting) {
        return { model }
      }
      return {
        model: modifyFields(model, {
          authSubmitting: () => true,
          authError: () => Option.none(),
        }),
        commands: [SubmitCallerPin.make({ pin: trimmed })],
      }
    },

    ChangedInviteInput: ({ value }) => ({
      model: modifyFields(model, {
        inviteInput: () => value,
        authError: () => Option.none(),
      }),
    }),

    SubmittedInviteCode: () => {
      const trimmed = model.inviteInput.trim()
      if (trimmed.length === 0 || model.authSubmitting) {
        return { model }
      }
      return {
        model: modifyFields(model, {
          authSubmitting: () => true,
          authError: () => Option.none(),
        }),
        commands: [SubmitInviteCode.make({ code: trimmed })],
      }
    },

    ClickedLockCaller: () => ({
      model: modifyFields(model, {
        nameDraft: () => null,
        nameError: () => null,
        hostLink: () => null,
        issuingLink: () => false,
        createdRoom: () => Option.none(),
        callerAuthenticated: () => false,
        confirmingNewGame: () => false,
      }),
      commands: [LogoutCaller.make({})],
    }),

    SucceededAuth: ({ status }) => ({
      model: modifyFields(model, {
        callerAuthenticated: () => status.callerAuthenticated,
        viewerAuthenticated: () => status.viewerAuthenticated,
        inviteRequired: () => status.inviteRequired,
        pinInput: () => '',
        inviteInput: () => '',
        authError: () => Option.none(),
        authSubmitting: () => false,
      }),
    }),

    FailedAuth: ({ error }) => ({
      model: modifyFields(model, {
        authError: () => Option.some(error),
        authSubmitting: () => false,
      }),
    }),

    RejectedCallerWrite: () => ({
      model: modifyFields(reconcile(model, model.syncedGame, Array.drop(model.pendingWrites, 1)), {
        nameDraft: () => null,
        nameError: () => null,
        hostLink: () => null,
        issuingLink: () => false,
        createdRoom: () => Option.none(),
        creatingRoom: () => false,
        callerAuthenticated: () => false,
        authError: () => Option.some('Caller session locked. Enter the Caller PIN to continue.'),
      }),
    }),

    ClickedDrawBall: () => {
      const pool = remainingNumbers(model.calledNumbers)
      if (!model.callerAuthenticated || pool.length === 0) {
        return { model }
      }
      return {
        model: modifyFields(model, { confirmingNewGame: () => false }),
        commands: [DrawRandomBall.make({ pool })],
      }
    },

    DrewBall: ({ number }) => {
      if (!model.callerAuthenticated || Array.contains(model.calledNumbers, number)) {
        return { model }
      }
      const nextModel = modifyFields(model, {
        calledNumbers: (called) => Array.append(called, number),
        confirmingNewGame: () => false,
      })
      return saveGame(nextModel, 'board', number)
    },

    ToggledBoardNumber: ({ number }) => {
      if (!model.callerAuthenticated) {
        return { model }
      }
      const alreadyCalled = Array.contains(model.calledNumbers, number)
      const nextModel = modifyFields(model, {
        calledNumbers: (called) =>
          alreadyCalled ? Array.filter(called, (item) => item !== number) : Array.append(called, number),
        confirmingNewGame: () => false,
      })
      return saveGame(nextModel, 'board', alreadyCalled ? undefined : number)
    },

    ClickedUndoLastCall: () => {
      if (!model.callerAuthenticated || model.calledNumbers.length === 0) {
        return { model }
      }
      const nextModel = modifyFields(model, {
        calledNumbers: (called) => Array.dropRight(called, 1),
        confirmingNewGame: () => false,
      })
      return saveGame(nextModel, 'board')
    },

    ClickedNewGame: () => {
      if (!model.callerAuthenticated || model.calledNumbers.length === 0) {
        return { model }
      }
      return {
        model: modifyFields(model, { confirmingNewGame: () => true }),
      }
    },

    ConfirmedNewGame: () => {
      if (!model.callerAuthenticated) {
        return { model }
      }
      const nextModel = modifyFields(model, {
        calledNumbers: () => [],
        confirmingNewGame: () => false,
      })
      return saveGame(nextModel, 'board')
    },

    CancelledNewGame: () => ({
      model: modifyFields(model, { confirmingNewGame: () => false }),
    }),

    SelectedPattern: ({ patternId }) => {
      if (!model.callerAuthenticated) {
        return { model }
      }
      const nextModel = modifyFields(model, { patternId: () => patternId })
      return saveGame(nextModel, 'pattern')
    },

    ToggledCustomPatternCell: ({ index }) => {
      if (!model.callerAuthenticated) {
        return { model }
      }
      const currentMask = patternMaskFor(model.patternId, model.customPatternMask)
      const nextMask = toggleMaskCell(currentMask, index)
      const nextModel = modifyFields(model, {
        patternId: () => 'custom' as const,
        customPatternMask: () => nextMask,
      })
      return saveGame(nextModel, 'pattern')
    },

    ToggledVoice: () => {
      const nextModel = modifyFields(model, { voiceEnabled: (enabled) => !enabled })
      return { model: nextModel, commands: [saveLocalPrefsCommand(nextModel)] }
    },

    SelectedPrintCount: ({ count }) => {
      const nextModel = modifyFields(model, { printCount: () => count })
      return { model: nextModel, commands: [saveLocalPrefsCommand(nextModel)] }
    },

    ClickedShufflePrintCards: () => ({
      model,
      commands: [GeneratePrintSeed.make({})],
    }),

    GeneratedPrintBaseSeed: ({ seed }) => {
      const nextModel = modifyFields(model, { printBaseSeed: () => seed })
      return { model: nextModel, commands: [saveLocalPrefsCommand(nextModel)] }
    },

    ClickedPrintSheet: () => ({
      model,
      commands: [TriggerPrint.make({})],
    }),

    CompletedSideEffect: () => ({ model }),
  })
