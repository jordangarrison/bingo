import {
  currentBall,
  FREE_CELL_INDEX,
  GAME_PATTERNS,
  letterForNumber,
  MAX_BINGO_NUMBER,
  patternById,
  patternMaskFor,
  recentHistory,
} from '@bingo/domain'
import * as Array from 'effect/Array'
import * as Option from 'effect/Option'
import type { View } from 'effect/ui'
import type { Html } from 'effect/ui/html'

import { Message } from '../message'
import type { Model } from '../model'
import { renderResponsiveBoard } from './board'

const renderCurrentBall = (model: Model, h: Html.H<Message>) => {
  const latest = currentBall(model.calledNumbers)
  const remainingCount = MAX_BINGO_NUMBER - model.calledNumbers.length

  return h.div.class('theme-surface rounded-2xl border p-5 flex flex-col items-center gap-4').children(
    Option.match(latest, {
      onNone: () =>
        h.div
          .class(
            'theme-tile w-40 h-40 rounded-full border-4 border-dashed flex flex-col items-center justify-center text-center px-4'
          )
          .children(
            h.span.class('font-display text-2xl font-bold').children('Ready'),
            h.span.class('theme-text-muted text-xs mt-1').children('Draw a ball or tap any number')
          ),
      onSome: (num) =>
        h.div
          .key(`ball-${num}`)
          .attr('aria-live', 'polite')
          .class(
            'animate-ball-pop theme-ball w-40 h-40 rounded-full border-4 shadow-xl flex flex-col items-center justify-center'
          )
          .children(
            h.span
              .class('theme-accent-text font-display text-3xl font-extrabold leading-none')
              .children(letterForNumber(num)),
            h.span.class('font-display text-6xl font-extrabold tabular-nums leading-none mt-1').children(String(num))
          ),
    }),
    h.button
      .attr('type', 'button')
      .on('click', Message.ClickedDrawBall())
      .disabled(remainingCount === 0)
      .class(
        'theme-btn-primary w-full rounded-xl disabled:opacity-40 disabled:cursor-not-allowed font-bold text-lg py-3.5 px-5 transition-colors shadow-md'
      )
      .children(remainingCount === 0 ? 'All 75 balls called' : 'Draw ball'),
    h.div.class('w-full grid grid-cols-3 gap-2').children(
      h.button
        .attr('type', 'button')
        .on('click', Message.ClickedUndoLastCall())
        .disabled(model.calledNumbers.length === 0)
        .class(
          'theme-btn-secondary rounded-lg border disabled:opacity-40 disabled:cursor-not-allowed text-sm font-semibold py-2.5 px-2 transition-colors'
        )
        .children('Undo'),
      h.button
        .attr('type', 'button')
        .on('click', Message.ToggledVoice())
        .attr('aria-pressed', `${model.voiceEnabled}`)
        .class(
          model.voiceEnabled
            ? 'theme-btn-highlight rounded-lg text-sm font-bold py-2.5 px-2 transition-colors'
            : 'theme-btn-secondary rounded-lg border text-sm font-semibold py-2.5 px-2 transition-colors'
        )
        .children(model.voiceEnabled ? 'Voice on' : 'Voice off'),
      h.button
        .attr('type', 'button')
        .on('click', Message.ClickedNewGame())
        .disabled(model.calledNumbers.length === 0)
        .class(
          'theme-btn-secondary rounded-lg border disabled:opacity-40 disabled:cursor-not-allowed text-sm font-semibold py-2.5 px-2 transition-colors'
        )
        .children('New round')
    ),
    ...(model.confirmingNewGame
      ? [
          h.div
            .class('theme-tile w-full rounded-xl border p-3.5 flex flex-col gap-2.5 text-sm')
            .children(
              h.p
                .class('font-semibold')
                .children(`Clear all ${model.calledNumbers.length} called numbers for everyone?`),
              h.div
                .class('flex gap-2')
                .children(
                  h.button
                    .attr('type', 'button')
                    .on('click', Message.ConfirmedNewGame())
                    .class('theme-btn-primary flex-1 rounded-lg font-semibold py-2 px-3')
                    .children('Clear board'),
                  h.button
                    .attr('type', 'button')
                    .on('click', Message.CancelledNewGame())
                    .class('theme-btn-secondary flex-1 rounded-lg border font-semibold py-2 px-3')
                    .children('Keep playing')
                )
            ),
        ]
      : [])
  )
}

const renderRecentCalls = (model: Model, h: Html.H<Message>) => {
  const previous = recentHistory(model.calledNumbers, 5)

  return h.div
    .class('theme-surface rounded-2xl border p-4 flex flex-col gap-2.5')
    .children(
      h.div
        .class('flex items-center justify-between text-sm')
        .children(
          h.span.class('font-semibold').children('Previous calls'),
          h.span.class('theme-text-muted tabular-nums').children(`${model.calledNumbers.length} of ${MAX_BINGO_NUMBER}`)
        ),
      previous.length === 0
        ? h.p.class('theme-text-muted text-xs').children('Recent balls appear here as you call them.')
        : h.div
            .class('flex flex-wrap gap-2')
            .children(
              ...Array.map(previous, (num) =>
                h.span
                  .class(
                    'theme-called border inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-bold tabular-nums'
                  )
                  .children(
                    h.span.class('theme-accent-text font-display').children(letterForNumber(num)),
                    h.span.children(String(num))
                  )
              )
            )
    )
}

