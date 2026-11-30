// Synthetic fixtures only. No captured account, device or video data.
import { Buffer } from 'node:buffer'
export function uint(value) {
  const bytes = []
  do {
    bytes.push((value % 128) | (value >= 128 ? 128 : 0))
    value = Math.floor(value / 128)
  } while (value)
  return Buffer.from(bytes)
}
export function field(no, data, wire = 2) {
  const value = typeof data === 'string' ? Buffer.from(data) : Buffer.from(data)
  return Buffer.concat([
    uint(no * 8 + wire),
    ...(wire === 2 ? [uint(value.length)] : []),
    value,
  ])
}
export const message = (...fields) =>
  Buffer.concat(fields.map((value) => Buffer.from(value)))
export function wrap(path, body) {
  return path.reduceRight((data, no) => field(no, data), body)
}
export const paths = [
  [9, 58173949, 1, 58174010, 4, 49399797],
  [10, 49399797],
  [10, 49399797, 32, 1, 6],
]
export function richItem(ad = false, options = {}) {
  const renderer = options.renderer ?? 454362329
  const trackPath =
    renderer === 454362329 ? [32, 10, 2, 8, 325347951, 2, 169495254, 3, 1] : []
  const video = ad
    ? wrap(
        [1, 168777401, 5, renderer, ...trackPath],
        options.url ?? 'https://www.youtube.com/pagead/adview?fixture=1',
      )
    : wrap([1, 168777401, 5, 1234567], 'normal-video-fixture')
  const layout = wrap(
    [2, 183314536, 1],
    options.layout ??
      (ad ? 'video_display_full_buttoned_layout.eml-fe' : 'lockup.eml-fe'),
  )
  return wrap(
    [153515154, 172660663],
    message(video, layout, field(3, ad ? 'Sponsored' : 'Video')),
  )
}
export function card(items = [richItem(true)]) {
  return field(50195462, message(...items.map((item) => field(1, item))))
}
export function browse(
  path = paths[0],
  items = [card([richItem(false)]), card()],
) {
  return wrap(
    path,
    message(
      ...items.map((item) => field(1, item)),
      field(2, 'continuation-fixture'),
      field(77, [255, 0, 129]),
    ),
  )
}
