import { MAX_ROOM_NAME_LENGTH } from '@bingo/domain'
import * as Option from 'effect/Option'
import type { View } from 'effect/ui'
import type { Html } from 'effect/ui/html'

import { Message } from '../message'
import type { Model } from '../model'
import { inviteUrl, roomUrl } from '../room'
import { inviteQr } from './invite-qr'

export const roomLabel = (roomId: string): string => (roomId === '' ? 'Main room' : `Room · ${roomId.slice(0, 6)}`)
const button = 'rounded-xl font-bold px-4 py-3 text-center disabled:opacity-50'
const secondary = `theme-btn-secondary border ${button}`
const primary = `theme-btn-primary ${button}`

const shareHosting = (model: Model, h: Html.H<Message>) =>
  h.section.class('flex flex-col gap-3 border-t pt-4 mt-2').children(
    h.h3.class('font-display text-xl font-bold').children('Invite someone to host'),
    h.p
      .class('theme-text-muted text-sm')
      .children('Anyone with this link can start one separate game within 24 hours. Share it privately.'),
    ...(model.hostLink
      ? [
          h.input
            .attr('aria-label', 'Single-use host link')
            .attr('readonly', '')
            .class('theme-tile border rounded-xl p-3 select-all')
            .value(model.hostLink),
          h.button
            .class(secondary)
            .on('click', Message.ClickedCopyHostLink())
            .children(model.hostCopied ? 'Host link copied' : 'Copy host link'),
          ...(model.hostCopied === false
            ? [h.p.attr('role', 'status').children('Select and copy the link above.')]
            : []),
          h.button.class('text-sm underline').on('click', Message.DismissedHostLink()).children('Hide link'),
        ]
      : [
          h.button
            .class(secondary)
            .disabled(model.issuingLink)
            .on('click', Message.ClickedIssueHostLink())
            .children(model.issuingLink ? 'Creating link…' : 'Create host link'),
        ])
  )

const creationPanel = (model: Model, h: Html.H<Message>) => {
  if (model.hostToken !== null && Option.isNone(model.createdRoom)) {
    return h.div.class('flex flex-col gap-4').children(
      h.h1.class('font-display text-3xl font-bold').children('Host a game'),
      h.p.children('Create your own Bingo room. You’ll get a caller PIN and a QR code to share with players.'),
      h.p.class('theme-text-muted text-sm').children('This link works once. Save your room details after you start.'),
      h.button
        .class(primary)
        .disabled(model.creatingRoom)
        .on('click', Message.ClickedCreateRoom())
        .children(model.creatingRoom ? 'Creating room…' : 'Create my room'),
      ...Option.toArray(Option.map(model.roomError, (reason) => h.p.attr('role', 'alert').children(reason))),
      h.a.attr('href', '/').class('text-center underline').children('Back to Bingo')
    )
  }
  if (!model.callerAuthenticated && model.hostToken === null) {
    return h.div.class('flex flex-col gap-3').children(
      h.h2.class('font-display text-2xl font-bold').children('Host another game'),
      h.p.class('theme-text-muted').children('Unlock the caller controls to create a separate room.'),
      h.button
        .class(secondary)
        .on('click', Message.SelectedTab({ tab: 'caller' }))
        .children('Go to caller')
    )
  }
  return Option.match(model.createdRoom, {
    onNone: () =>
      h.div.class('flex flex-col gap-3').children(
        h.h2.class('font-display text-2xl font-bold').children('Host another game'),
        h.p
          .class('theme-text-muted')
          .children('Start a separate board with its own room code and caller PIN. Your current game stays open.'),
        h.button
          .class(primary)
          .disabled(model.creatingRoom)
          .on('click', Message.ClickedCreateRoom())
          .children(model.creatingRoom ? 'Creating room…' : 'Create room'),
        ...Option.toArray(Option.map(model.roomError, (reason) => h.p.attr('role', 'alert').children(reason))),
        ...(model.roomId === '' ? [shareHosting(model, h)] : [])
      ),
    onSome: (room) =>
      h.div.class('flex flex-col gap-3').children(
        h.h2.class('font-display text-2xl font-bold').children(`${roomLabel(room.roomId)} is ready`),
        h.p
          .class('theme-text-muted text-sm')
          .children('Save these codes before closing this page. Only the caller needs the PIN.'),
        h.div
          .class('grid grid-cols-2 gap-3')
          .children(
            h.div
              .class('theme-tile rounded-xl p-3')
              .children(
                h.p.class('text-sm theme-text-muted').children('Room code'),
                h.strong.class('text-xl tabular-nums select-all break-all').children(room.inviteCode)
              ),
            h.details
              .class('theme-tile rounded-xl p-3')
              .children(
                h.summary.class('text-sm cursor-pointer font-semibold').children('Caller PIN'),
                h.strong.class('text-xl tabular-nums select-all break-all').children(room.callerPin)
              )
          ),
        h.a
          .class(primary)
          .attr('target', '_blank')
          .attr('rel', 'noopener')
          .attr(
            'href',
            model.hostToken === null ? roomUrl('/', room.roomId) : `${roomUrl('/', room.roomId)}&view=caller`
          )
          .children('Open room in a new tab ↗'),
        inviteQr(inviteUrl(room.inviteCode), h),
        h.button.class(secondary).on('click', Message.ClickedCopyInvite()).children('Copy player link'),
        h.p
          .attr('role', 'status')
          .class('text-sm theme-text-muted break-all select-all')
          .children(
            Option.match(model.inviteCopied, {
              onNone: () => inviteUrl(room.inviteCode),
              onSome: (copied) => (copied ? 'Player link copied.' : `Copy this link: ${inviteUrl(room.inviteCode)}`),
            })
          ),
        model.hostToken === null
          ? h.button
              .class('text-sm font-semibold underline py-2')
              .on('click', Message.DismissedRoomDetails())
              .children('I saved the codes. Hide them.')
          : h.a
              .class(secondary)
              .attr('href', `${roomUrl('/', room.roomId)}&view=caller`)
              .children('I saved the codes. Start calling')
      ),
  })
}

