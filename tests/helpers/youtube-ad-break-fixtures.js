// Entirely synthetic. No video IDs, sessions, signatures or captured bytes.
import { field, message, uint, wrap } from './youtube-fixtures.js'
export const adViewPath = [
  2, 1, 500272857, 2, 500604390, 1, 500272857, 2, 61554017, 4, 1, 1,
]
export const context = message(
  field(6, 'service-fixture'),
  wrap([27, 1], 'state-fixture'),
)
export const session = message(
  field(1, uint(0), 0),
  field(4, 'session-fixture'),
)
export const metadata = message(
  field(1, uint(1234), 0),
  field(3, uint(2), 0),
  field(14, 'placement-metadata'),
)
export function placement(extension = 61554017) {
  return field(
    extension,
    message(
      wrap([13, 106875026], field(1, 'endpoint-fixture')),
      field(14, 'opaque-player-fixture'),
    ),
  )
}
export function slot(
  url = 'https://www.youtube.com/pagead/adview?fixture=1',
  sibling = [],
) {
  return message(wrap([424701016, ...adViewPath], url), sibling)
}
export function response(options = {}) {
  return message(
    field(1, options.context ?? context),
    options.placement === null
      ? []
      : wrap(
          [2, 84813246],
          message(
            metadata,
            ...(options.items ?? [placement(), placement()]).map((value) =>
              field(2, value),
            ),
          ),
        ),
    field(5, uint(options.flag ?? 0), 0),
    field(8, session),
    options.slot === null ? [] : field(10, options.slot ?? slot()),
    options.unknown ?? [],
  )
}
export function expected(options = {}) {
  return response({
    ...options,
    items: options.keepItems ?? [],
    slot: options.keepSlot ?? null,
  })
}
