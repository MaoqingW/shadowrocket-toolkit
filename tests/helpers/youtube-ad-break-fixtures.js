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

export function displaySlot(options = {}) {
  const common = [153515154, 172660663]
  const header = message(
    wrap(
      [1, 168777401, 5, 403122092, 5, 1, 5, 1],
      options.label ?? 'Sponsored',
    ),
    wrap([2, 183314536, 1], options.headerLayout ?? 'engagement_header.eml-fe'),
  )
  const card = message(
    wrap(
      [1, 168777401, 5, 1176, 9, 3, 325347951, 2, 169495254, 3, 1],
      options.url ?? 'https://www.youtube.com/pagead/adview?fixture=1',
    ),
    wrap(
      [2, 183314536, 1],
      options.cardLayout ?? 'panel_image_carousel_card_one_button.eml-fe',
    ),
  )
  const panel = message(
    wrap([2, 194605894, 1, ...common], header),
    wrap([3, 49399797, 1, 50195462, 1, ...common], card),
  )
  return message(
    wrap(
      [424701016, 2, 1, options.type ?? 357104971, 2, 361256913, 1, 138681066],
      panel,
    ),
    options.sibling ?? [],
  )
}