export const hostLanding = (model: Model, h: Html.H<Message>): View.Content<Message> =>
  h.main
    .class('theme-page min-h-screen px-4 py-8')
    .children(
      h.section.class('theme-surface mx-auto max-w-md rounded-2xl border p-6').children(creationPanel(model, h))
    )

const nameForm = (model: Model, h: Html.H<Message>) => {
  const name = model.nameDraft ?? model.syncedGame.roomName ?? ''
  return h.form
    .class('flex flex-wrap gap-3 items-end')
    .on('submit', Message.SubmittedRoomName())
    .children(
      h.label.class('flex flex-col gap-1 font-bold flex-1 min-w-48').children(
        'Room name',
        h.input
          .attr('type', 'text')
          .attr('maxlength', String(MAX_ROOM_NAME_LENGTH))
          .attr('placeholder', roomLabel(model.roomId))
          .class('theme-tile border rounded-xl px-4 py-3')
          .value(name)
          .disabled(model.renaming)
          .on('input', ({ value }) => Message.ChangedRoomName({ value }))
      ),
      h.button
        .attr('type', 'submit')
        .class(primary)
        .disabled(model.renaming || !name.trim() || name.trim() === model.syncedGame.roomName)
        .children(model.renaming ? 'Saving…' : 'Save name'),
      ...(model.nameError ? [h.p.attr('role', 'alert').children(model.nameError)] : [])
    )
}

export const roomPanel = (model: Model, h: Html.H<Message>, joinForm: View.Content<Message>): View.Content<Message> =>
  h.div
    .class('max-w-4xl mx-auto flex flex-col gap-5')
    .children(
      h.div
        .class('flex items-center justify-between flex-wrap gap-2')
        .children(
          h.h2
            .class('font-display text-xl font-bold break-all')
            .children(`Playing in ${model.syncedGame.roomName ?? roomLabel(model.roomId)}`),
          ...(model.roomId === ''
            ? [h.a.attr('href', '/admin').class('text-sm font-bold underline').children('Admin dashboard')]
            : [h.a.attr('href', '/').class('text-sm font-bold underline').children('Back to main room')])
        ),
      ...(model.callerAuthenticated ? [nameForm(model, h)] : []),
      h.div
        .class('grid md:grid-cols-2 gap-5 items-start')
        .children(
          ...(model.singleRoom
            ? []
            : [h.section.class('theme-surface rounded-2xl border p-6').children(creationPanel(model, h))]),
          joinForm
        )
    )
