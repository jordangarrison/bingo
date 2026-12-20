import {
  currentBall,
  FREE_CELL_INDEX,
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

const renderPatternSummary = (model: Model, h: Html.H<Message>) => {
  const mask = patternMaskFor(model.patternId, model.customPatternMask)
  const label =
    model.patternId === 'custom'
      ? 'Custom pattern'
      : Option.match(patternById(model.patternId), {
          onNone: () => 'Open Tracker',
          onSome: (preset) => preset.label,
        })

  return h.div
    .class('flex items-center gap-3')
    .children(
      h.div
        .class('theme-tile grid grid-cols-5 gap-0.5 p-1 rounded-md border shrink-0')
        .children(
          ...Array.map(mask, (filled, index) =>
            h.span
              .class(
                filled
                  ? 'theme-letter-badge w-3 h-3 rounded-[2px] flex items-center justify-center text-[7px] font-bold'
                  : 'theme-surface w-3 h-3 rounded-[2px] border flex items-center justify-center text-[7px]'
              )
              .children(index === FREE_CELL_INDEX ? '★' : '')
          )
        ),
      h.div
        .class('flex flex-col')
        .children(
          h.span.class('theme-text-muted text-xs font-medium').children('Round pattern'),
          h.span.class('text-sm font-bold leading-tight').children(label)
        )
    )
}

export const liveView = (model: Model, h: Html.H<Message>): View.Content<Message> => {
  const latest = currentBall(model.calledNumbers)
  const previous = recentHistory(model.calledNumbers, 5)

  return h.div.class('flex flex-col gap-5').children(
    h.section
      .class('theme-surface rounded-2xl border p-4 sm:p-6 flex flex-col md:flex-row md:items-center gap-5')
      .children(
        h.div.class('flex items-center gap-4 sm:gap-5').children(
          Option.match(latest, {
            onNone: () =>
              h.div
                .class(
                  'holiday-ready theme-tile w-24 h-24 sm:w-28 sm:h-28 rounded-full border-4 border-dashed flex flex-col items-center justify-center shrink-0'
                )
                .children(h.span.class('sr-only').children('Ready')),
            onSome: (num) =>
              h.div
                .key(`live-ball-${num}`)
                .attr('aria-live', 'polite')
                .class(
                  'animate-ball-pop theme-ball w-24 h-24 sm:w-28 sm:h-28 rounded-full border-4 shadow-lg flex flex-col items-center justify-center shrink-0'
                )
                .children(
                  h.span
                    .class('theme-accent-text font-display text-xl sm:text-2xl font-extrabold leading-none')
                    .children(letterForNumber(num)),
                  h.span
                    .class('font-display text-4xl sm:text-5xl font-extrabold tabular-nums leading-none mt-0.5')
                    .children(String(num))
                ),
          }),
          h.div.class('flex flex-col gap-1.5 min-w-0').children(
            h.p.class('font-display text-2xl sm:text-3xl font-extrabold leading-tight').children(
              Option.match(latest, {
                onNone: () => 'Waiting for the first call',
                onSome: (num) => `Last called: ${letterForNumber(num)}-${num}`,
              })
            ),
            h.p
              .class('theme-text-muted text-sm sm:text-base tabular-nums font-medium')
              .children(`${model.calledNumbers.length} of ${MAX_BINGO_NUMBER} numbers called`)
          )
        ),
        h.div
          .class(
            'md:ml-auto flex flex-col sm:flex-row sm:items-center gap-4 pt-3 md:pt-0 border-t md:border-t-0 border-current/10'
          )
          .children(
            renderPatternSummary(model, h),
            ...(previous.length > 0
              ? [
                  h.div
                    .class('flex flex-col gap-1.5')
                    .children(
                      h.span.class('theme-text-muted text-xs font-medium').children('Previous calls'),
                      h.div
                        .class('flex flex-wrap gap-1.5')
                        .children(
                          ...Array.map(previous, (num) =>
                            h.span
                              .class(
                                'theme-called border inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-sm font-bold tabular-nums'
                              )
                              .children(
                                h.span.class('theme-accent-text font-display').children(letterForNumber(num)),
                                h.span.children(String(num))
                              )
                          )
                        )
                    ),
                ]
              : [])
          )
      ),
    h.section.class('theme-surface rounded-2xl border p-4 sm:p-6 flex flex-col gap-4').children(
      h.div.class('flex flex-wrap items-center justify-between gap-3').children(
        h.h2.class('font-display text-xl sm:text-2xl font-bold').children('Called numbers'),
        h.div.class('theme-tile inline-flex rounded-xl border p-1 gap-1').children(
          h.button
            .attr('type', 'button')
            .on('click', Message.ToggledShowCalledOnly())
            .disabled(!model.showCalledOnly)
            .attr('aria-pressed', `${!model.showCalledOnly}`)
            .class(
              model.showCalledOnly
                ? 'theme-text-muted rounded-lg text-sm font-semibold px-3 py-1.5'
                : 'theme-btn-highlight rounded-lg text-sm font-bold px-3 py-1.5'
            )
            .children('All 1–75'),
          h.button
            .attr('type', 'button')
            .on('click', Message.ToggledShowCalledOnly())
            .disabled(model.showCalledOnly)
            .attr('aria-pressed', `${model.showCalledOnly}`)
            .class(
              model.showCalledOnly
                ? 'theme-btn-highlight rounded-lg text-sm font-bold px-3 py-1.5'
                : 'theme-text-muted rounded-lg text-sm font-semibold px-3 py-1.5'
            )
            .children('Called only')
        )
      ),
      renderResponsiveBoard(model, { interactive: false, calledOnly: model.showCalledOnly }, h)
    )
  )
}
