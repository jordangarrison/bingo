import * as Data from 'effect/Data'

export class RoomCreationFailed extends Data.TaggedError('RoomCreationFailed') {
  public readonly status = 503
  public override readonly message = 'Room creation failed'
}
