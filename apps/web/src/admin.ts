import { AdminAction, AdminResult, MAX_ROOM_NAME_LENGTH } from '@bingo/domain'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import { Command, Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

const RequestFields = { action: AdminAction, id: Schema.String }
const Msg = UiSchema.TaggedEnum({
  Key: { value: Schema.String },
  Name: { value: Schema.String },
  Edit: RequestFields,
  Run: RequestFields,
  Cancel: {},
  Lock: {},
  Hide: {},
  Done: { result: AdminResult },
  Failed: { message: Schema.String, locked: Schema.Boolean },
  Copy: { url: Schema.String },
  Copied: { message: Schema.String },
})
const State = Schema.Struct({
  key: Schema.String,
  busy: Schema.Boolean,
  error: Schema.String,
  data: Schema.NullOr(AdminResult),
  receipt: Schema.NullOr(AdminResult),
  editing: Schema.NullOr(Schema.Struct(RequestFields)),
  notice: Schema.String,
})
const initial: typeof State.Type = {
  key: '',
  busy: false,
  error: '',
  data: null,
  receipt: null,
  editing: null,
  notice: '',
}
const request = Command.make(
  'AdminRequest',
  { args: { ...RequestFields, key: Schema.String } },
  ({ key, id, action }) =>
    Effect.gen(function* send() {
      const response = yield* Effect.tryPromise(() =>
        fetch(id ? `/api/admin?room=${id}` : '/api/admin', {
          method: 'POST',
          redirect: 'error',
          credentials: 'omit',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(action),
        })
      )
      const body = yield* Effect.tryPromise(() => response.json())
      if (!response.ok) {
        const { error } = yield* Schema.decodeUnknownEffect(Schema.Struct({ error: Schema.String }))(body)
        return Msg.Failed({ message: error, locked: response.status === 401 })
      }
      return Msg.Done({ result: yield* Schema.decodeUnknownEffect(AdminResult)(body) })
    }).pipe(
      Effect.catch(() =>
        Effect.succeed(Msg.Failed({ message: 'Request failed. Refresh to check the current state.', locked: false }))
      )
    )
)
const copy = Command.make('AdminCopy', { args: { url: Schema.String } }, ({ url }) =>
  Effect.tryPromise(() => navigator.clipboard.writeText(url)).pipe(
    Effect.match({
      onSuccess: () => Msg.Copied({ message: 'Link copied.' }),
      onFailure: () => Msg.Copied({ message: 'Select the link above to copy it manually.' }),
    })
  )
)
const list = { action: { kind: 'list' as const }, id: '' }
const panel = 'theme-surface border rounded-2xl p-5 flex flex-col gap-4 min-w-0'
const field = 'theme-tile border rounded-xl p-3 min-w-0 w-full'
const row = 'flex flex-wrap gap-2 items-center'
const heading = 'font-display text-2xl font-bold'
const time = (ms: number) =>
  ms ? new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'No recorded changes'
export const Admin = Html.component({ name: 'BingoAdmin', props: Schema.Struct({}), model: State, message: Msg }).make({
  init: ($) => $.set(initial),
  update: ($, msg) => {
    const m = $.model
    return Msg.match(msg, {
      Key: (event) => $.set({ ...m, key: event.value }),
      Lock: () => $.set(initial),
      Edit: (event) => $.set({ ...m, editing: { action: event.action, id: event.id }, error: '' }),
      Cancel: () => $.set({ ...m, editing: null, error: '' }),
      Name: (event) =>
        $.set({ ...m, editing: { id: m.editing?.id ?? '', action: { kind: 'rename', name: event.value } } }),
      Run: (event) =>
        m.busy
          ? $.set(m)
          : $.set({ ...m, busy: true, error: '', notice: '' }).run(
              request.make({ action: event.action, id: event.id, key: m.key.trim() })
            ),
      Failed: (event) => $.set({ ...(event.locked ? initial : m), busy: false, error: event.message }),
      Done: (event) => {
        if (event.result.rooms) {
          return $.set({ ...m, busy: false, data: event.result })
        }
        return $.set({ ...m, editing: null, receipt: event.result, notice: 'Saved.' }).run(
          request.make({ ...list, key: m.key.trim() })
        )
      },
      Copy: (event) => $.set(m).run(copy.make({ url: event.url })),
      Copied: (event) => $.set({ ...m, notice: event.message }),
      Hide: () => $.set({ ...m, receipt: null, notice: '' }),
    })
  },
  head: () => [Head.title('Admin · Bingo')],
  view: (h, m) => {
    const button = (label: string, message: typeof Msg.Type, style = 'theme-btn-secondary border') =>
      h.button
        .attr('type', 'button')
        .class(`${style} rounded-xl font-bold text-sm px-4 py-2.5`)
        .disabled(m.busy)
        .on('click', message)
        .children(label)
    const primary = 'theme-btn-highlight'
    const run = (kind: 'create' | 'issue') => Msg.Run({ action: { kind }, id: '' })
    const showReceipt = () => {
      const { receipt } = m
      if (!receipt) {
        return []
      }
      const url = receipt.token ? `${location.origin}/#host=${receipt.token}` : ''
      const playerUrl = receipt.created ? `${location.origin}/?join=${receipt.created.inviteCode}` : ''
      const pin = receipt.created?.callerPin ?? receipt.pin
      const link = url || playerUrl
      const title = receipt.created ? `New room · ${receipt.created.roomId.slice(0, 6)}` : 'New caller PIN'
      return link || pin
        ? [
            h.section
              .class(panel)
              .children(
                h.h2.class(heading).children(receipt.token ? `Single-use host link · ${receipt.linkId}` : title),
                ...(pin
                  ? [
                      h.p.children(
                        'Caller PIN ',
                        h.strong.class('select-all font-mono text-xl').children(pin),
                        ' · Save this before closing.'
                      ),
                    ]
                  : []),
                ...(link ? [h.p.class('select-all break-all theme-tile p-3 rounded-lg text-sm').children(link)] : []),
                h.div
                  .class(row)
                  .children(
                    ...(link
                      ? [
                          button(
                            receipt.token ? 'Copy host link' : 'Copy player link',
                            Msg.Copy({ url: link }),
                            primary
                          ),
                        ]
                      : []),
                    button('Dismiss', Msg.Hide())
                  )
              ),
          ]
        : []
    }
    const rooms = m.data?.rooms ?? []
    const links = m.data?.links ?? []
    return h.main.class('theme-page min-h-screen px-4 py-8').children(
      h.div
        .class(m.data ? 'mx-auto max-w-5xl flex flex-col gap-5' : 'mx-auto max-w-md pt-12 flex flex-col gap-5')
        .children(
          h.header
            .class('flex flex-wrap gap-4 items-center justify-between')
            .children(
              h.div
                .class(row)
                .children(
                  h.img.attr('src', '/favicon.svg').attr('alt', '').class('w-12 h-12'),
                  h.h1.class('font-display text-3xl font-bold').children('Bingo admin')
                ),
              h.div
                .class(row)
                .children(
                  h.a.attr('href', '/').class('underline text-sm mr-2').children('Back to Bingo'),
                  ...(m.data ? [button('Refresh', Msg.Run(list)), button('Sign out', Msg.Lock())] : [])
                )
            ),
          ...(m.error
            ? [h.p.attr('role', 'alert').class('rounded-xl bg-red-100 text-red-950 p-4').children(m.error)]
            : []),
          ...(m.notice ? [h.p.attr('role', 'status').children(m.notice)] : []),
          ...(m.data
            ? [
                ...showReceipt(),
                h.div.class('grid gap-5 items-start lg:grid-cols-[3fr_2fr]').children(
                  h.section.class(panel).children(
                    h.div
                      .class('flex flex-wrap gap-3 items-center justify-between')
                      .children(
                        h.h2.class(heading).children(`Rooms (${rooms.length})`),
                        button('Create room', run('create'), primary)
                      ),
                    ...rooms.map((room) => {
                      const { id } = room
                      const edit = m.editing?.id === id ? m.editing : null
                      const confirmation = edit?.action.kind === 'delete' ? 'Confirm deletion' : 'Confirm reset'
                      const name = room.name || (id ? `Room · ${id.slice(0, 6)}` : 'Main room')
                      return h.article.class('border-t pt-4 flex flex-col gap-2').children(
                        h.h3.class('font-bold text-lg break-words').children(name),
                        h.p
                          .class('theme-text-muted text-sm')
                          .children(
                            `${id ? id.slice(0, 6) : 'Main room'} · ${room.calls} calls · ${room.pattern} · ${time(room.updated)}`
                          ),
                        ...(edit
                          ? [
                              ...(edit.action.kind === 'rename'
                                ? [
                                    h.input
                                      .attr('aria-label', 'Room name')
                                      .attr('maxlength', String(MAX_ROOM_NAME_LENGTH))
                                      .class(field)
                                      .value(edit.action.name)
                                      .on('input', ({ value }) => Msg.Name({ value })),
                                  ]
                                : [
                                    h.p.children(
                                      edit.action.kind === 'delete'
                                        ? 'Permanently delete this game and its room code?'
                                        : 'Replace this PIN and sign out all callers in this room?'
                                    ),
                                  ]),
                              h.div
                                .class(row)
                                .children(
                                  button(
                                    edit.action.kind === 'rename' ? 'Save name' : confirmation,
                                    Msg.Run(edit),
                                    'theme-btn-primary'
                                  ),
                                  button('Cancel', Msg.Cancel())
                                ),
                            ]
                          : [
                              h.div
                                .class(row)
                                .children(
                                  button('Rename', Msg.Edit({ id, action: { kind: 'rename', name: room.name } })),
                                  button('Reset PIN', Msg.Edit({ id, action: { kind: 'reset' } })),
                                  ...(id
                                    ? [button('Delete', Msg.Edit({ id, action: { kind: 'delete' } }), 'text-red-200')]
                                    : [])
                                ),
                            ])
                      )
                    })
                  ),
                  h.section
                    .class(panel)
                    .children(
                      h.h2.class(heading).children('Host links'),
                      h.p
                        .class('theme-text-muted text-sm')
                        .children('Each link creates one room and expires after 24 hours. Copy it when you create it.'),
                      button('Create host link', run('issue'), primary),
                      ...(links.length
                        ? links.map((link) =>
                            h.div
                              .class('border-t pt-3 flex items-center justify-between gap-2')
                              .children(
                                h.div.children(
                                  h.strong.class('font-mono').children(link.digest.slice(0, 8)),
                                  h.p.class('text-sm theme-text-muted').children(`Expires ${time(link.expires)}`)
                                ),
                                button('Revoke', Msg.Run({ id: '', action: { kind: 'revoke', digest: link.digest } }))
                              )
                          )
                        : [h.p.class('text-sm theme-text-muted').children('No unused links.')])
                    )
                ),
              ]
            : [
                h.form
                  .class(panel)
                  .on('submit', Msg.Run(list))
                  .children(
                    h.label.class('font-bold flex flex-col gap-2').children(
                      'Admin key',
                      h.input
                        .class(field)
                        .attr('type', 'password')
                        .disabled(m.busy)
                        .attr('autocomplete', 'current-password')
                        .value(m.key)
                        .on('input', ({ value }) => Msg.Key({ value }))
                    ),
                    h.p
                      .class('theme-text-muted text-sm')
                      .children('Use your separate admin key. Reloading this page signs you out.'),
                    h.button
                      .attr('type', 'submit')
                      .class('theme-btn-highlight rounded-xl p-3 font-bold')
                      .disabled(m.busy || !m.key.trim())
                      .children(m.busy ? 'Checking…' : 'Sign in')
                  ),
              ])
        )
    )
  },
})
