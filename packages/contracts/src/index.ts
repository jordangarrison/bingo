import { SharedGameState } from '@bingo/domain'
import { Rpc, RpcGroup } from 'effect/rpc'
import * as Schema from 'effect/Schema'

export const GameRpc = RpcGroup.make(
  Rpc.make('readGame', { success: SharedGameState, error: Schema.Literal('InviteRequired') }),
  Rpc.make('saveGame', {
    payload: { game: SharedGameState, patternOnly: Schema.optional(Schema.Boolean) },
    success: SharedGameState,
    error: Schema.Literal('CallerRequired'),
  })
)