const renderPatternPanel = (model: Model, h: Html.H<Message>) => {
  const activeMask = patternMaskFor(model.patternId, model.customPatternMask)
  const activeSummary =
    model.patternId === 'custom'
      ? 'Custom house-rule pattern. Tap squares to edit.'
      : Option.match(patternById(model.patternId), {
          onNone: () => 'Tap squares to sketch any winning shape.',
          onSome: (preset) => preset.summary,
        })

  return h.div.class('theme-surface rounded-2xl border p-4 flex flex-col gap-3').children(
    h.div
      .class('flex items-center justify-between gap-2')
      .children(
        h.span.class('font-semibold text-sm').children('Round pattern'),
        h.span.class('theme-text-muted text-xs').children('Tap grid for custom')
      ),
    h.div.class('flex gap-4 items-start').children(
      h.div.class('theme-tile grid grid-cols-5 gap-1 shrink-0 p-1.5 rounded-lg border').children(
        ...Array.map(activeMask, (filled, index) =>
          h.button
            .attr('type', 'button')
            .on('click', Message.ToggledCustomPatternCell({ index }))
            .attr('aria-label', `Toggle pattern cell ${index + 1}`)
            .attr('aria-pressed', `${filled}`)
            .class(
              filled
                ? 'theme-letter-badge w-6 h-6 rounded-sm text-[10px] font-bold flex items-center justify-center'
                : 'theme-surface border w-6 h-6 rounded-sm theme-text-dim text-[10px] flex items-center justify-center'
            )
            .children(index === FREE_CELL_INDEX ? '★' : '')
        )
      ),
      h.div.class('flex flex-col gap-2 min-w-0 flex-1').children(
        h.div.class('flex flex-wrap gap-1.5').children(
          ...Array.map(GAME_PATTERNS, (preset) => {
            const selected = model.patternId === preset.id
            return h.button
              .attr('type', 'button')
              .on('click', Message.SelectedPattern({ patternId: preset.id }))
              .attr('aria-pressed', `${selected}`)
              .class(
                selected
                  ? 'theme-btn-highlight rounded-md font-bold text-xs px-2.5 py-1.5'
                  : 'theme-btn-secondary rounded-md border text-xs font-medium px-2.5 py-1.5'
              )
              .children(preset.label)
          })
        ),
        h.p.class('theme-text-muted text-xs leading-snug').children(activeSummary)
      )
    )
  )
}

const renderCallerUnlock = (model: Model, h: Html.H<Message>) =>
  h.section.class('max-w-md mx-auto theme-surface rounded-2xl border p-6 flex flex-col gap-4').children(
    h.div
      .class('flex flex-col gap-1')
      .children(
        h.h2.class('font-display text-2xl font-extrabold').children('Unlock caller controls'),
        h.p
          .class('theme-text-muted text-sm')
          .children('Enter the Caller PIN to draw balls, mark numbers, or start a new game.')
      ),
    h.form
      .on('submit', Message.SubmittedCallerPin())
      .class('flex flex-col gap-3')
      .children(
        h.input
          .attr('type', 'password')
          .attr('inputmode', 'numeric')
          .attr('autocomplete', 'one-time-code')
          .attr('placeholder', 'Caller PIN')
          .value(model.pinInput)
          .on('input', ({ value }) => Message.ChangedPinInput({ value }))
          .class(
            'theme-tile border rounded-xl px-4 py-3 text-lg font-bold tracking-widest text-center focus:outline-none focus:ring-2'
          ),
        ...Option.match(model.authError, {
          onNone: () => [],
          onSome: (err) => [h.p.class('theme-accent-text text-sm font-semibold text-center').children(err)],
        }),
        h.button
          .attr('type', 'submit')
          .disabled(model.authSubmitting || model.pinInput.trim().length === 0)
          .class(
            'theme-btn-primary rounded-xl py-3 px-4 font-bold text-base disabled:opacity-40 disabled:cursor-not-allowed transition-colors'
          )
          .children(model.authSubmitting ? 'Checking PIN…' : 'Unlock caller')
      )
  )

export const callerView = (model: Model, h: Html.H<Message>): View.Content<Message> => {
  if (!model.callerAuthenticated) {
    return renderCallerUnlock(model, h)
  }

  return h.div
    .class('grid grid-cols-1 lg:grid-cols-[20rem_1fr] gap-5 items-start')
    .children(
      h.div
        .class('flex flex-col gap-4')
        .children(renderCurrentBall(model, h), renderRecentCalls(model, h), renderPatternPanel(model, h)),
      h.section
        .class('theme-surface rounded-2xl border p-4 sm:p-6 flex flex-col gap-4')
        .children(
          h.div
            .class('flex flex-wrap items-center justify-between gap-2')
            .children(
              h.div
                .class('flex flex-col')
                .children(
                  h.h2.class('font-display text-xl sm:text-2xl font-bold').children('Caller board'),
                  h.p
                    .class('theme-text-muted text-xs sm:text-sm')
                    .children('Tap any number to call or uncall it manually.')
                ),
              h.button
                .attr('type', 'button')
                .on('click', Message.ClickedLockCaller())
                .class('theme-btn-secondary rounded-lg border text-xs font-semibold px-3 py-1.5')
                .children('Lock caller')
            ),
          renderResponsiveBoard(model, { interactive: true, calledOnly: false }, h)
        )
    )
}
