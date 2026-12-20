import { BINGO_LETTERS, currentBall, numbersForLetter } from '@bingo/domain'
import * as Array from 'effect/Array'
import * as Option from 'effect/Option'
import type { View } from 'effect/ui'
import type { Html } from 'effect/ui/html'

import { Message } from '../message'
import type { Model } from '../model'

const tileStateClass = (isCalled: boolean, isLatest: boolean, interactive: boolean): string => {
  if (isLatest) {
    return 'theme-latest border font-extrabold shadow-md'
  }
  if (isCalled) {
    return 'theme-called border font-bold shadow-xs'
  }
  return interactive
    ? 'theme-tile theme-tile-interactive border font-semibold'
    : 'theme-tile border font-medium opacity-55'
}

const renderNumberCell = (
  letter: string,
  num: number,
  isCalled: boolean,
  isLatest: boolean,
  interactive: boolean,
  sizeClass: string,
  h: Html.H<Message>
) => {
  const baseClass = `${sizeClass} rounded-lg tabular-nums flex items-center justify-center transition-colors ${tileStateClass(isCalled, isLatest, interactive)}`

  if (interactive) {
    return h.button
      .attr('type', 'button')
      .on('click', Message.ToggledBoardNumber({ number: num }))
      .attr('aria-pressed', `${isCalled}`)
      .attr('aria-label', `${letter} ${num}`)
      .class(baseClass)
      .children(String(num))
  }

  return h.div
    .attr('aria-label', `${letter} ${num}${isCalled ? ' called' : ''}`)
    .class(baseClass)
    .children(String(num))
}

export interface BoardOptions {
  readonly interactive: boolean
  readonly calledOnly: boolean
}

export const renderResponsiveBoard = (
  model: Model,
  options: BoardOptions,
  h: Html.H<Message>
): View.Content<Message> => {
  const latestNumber = Option.getOrElse(currentBall(model.calledNumbers), () => -1)

  const mobileColumns = h.div.class('grid grid-cols-5 gap-2 lg:hidden').children(
    ...Array.map(BINGO_LETTERS, (letter) => {
      const allColNumbers = numbersForLetter(letter)
      const colNumbers = options.calledOnly
        ? Array.filter(allColNumbers, (num) => Array.contains(model.calledNumbers, num))
        : allColNumbers

      return h.div.class('flex flex-col gap-1.5').children(
        h.div
          .class(
            'theme-letter-badge h-11 rounded-lg font-display text-2xl font-extrabold flex items-center justify-center shadow-xs'
          )
          .children(letter),
        ...(colNumbers.length === 0
          ? [h.div.class('theme-text-dim text-center text-sm py-3').children('—')]
          : Array.map(colNumbers, (num) => {
              const isCalled = Array.contains(model.calledNumbers, num)
              const isLatest = num === latestNumber
              return renderNumberCell(letter, num, isCalled, isLatest, options.interactive, 'h-11 text-lg', h)
            }))
      )
    })
  )

  const desktopRows = h.div.class('hidden lg:flex flex-col gap-2.5').children(
    ...Array.map(BINGO_LETTERS, (letter) => {
      const allRowNumbers = numbersForLetter(letter)
      const rowNumbers = options.calledOnly
        ? Array.filter(allRowNumbers, (num) => Array.contains(model.calledNumbers, num))
        : allRowNumbers

      return h.div.class('grid grid-cols-[3rem_1fr] gap-2.5 items-center').children(
        h.div
          .class(
            'theme-letter-badge h-12 rounded-lg font-display text-3xl font-extrabold flex items-center justify-center shadow-xs'
          )
          .children(letter),
        rowNumbers.length === 0
          ? h.div.class('theme-text-dim text-sm pl-2').children('None called yet')
          : h.div.class(options.calledOnly ? 'flex flex-wrap gap-2' : 'grid grid-cols-15 gap-1.5').children(
              ...Array.map(rowNumbers, (num) => {
                const isCalled = Array.contains(model.calledNumbers, num)
                const isLatest = num === latestNumber
                const sizeClass = options.calledOnly ? 'h-12 w-14 text-lg' : 'h-12 text-lg'
                return renderNumberCell(letter, num, isCalled, isLatest, options.interactive, sizeClass, h)
              })
            )
      )
    })
  )

  return h.div.children(mobileColumns, desktopRows)
}

export const renderTvBoard = (model: Model, h: Html.H<Message>): View.Content<Message> => {
  const latest = currentBall(model.calledNumbers)
  return h.section
    .attr('aria-label', 'Called numbers')
    .class('tv-board grid leading-none')
    .children(
      ...Array.flatMap(BINGO_LETTERS, (letter) => [
        h.div
          .class('theme-letter-badge font-display font-extrabold rounded-lg grid place-items-center')
          .children(letter),
        ...Array.map(numbersForLetter(letter), (num) =>
          renderNumberCell(
            letter,
            num,
            Array.contains(model.calledNumbers, num),
            Option.contains(latest, num),
            false,
            'min-w-0',
            h
          )
        ),
      ])
    )
}
