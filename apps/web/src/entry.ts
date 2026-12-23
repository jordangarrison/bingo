import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { BrowserHost } from 'effect/ui/html'

import { Admin } from './admin'
import { Bingo } from './bingo'
import { flags } from './main'

const root = document.querySelector('#root')
if (root) {
  // oxlint-disable-next-line no-restricted-properties -- Start the Effect UI runtime at the browser entry point.
  Effect.runFork(
    /^\/admin\/?$/u.test(location.pathname)
      ? Layer.launch(BrowserHost.mount(Admin, {}, root))
      : Effect.flatMap(flags, (props) => Layer.launch(BrowserHost.mount(Bingo, props, root)))
  )
}
