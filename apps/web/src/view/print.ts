import { BINGO_LETTERS, FREE_CELL_INDEX, generateCard, printCardSeeds } from '@bingo/domain'
import * as Array from 'effect/Array'
import * as Option from 'effect/Option'
import type { View } from 'effect/ui'
import type { Html } from 'effect/ui/html'

import { Message } from '../message'
import type { Model, PrintCount } from '../model'

const PRINT_COUNTS: readonly PrintCount[] = [2, 4, 6, 8, 12]

const renderPrintableCard = (seed: number, title: string, h: Html.H<Message>) => {
  const card = generateCard(seed)

  return h.article
    .class(
      'print-card rounded-xl bg-[#fbf6ec] text-[#1e1a16] p-4 border-2 border-[#1e1a16]/25 shadow-md flex flex-col gap-2'
    )
    .children(
      h.div
        .class('flex items-baseline justify-between')
        .children(
          h.span.class('font-display text-base font-bold truncate').children(title),
          h.span.class('shrink-0 text-xs text-[#64594c] tabular-nums font-semibold').children(` #${card.seed}`)
        ),
      h.div
        .class('grid grid-cols-5 gap-1')
        .children(
          ...Array.map(BINGO_LETTERS, (letter) =>
            h.div.class('font-display text-2xl font-extrabold text-[#a01b34] text-center py-0.5').children(letter)
          )
        ),
      h.div.class('grid grid-cols-5 gap-1').children(
        ...Array.map(card.cells, (cell, index) => {
          const isFree = index === FREE_CELL_INDEX
          return h.div
            .class(
              isFree
                ? 'aspect-square rounded border border-[#1e1a16]/50 bg-[#f2e8d5] flex items-center justify-center font-display text-xs font-extrabold text-[#a01b34]'
                : 'aspect-square rounded border border-[#1e1a16]/50 bg-white flex items-center justify-center font-bold text-xl tabular-nums text-[#1e1a16]'
            )
            .children(
              Option.match(cell, {
                onNone: () => 'FREE',
                onSome: String,
              })
            )
        })
      )
    )
}

export const printView = (model: Model, h: Html.H<Message>): View.Content<Message> => {
  const seeds = printCardSeeds(model.printBaseSeed, model.printCount)

  return h.div.class('flex flex-col gap-6').children(
    h.div
      .class('no-print theme-surface rounded-2xl border p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4')
      .children(
        h.div.class('flex flex-wrap items-center gap-2').children(
          h.span.class('text-sm font-semibold mr-1').children('Cards to print'),
          ...Array.map(PRINT_COUNTS, (count) => {
            const selected = model.printCount === count
            return h.button
              .attr('type', 'button')
              .on('click', Message.SelectedPrintCount({ count }))
              .attr('aria-pressed', `${selected}`)
              .class(
                selected
                  ? 'theme-btn-highlight rounded-lg font-bold text-sm px-3 py-1.5 tabular-nums'
                  : 'theme-btn-secondary rounded-lg border text-sm font-semibold px-3 py-1.5 tabular-nums'
              )
              .children(String(count))
          })
        ),
        h.div
          .class('flex items-center gap-2.5')
          .children(
            h.button
              .attr('type', 'button')
              .on('click', Message.ClickedShufflePrintCards())
              .class('theme-btn-secondary rounded-xl border text-sm font-semibold px-4 py-2.5 transition-colors')
              .children('Shuffle cards'),
            h.button
              .attr('type', 'button')
              .on('click', Message.ClickedPrintSheet())
              .class('theme-btn-primary rounded-xl text-sm font-bold px-5 py-2.5 transition-colors shadow-sm')
              .children('Print cards')
          )
      ),
    h.div
      .class('print-sheet grid grid-cols-1 sm:grid-cols-2 gap-6')
      .children(...Array.map(seeds, (seed) => renderPrintableCard(seed, model.syncedGame.roomName ?? 'Bingo', h)))
  )
}
