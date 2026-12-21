import * as Option from 'effect/Option'
import { describe, expect, it } from 'vitest'

import { init, Message, update } from '../apps/web/src/main'
import { toSharedGameState } from '../apps/web/src/model'

const makeInitialModel = (callerAuthenticated = true) =>
  init({
    maybeGame: Option.none(),
    maybePrefs: Option.none(),
    authStatus: {
      callerAuthenticated,
      viewerAuthenticated: true,
      inviteRequired: false,
    },
    initialPrintBaseSeed: 54_321,
  }).model

describe('bingo update state machine', () => {
  it('only requests host links as a main caller and hides late responses after locking', () => {
    const request = Message.ClickedIssueHostLink()
    expect(update(makeInitialModel(false), request).commands).toBeUndefined()
    expect(update({ ...makeInitialModel(), roomId: 'other' }, request).commands).toBeUndefined()
    const pending = update(makeInitialModel(), request)
    expect(pending.commands).toHaveLength(1)
    expect(update(pending.model, request).commands).toBeUndefined()
    const issued = Message.HostLinkIssued({ url: 'https://example.org/#host=test' })
    expect(update(pending.model, issued).model.hostLink).toBe(issued.url)
    const locked = update(pending.model, Message.ClickedLockCaller()).model
    expect(update(locked, issued).model.hostLink).toBeNull()
  })

  it('keeps pending calls when the caller renames a room', () => {
    const draft = { ...makeInitialModel(), nameDraft: 'Snow Day' }
    expect(update({ ...draft, callerAuthenticated: false }, Message.SubmittedRoomName()).commands).toBeUndefined()
    const called = update(draft, Message.DrewBall({ number: 14 })).model
    const saving = update(called, Message.SubmittedRoomName())
    expect(saving.commands).toHaveLength(1)
    const game = { ...draft.syncedGame, roomName: 'Snow Day', revision: 1 }
    const renamed = update(saving.model, Message.RoomRenamed({ game })).model
    expect(renamed.calledNumbers).toEqual([14])
    expect(renamed.pendingWrites).toEqual(['board'])
    expect(renamed.syncedGame.roomName).toBe('Snow Day')
  })

  it('blocks caller mutations until caller PIN is unlocked', () => {
    const locked = makeInitialModel(false)
    expect(update(locked, Message.DrewBall({ number: 14 })).model.calledNumbers).toEqual([])
    expect(update(locked, Message.ToggledBoardNumber({ number: 52 })).model.calledNumbers).toEqual([])

    const unlocked = update(
      locked,
      Message.SucceededAuth({
        status: { callerAuthenticated: true, viewerAuthenticated: true, inviteRequired: false },
      })
    ).model
    expect(unlocked.callerAuthenticated).toBe(true)
    expect(update(unlocked, Message.DrewBall({ number: 14 })).model.calledNumbers).toEqual([14])
  })

  it('locks caller controls when server rejects a write with 401', () => {
    const unlocked = makeInitialModel(true)
    const rejected = update(unlocked, Message.RejectedCallerWrite()).model
    expect(rejected.callerAuthenticated).toBe(false)
    expect(Option.isSome(rejected.authError)).toBe(true)
  })

  it('draws, manually toggles, and undoes called balls when unlocked', () => {
    const initial = makeInitialModel(true)
    expect(initial.activeTab).toBe('live')

    const afterDraw = update(initial, Message.DrewBall({ number: 14 }))
    expect(afterDraw.model.calledNumbers).toEqual([14])
    expect(afterDraw.commands).toHaveLength(1)

    const afterManual = update(afterDraw.model, Message.ToggledBoardNumber({ number: 52 }))
    expect(afterManual.model.calledNumbers).toEqual([14, 52])

    const afterUnmark = update(afterManual.model, Message.ToggledBoardNumber({ number: 14 }))
    expect(afterUnmark.model.calledNumbers).toEqual([52])

    const afterUndo = update(afterUnmark.model, Message.ClickedUndoLastCall())
    expect(afterUndo.model.calledNumbers).toEqual([])
  })

  it('requires confirmation before clearing an active game', () => {
    const started = update(makeInitialModel(true), Message.DrewBall({ number: 7 })).model

    const asked = update(started, Message.ClickedNewGame()).model
    expect(asked.confirmingNewGame).toBe(true)
    expect(asked.calledNumbers).toEqual([7])

    const cancelled = update(asked, Message.CancelledNewGame()).model
    expect(cancelled.confirmingNewGame).toBe(false)
    expect(cancelled.calledNumbers).toEqual([7])

    const confirmed = update(asked, Message.ConfirmedNewGame()).model
    expect(confirmed.confirmingNewGame).toBe(false)
    expect(confirmed.calledNumbers).toEqual([])
  })

  it.each(['snowflake', 'candy-cane', 'star'] as const)('keeps calls when selecting %s', (patternId) => {
    const drawn = update(makeInitialModel(), Message.DrewBall({ number: 14 })).model
    const selected = update(drawn, Message.SelectedPattern({ patternId }))
    expect(selected.model).toMatchObject({ patternId, calledNumbers: [14] })
    expect(selected.commands?.[0]).toMatchObject({
      args: { patternOnly: true, game: { patternId, calledNumbers: [14] } },
    })
  })

  it('switches to custom pattern when toggling a cell on the pattern grid', () => {
    const initial = makeInitialModel(true)
    const preset = update(initial, Message.SelectedPattern({ patternId: 'four-corners' })).model
    expect(preset.patternId).toBe('four-corners')

    const custom = update(preset, Message.ToggledCustomPatternCell({ index: 2 })).model
    expect(custom.patternId).toBe('custom')
    expect(custom.customPatternMask[2]).toBe(true)
  })

  it('keeps calls through a late initial snapshot and rapid pattern edits', () => {
    const initial = makeInitialModel()
    const called = update(initial, Message.DrewBall({ number: 14 })).model
    const stale = update(called, Message.ReceivedSyncedGame({ game: toSharedGameState(initial) })).model
    const preset = update(stale, Message.SelectedPattern({ patternId: 'four-corners' }))
    expect(preset.model.calledNumbers).toEqual([14])
    expect(preset.commands?.[0]).toMatchObject({
      mode: 'queue',
      args: { patternOnly: true, game: { calledNumbers: [14] } },
    })

    const first = update(preset.model, Message.ToggledCustomPatternCell({ index: 1 })).model
    const echo = update(first, Message.ReceivedSyncedGame({ game: toSharedGameState(preset.model) })).model
    const second = update(echo, Message.ToggledCustomPatternCell({ index: 2 }))
    expect(second.model.calledNumbers).toEqual([14])
    expect(second.model.customPatternMask.slice(0, 5)).toEqual([true, true, true, false, true])
    expect(second.commands?.[0]).toMatchObject({
      mode: 'queue',
      args: { patternOnly: true, game: { calledNumbers: [14], customPatternMask: second.model.customPatternMask } },
    })
  })

  it('reconciles queued saves with newer broadcasts without losing the next edit', () => {
    const draw = update(makeInitialModel(), Message.DrewBall({ number: 14 }))
    expect(draw.commands?.[0]).toMatchObject({ mode: 'queue', args: { patternOnly: false } })
    const preset = update(draw.model, Message.SelectedPattern({ patternId: 'four-corners' })).model
    const custom = update(preset, Message.ToggledCustomPatternCell({ index: 2 })).model

    const drawn = { ...toSharedGameState(draw.model), revision: 1 }
    const saved = { ...toSharedGameState(preset), revision: 2 }
    const newer = { ...saved, calledNumbers: [14, 52], revision: 3 }
    const broadcast = update(custom, Message.ReceivedSyncedGame({ game: newer })).model
    const acknowledged = update(broadcast, Message.SavedGame({ game: drawn })).model
    expect(acknowledged.calledNumbers).toEqual([14, 52])
    const pending = update(acknowledged, Message.SavedGame({ game: saved })).model
    expect(pending.patternId).toBe('custom')
    expect(pending.customPatternMask[2]).toBe(true)

    const final = { ...toSharedGameState(pending), revision: 4 }
    const settled = update(pending, Message.SavedGame({ game: final })).model
    const late = update(settled, Message.ReceivedSyncedGame({ game: drawn })).model
    expect(late.calledNumbers).toEqual([14, 52])
    expect(late.patternId).toBe('custom')
    const reset = update(late, Message.ReceivedSyncedGame({ game: { ...final, calledNumbers: [], revision: 5 } })).model
    expect(reset.calledNumbers).toEqual([])
  })

  it('rolls back failed writes to the last server snapshot and resumes sync', () => {
    const game = { ...toSharedGameState(makeInitialModel()), calledNumbers: [11], revision: 1 }
    const synced = update(makeInitialModel(), Message.ReceivedSyncedGame({ game })).model
    const drawn = update(synced, Message.DrewBall({ number: 19 })).model
    const failed = update(drawn, Message.FailedGameWrite()).model
    expect(failed.calledNumbers).toEqual([11])
    expect(failed.syncConnected).toBe(false)
    const edited = update(failed, Message.SelectedPattern({ patternId: 'gift' })).model
    const rejected = update(edited, Message.RejectedCallerWrite()).model
    expect(rejected.patternId).toBe(game.patternId)
    expect(rejected.callerAuthenticated).toBe(false)
    const next = { ...game, patternId: 'tree' as const, calledNumbers: [11, 22], revision: 2 }
    const resumed = update(rejected, Message.ReceivedSyncedGame({ game: next })).model
    expect(resumed.calledNumbers).toEqual([11, 22])
    expect(resumed.patternId).toBe('tree')
  })

  it('switches color schemes and toggles called-only filter', () => {
    const initial = makeInitialModel(false)
    expect(initial.theme).toBe('felt')

    const switched = update(initial, Message.SelectedTheme({ theme: 'high-contrast' }))
    expect(switched.model.theme).toBe('high-contrast')
    expect(switched.commands).toHaveLength(2)

    const filtered = update(switched.model, Message.ToggledShowCalledOnly())
    expect(filtered.model.showCalledOnly).toBe(true)
    expect(filtered.commands).toHaveLength(1)
  })

  it('applies synced SQLite updates from SSE', () => {
    const initial = makeInitialModel(false)
    const synced = update(
      initial,
      Message.ReceivedSyncedGame({
        game: {
          calledNumbers: [3, 19, 44],
          patternId: 'x-pattern',
          customPatternMask: initial.customPatternMask,
        },
      })
    ).model

    expect(synced.calledNumbers).toEqual([3, 19, 44])
    expect(synced.patternId).toBe('x-pattern')
    expect(synced.syncConnected).toBe(true)
  })

  it('announces drawn balls only when voice is enabled', () => {
    const silent = makeInitialModel(true)
    const silentDraw = update(silent, Message.DrewBall({ number: 33 }))
    expect(silentDraw.commands).toHaveLength(1)

    const voiced = update(silent, Message.ToggledVoice()).model
    const voicedDraw = update(voiced, Message.DrewBall({ number: 33 }))
    expect(voicedDraw.commands).toHaveLength(2)
  })
})
