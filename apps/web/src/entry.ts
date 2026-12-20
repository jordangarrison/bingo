import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { BrowserHost } from 'effect/ui/html'

import { Bingo } from './bingo'
import { flags } from './main'

const root = document.querySelector('#root')
if (root) {
  // oxlint-disable-next-line no-restricted-properties -- Start the Effect UI runtime at the browser entry point.
  Effect.runFork(Effect.flatMap(flags, (props) => Layer.launch(BrowserHost.mount(Bingo, props, root))))
}
