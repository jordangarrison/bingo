import { GameRpc } from '@bingo/contracts'
import * as Effect from 'effect/Effect'
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http'
import * as Layer from 'effect/Layer'
import { RpcClient, RpcSerialization } from 'effect/rpc'
import type { RpcClientError } from 'effect/rpc'
import type * as Scope from 'effect/Scope'

import { currentRoom } from './room'

export const gameClient = (
  url = '/api/rpc',
  roomId = currentRoom()
): Effect.Effect<RpcClient.FromGroup<typeof GameRpc, RpcClientError.RpcClientError>, never, Scope.Scope> => {
  const protocol = RpcClient.layerProtocolHttp({
    url,
    transformClient: (client) =>
      roomId === '' ? client : HttpClient.mapRequest(client, HttpClientRequest.setUrlParam('room', roomId)),
  }).pipe(Layer.provide([FetchHttpClient.layer, RpcSerialization.layerJson]))
  return RpcClient.make(GameRpc).pipe(Effect.provide(protocol))
}
