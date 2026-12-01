import { existsSync, readFileSync } from 'node:fs'
import { Buffer } from 'node:buffer'
import { URL, fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { expect, test } from 'vitest'
import { validateModule } from '../tools/validate-module.js'
import {
  browse,
  card,
  field,
  message,
  paths,
  richItem,
  wrap,
} from './helpers/youtube-fixtures.js'

const scriptUrl = new URL('../scripts/youtube/response.js', import.meta.url)
const moduleUrl = new URL(
  '../modules/youtube-ad-filter.sgmodule',
  import.meta.url,
)
const script = existsSync(scriptUrl)
  ? readFileSync(scriptUrl, 'utf8')
  : '$done({})'
const target = 'https://youtubei.googleapis.com/youtubei/v1/browse?fixture=1'
function execute(body, options = {}) {
  const results = []
  const response = options.response ?? {
    body,
    status: 200,
    headers: { 'Content-Type': 'application/x-protobuf', ...options.headers },
  }
  runInNewContext(
    script,
    {
      $request: {
        url: options.url ?? target,
        method: options.method ?? 'POST',
      },
      $response: response,
      $done: (r) => results.push(r),
      Uint8Array,
      ArrayBuffer,
    },
    { timeout: 3000 },
  )
  expect(results).toHaveLength(1)
  return results[0]
}

// Regression: deleting 172660663 globally would destroy the normal card too.
test.each(paths)(
  'removes the complete ad card at known browse path %j',
  (...path) => {
    const result = execute(browse(path))
    expect(Buffer.from(result.body ?? [])).toEqual(
      browse(path, [card([richItem(false)])]),
    )
  },
)
test('keeps every non-ad rich item in a mixed section', () => {
  expect(
    Buffer.from(
      execute(browse(paths[0], [card([richItem(false), richItem(true)])])).body,
    ),
  ).toEqual(browse(paths[0], [card([richItem(false)])]))
})
test('retains unknown siblings, repeated fields, ordering, 64-bit values and a noncanonical varint', () => {
  const unknown = message(
    field(123, [255, 0, 255]),
    field(321, [255, 255, 255, 255, 255, 255, 255, 255, 255, 1], 0),
    field(322, [128, 0], 0),
    field(123, 'repeat'),
    field(90, new Uint8Array(8), 1),
    field(91, new Uint8Array(4), 5),
  )
  const before = message(unknown, browse(), unknown)
  expect(Buffer.from(execute(before).body)).toEqual(
    message(unknown, browse(paths[0], [card([richItem(false)])]), unknown),
  )
})
test('does not classify a shared field number, layout alone or incidental ad text as advertising', () => {
  for (const item of [
    richItem(false),
    richItem(true, { layout: 'unknown-layout' }),
    richItem(true, { url: 'https://example.invalid/pagead/adview' }),
    richItem(true, { renderer: 999999 }),
    richItem(false, { layout: 'video_display_full_buttoned_layout.eml-fe' }),
  ]) {
    expect(execute(browse(paths[0], [card([item])]))).toEqual({})
  }
})
test('leaves an unknown container untouched even when it contains a known ad', () => {
  expect(execute(wrap([123, ...paths[0]], browse()))).toEqual({})
})
test('handles Uint8Array subviews, ArrayBuffer and byte arrays without including unrelated backing bytes', () => {
  const data = browse(),
    backing = message(field(1, 'padding'), data, field(1, 'padding'))
  const offset = field(1, 'padding').length
  for (const body of [
    new Uint8Array(backing.buffer, backing.byteOffset + offset, data.length),
    data.buffer.slice(data.byteOffset, data.byteOffset + data.length),
    [...data],
  ]) {
    expect(Buffer.from(execute(body).body)).toEqual(
      browse(paths[0], [card([richItem(false)])]),
    )
  }
})
test('does not modify string bodies, bodyBytes-only adapters, bad byte arrays or non-target responses', () => {
  for (const body of [
    'not binary',
    null,
    [256],
    [-1],
    [1.5],
    {},
    new Uint8Array(4194305),
  ])
    expect(execute(body)).toEqual({})
  for (const url of [
    'https://youtubei.googleapis.com/youtubei/v1/browse/more',
    'https://youtubei.googleapis.com.evil.invalid/youtubei/v1/browse',
    'https://youtubei.googleapis.com/youtubei/v1/search',
    'https://rr1.googlevideo.com/initplayback',
  ])
    expect(execute(browse(), { url })).toEqual({})
  expect(execute(browse(), { method: 'GET' })).toEqual({})
  expect(
    execute(null, { response: { bodyBytes: browse(), status: 200 } }),
  ).toEqual({})
  expect(
    execute(browse(), { response: { body: browse(), status: 500 } }),
  ).toEqual({})
  expect(
    execute(browse(), { headers: { 'Content-Type': 'application/json' } }),
  ).toEqual({})
})
test('fails open for truncated messages, illegal tags, broken nested data and compressed bodies', () => {
  for (const bad of [
    message(browse(), [0]),
    message(browse(), [128]),
    message(browse(), [10, 255]),
    wrap(paths[0], [10, 255]),
    new Uint8Array([31]),
    new Uint8Array([255, 255, 255, 255, 255, 1]),
    message(browse(), field(333, new Uint8Array(11).fill(128), 0)),
    new Uint8Array([31, 139, 8, 0]),
  ])
    expect(execute(bad)).toEqual({})
})
test('unexpected host object exceptions return the original response once', () => {
  expect(
    execute(null, {
      response: {
        get body() {
          throw new Error('fixture')
        },
      },
    }),
  ).toEqual({})
})
test('removes stale entity headers only after a successful edit', () => {
  const result = execute(browse(), {
    headers: {
      'Content-Encoding': 'br',
      'Content-Length': '999',
      ETag: 'fixture',
      'Content-MD5': 'fixture',
      Digest: 'fixture',
      'X-Trace': 'fixture',
    },
  })
  expect(result.headers).toEqual({
    'Content-Type': 'application/x-protobuf',
    'X-Trace': 'fixture',
  })
  expect(execute(browse(paths[0], [card([richItem(false)])]))).toEqual({})
})
test('player removes only top-level adPlacements (7) and adSlots (68)', () => {
  const normal = message(
    field(2, 'playability-opaque'),
    field(4, 'streaming-opaque'),
    field(9, 'tracking-opaque'),
    field(500, 'unknown'),
  )
  const body = message(
    normal,
    field(7, 'ad-placement-opaque'),
    field(68, 'ad-slot-opaque'),
  )
  expect(
    Buffer.from(
      execute(body, {
        url: 'https://youtubei.googleapis.com/youtubei/v1/player',
      }).body,
    ),
  ).toEqual(normal)
  expect(
    execute(normal, {
      url: 'https://youtubei.googleapis.com/youtubei/v1/player',
    }),
  ).toEqual({})
})
test('get_watch filters only player under 1→2, keeping next and unknown content byte-identical', () => {
  const keep = field(4, 'streaming-opaque'),
    next = field(3, field(7, 'not-a-player'))
  const input = field(1, message(field(2, message(keep, field(7, 'ad'))), next))
  expect(
    Buffer.from(
      execute(input, {
        url: 'https://youtubei.googleapis.com/youtubei/v1/get_watch',
      }).body,
    ),
  ).toEqual(field(1, message(field(2, keep), next)))
})
test('module has bounded binary interception and precise MITM, with no routing or CDN changes', () => {
  const module = existsSync(moduleUrl) ? readFileSync(moduleUrl, 'utf8') : ''
  expect(validateModule(module, fileURLToPath(moduleUrl))).toEqual([])
  expect(module).toContain(
    'script-path=https://raw.githubusercontent.com/MaoqingW/shadowrocket-toolkit/refs/heads/main/scripts/youtube/response.js',
  )
  expect(module).toContain('binary-body-mode=1')
  expect(module).toContain('max-size=4194304')
  expect(module).toContain('hostname = %APPEND% youtubei.googleapis.com')
  expect(module).not.toMatch(
    /\[Rule\]|\[URL Rewrite\]|googlevideo|initplayback/,
  )
})

test('ambiguous duplicate normal/ad video renderers in one item remain intact', () => {
  const both = message(richItem(true), richItem(false))
  expect(execute(browse(paths[0], [card([both])]))).toEqual({})
})
test('a scan budget overflow fails open instead of producing partial edits', () => {
  const many = message(
    browse(),
    ...Array.from({ length: 50001 }, () => field(200, [0], 0)),
  )
  expect(execute(many)).toEqual({})
})
test('larger than 2 MiB retains opaque bytes with only the known ad removed', () => {
  const opaque = field(500, new Uint8Array(2200000).fill(255))
  const actual = Buffer.from(execute(message(opaque, browse())).body)
  const expected = message(opaque, browse(paths[0], [card([richItem(false)])]))
  // Compare every byte without generic object traversal over millions of keys.
  expect(actual.equals(expected)).toBe(true)
})
