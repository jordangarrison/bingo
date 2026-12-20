import { currentBall, formatBall } from '@bingo/domain'
import * as Option from 'effect/Option'
import { Head } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { Flags, init, Message, Model, subscriptions, update, view } from './main'

export const Bingo = Html.component({ name: 'Bingo', props: Flags, model: Model, message: Message }).make({
  init: ($) => {
    const result = init($.props)
    return $.set(result.model).run(...result.commands)
  },
  update: ($, message) => {
    const result = update($.model, message)
    return $.set(result.model).run(...(result.commands ?? []))
  },
  view: (h, model) => view(model, h),
  head: ({ model }) => {
    const title = model.syncedGame.roomName ? `${model.syncedGame.roomName} · Bingo` : 'Bingo'
    return [
      Head.title(
        Option.match(currentBall(model.calledNumbers), {
          onNone: () => title,
          onSome: (num) => `${formatBall(num)} · ${title}`,
        })
      ),
    ]
  },
  subscriptions: ($) => subscriptions($.model),
})
