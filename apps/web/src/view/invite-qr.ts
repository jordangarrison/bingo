import type { View } from 'effect/ui'
import type { Html } from 'effect/ui/html'
import { renderSVG } from 'uqr'

import type { Message } from '../message'

export const inviteQrSource = (url: string): string =>
  `data:image/svg+xml,${encodeURIComponent(renderSVG(url, { border: 4, ecc: 'M', pixelSize: 1 }))}`

export const inviteQr = (url: string, h: Html.H<Message>): View.Content<Message> => {
  const src = inviteQrSource(url)
  return h.figure
    .class('flex flex-col items-center gap-2')
    .children(
      h.figcaption.class('font-bold').children('Scan to join as a player'),
      h.img.class('w-64 max-w-full aspect-square').attr('src', src).attr('alt', 'QR code for the player link'),
      h.a
        .class('text-sm font-semibold underline py-2')
        .attr('href', src)
        .attr('download', 'bingo-invite.svg')
        .children('Download QR code')
    )
}
