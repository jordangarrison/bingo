import * as Array from 'effect/Array'
import * as Match from 'effect/Match'
import * as Option from 'effect/Option'
import type { View } from 'effect/ui'
import type { Html } from 'effect/ui/html'

import { Message } from '../message'
import type { ActiveTab, Model, ThemeId } from '../model'
import { callerView } from './caller'
import { liveView, tvView } from './live'
import { printView } from './print'
import { hostLanding, roomPanel, roomLabel } from './rooms'

const TABS: readonly { readonly id: ActiveTab; readonly label: string }[] = [
  { id: 'live', label: 'Live board' },
  { id: 'caller', label: 'Caller' },
  { id: 'rooms', label: 'Rooms' },
  { id: 'print', label: 'Print cards' },
]

const THEMES: readonly { readonly id: ThemeId; readonly label: string; readonly swatch: string }[] = [
  { id: 'felt', label: 'Pine Felt', swatch: 'bg-[#1b3b2b] border-[#e5a93c]' },
  { id: 'parchment', label: 'Parchment', swatch: 'bg-[#f4ece0] border-[#b83a16]' },
  { id: 'high-contrast', label: 'High Contrast', swatch: 'bg-white border-[#111111]' },
  { id: 'hearth', label: 'Hearth', swatch: 'bg-[#1c1917] border-[#f2b249]' },
  { id: 'noel', label: 'Christmas Eve', swatch: 'bg-[#af203a] border-[#ffd68c]' },
  { id: 'snow', label: 'Snow Day', swatch: 'bg-[#e3f5ff] border-[#33658a]' },
]

const renderInviteGate = (model: Model, h: Html.H<Message>) =>
  h.section.class('w-full max-w-md mx-auto theme-surface rounded-2xl border p-6 flex flex-col gap-4').children(
    h.div
      .class('flex flex-col gap-1')
      .children(
        h.h2.class('font-display text-2xl font-extrabold').children('Join a room'),
        h.p.class('theme-text-muted text-sm').children('Enter the room code from your caller.')
      ),
    h.form
      .on('submit', Message.SubmittedInviteCode())
      .class('flex flex-col gap-3')
      .children(
        h.input
          .attr('type', 'text')
          .attr('autocomplete', 'one-time-code')
          .attr('aria-label', 'Room code')
          .attr('placeholder', 'Room code')
          .value(model.inviteInput)
          .on('input', ({ value }) => Message.ChangedInviteInput({ value }))
          .class(
            'theme-tile border rounded-xl px-4 py-3 text-lg font-bold text-center focus:outline-none focus:ring-2'
          ),
        ...Option.match(model.authError, {
          onNone: () => [],
          onSome: (err) => [h.p.class('theme-accent-text text-sm font-semibold text-center').children(err)],
        }),
        h.button
          .attr('type', 'submit')
          .disabled(model.authSubmitting || model.inviteInput.trim().length === 0)
          .class(
            'theme-btn-primary rounded-xl py-3 px-4 font-bold text-base disabled:opacity-40 disabled:cursor-not-allowed transition-colors'
          )
          .children(model.authSubmitting ? 'Joining…' : 'Join game')
      )
  )

export const view = (model: Model, h: Html.H<Message>): View.Content<Message> => {
  if (model.hostToken !== null) {
    return hostLanding(model, h)
  }
  const gated = model.inviteRequired && !model.viewerAuthenticated

  const content = gated
    ? renderInviteGate(model, h)
    : Match.value(model.activeTab).pipe(
        Match.when('tv', () => tvView(model, h)),
        Match.when('live', () => liveView(model, h)),
        Match.when('caller', () => callerView(model, h)),
        Match.when('rooms', () => roomPanel(model, h, renderInviteGate(model, h))),
        Match.when('print', () => printView(model, h)),
        Match.exhaustive
      )

  if (!gated && model.activeTab === 'tv') {
    return content
  }

  return h.div.class('theme-page min-h-screen flex flex-col').children(
    h.header.class('holiday-header no-print theme-surface border-b sticky top-0 z-20').children(
      h.div.class('max-w-7xl mx-auto px-3 sm:px-6 py-3 flex flex-col gap-2.5').children(
        h.div.class('flex flex-wrap items-center justify-between gap-2.5').children(
          h.div
            .class('flex items-center gap-2.5')
            .children(
              h.img.attr('src', '/favicon.svg?v=4').attr('alt', '').class('w-11 h-11 sm:w-14 sm:h-14'),
              h.h1
                .class('font-display text-xl sm:text-3xl font-extrabold tracking-tight leading-tight')
                .children(
                  ...Option.toArray(
                    Option.map(
                      Option.fromNullishOr(
                        model.syncedGame.roomName ?? (model.roomId ? roomLabel(model.roomId) : undefined)
                      ),
                      (name) => h.span.class('room-name break-all').children(name, ' ')
                    )
                  ),
                  'Bingo'
                ),
              h.span
                .class(
                  model.syncConnected
                    ? 'inline-flex items-center gap-1.5 rounded-full theme-tile border px-2 py-0.5 text-xs font-semibold'
                    : 'inline-flex items-center gap-1.5 rounded-full theme-tile border px-2 py-0.5 text-xs font-medium opacity-70'
                )
                .children(
                  h.span
                    .class(
                      model.syncConnected ? 'w-2 h-2 rounded-full bg-emerald-500' : 'w-2 h-2 rounded-full bg-amber-400'
                    )
                    .children(),
                  h.span.children(model.syncConnected ? 'Live' : 'Offline')
                )
            ),
          h.nav
            .attr('aria-label', 'Bingo views')
            .class('theme-tile inline-flex max-sm:w-full rounded-xl border p-1 gap-1')
            .children(
              ...Array.map(TABS, (tab) => {
                const active = model.activeTab === tab.id
                return h.button
                  .attr('type', 'button')
                  .on('click', Message.SelectedTab({ tab: tab.id }))
                  .attr('aria-pressed', `${active}`)
                  .class(
                    active
                      ? 'theme-btn-highlight rounded-lg font-bold text-sm max-sm:flex-1 px-1 sm:px-3 py-1.5 transition-colors'
                      : 'theme-text-muted rounded-lg font-semibold text-sm max-sm:flex-1 px-1 sm:px-3 py-1.5 transition-colors'
                  )
                  .children(tab.label)
              })
            )
        ),
        h.div.class('flex items-center gap-1.5 overflow-x-auto pb-0.5').children(
          h.span.class('theme-text-muted text-xs font-semibold mr-1 shrink-0').children('Theme'),
          ...Array.map(THEMES, (theme) => {
            const active = model.theme === theme.id
            return h.button
              .attr('type', 'button')
              .on('click', Message.SelectedTheme({ theme: theme.id }))
              .attr('aria-pressed', `${active}`)
              .class(
                active
                  ? 'theme-btn-highlight inline-flex items-center gap-1.5 rounded-full text-xs font-bold px-2.5 py-1 shrink-0'
                  : 'theme-btn-secondary inline-flex items-center gap-1.5 rounded-full border text-xs font-medium px-2.5 py-1 shrink-0'
              )
              .children(
                h.span.class(`w-3 h-3 rounded-full border-2 ${theme.swatch}`).children(),
                h.span.children(theme.label)
              )
          })
        )
      )
    ),
    h.main.class('flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6').children(content)
  )
}
