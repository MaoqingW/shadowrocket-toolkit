import { readFileSync } from 'node:fs'
import { Buffer } from 'node:buffer'
import { URL, fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { expect, test } from 'vitest'
import { validateModule } from '../tools/validate-module.js'
import { field, message, uint, wrap } from './helpers/youtube-fixtures.js'
import {
  response,
  expected,
  placement,
  slot,
  displaySlot,
} from './helpers/youtube-ad-break-fixtures.js'
const script = readFileSync(
  new URL('../scripts/youtube/response.js', import.meta.url),
  'utf8',
)
const target =
  'https://youtubei.googleapis.com/youtubei/v1/player/ad_break?fixture=1'
function execute(body, options = {}) {
  const results = []
  runInNewContext(
    script,
    {
      $request: { url: options.url ?? target, method: 'POST' },
      $response: {
        body,
        status: options.status ?? 200,
        headers: {
          'Content-Type': options.contentType ?? 'application/x-protobuf',
        },
      },
      ...(!options.noArgument
        ? { $argument: options.argument ?? 'adBreakExperiment=strip-config' }
        : {}),
      $done: (value) => results.push(value),
      console: options.console ?? { log: (line) => options.logs?.push(line) },
      Uint8Array,
      ArrayBuffer,
    },
    { timeout: 3000 },
  )
  expect(results).toHaveLength(1)
  return results[0]
}
test('explicit experiment strips known placement objects and slot, preserving response state and session bytes', () => {
  expect(Buffer.from(execute(response()).body ?? [])).toEqual(expected())
})
test('stable scripts without the exact experimental argument leave ad_break untouched', () => {
  for (const options of [
    { noArgument: true },
    { argument: '' },
    { argument: 'adBreakExperiment=other' },
    { argument: { adBreakExperiment: 'strip-config' } },
  ])
    expect(execute(response(), options)).toEqual({})
})
test('unknown roots, placement metadata, unknown repeated entries and slot siblings retain original bytes', () => {
  const unknown = message(field(99, 'opaque-root'), field(5, [128, 0], 0))
  // Root duplicate flag is ambiguous and must be rejected instead of rewritten.
  expect(execute(response({ unknown }))).toEqual({})
  const future = field(99999999, 'unknown-item'),
    sibling = field(999, 'unknown-slot-sibling')
  const options = {
    items: [placement(), future, placement()],
    slot: slot(undefined, sibling),
    unknown: field(99, 'opaque-root'),
  }
  expect(Buffer.from(execute(response(options)).body ?? [])).toEqual(
    expected({ ...options, keepItems: [future], keepSlot: sibling }),
  )
})
test('both observed no-ad variants pass through without synthesizing or replacing state', () => {
  expect(
    execute(response({ flag: 1, items: [field(84818269, [])], slot: null })),
  ).toEqual({})
  expect(execute(response({ flag: 1, placement: null, slot: null }))).toEqual(
    {},
  )
})
test('recognition requires a known slot, exact adview host/path and known placement structure together', () => {
  for (const options of [
    { slot: null },
    { slot: slot('https://example.invalid/pagead/adview') },
    { items: [field(99999999, 'unknown')] },
    { flag: 2 },
    { items: [field(61554017, 'not-protobuf')] },
    { slot: field(424701016, 'broken-protobuf') },
  ])
    expect(execute(response(options))).toEqual({})
})
test('truncated envelopes and malformed known nested objects discard every edit', () => {
  const input = response()
  for (const body of [
    input.subarray(0, -1),
    message(input, [128]),
    message(input, [0]),
    response({ items: [wrap([61554017, 13], [255])] }),
    response({ slot: wrap([424701016, 2], [255]) }),
  ])
    expect(execute(body)).toEqual({})
})
test('experimental handler is idempotent and cannot consume legacy player paths', () => {
  const output = execute(response())
  expect(output.body).toBeDefined()
  expect(execute(output.body)).toEqual({})
  expect(
    execute(response(), { url: target.replace('/ad_break', '/ad_break/more') }),
  ).toEqual({})
  const legacy = message(field(4, 'stream'), field(7, 'legacy-ad'))
  expect(
    Buffer.from(
      execute(legacy, {
        url: 'https://youtubei.googleapis.com/youtubei/v1/player',
      }).body ?? [],
    ),
  ).toEqual(field(4, 'stream'))
  expect(
    execute(message(field(2, 'legacy-opaque'), field(10, 'legacy-opaque')), {
      url: 'https://youtubei.googleapis.com/youtubei/v1/player',
    }),
  ).toEqual({})
})
test('response status varint encoding is never normalized or changed', () => {
  const input = response(),
    flag = field(5, uint(0), 0),
    replacement = field(5, [128, 0], 0)
  const pos = input.indexOf(flag)
  const body = message(
    input.subarray(0, pos),
    replacement,
    input.subarray(pos + flag.length),
  )
  const output = execute(body)
  expect(output.body).toBeDefined()
  expect(Buffer.from(output.body).includes(replacement)).toBe(true)
})
test('stable module remains scoped to browse/player/get_watch; opt-in supplement matches only ad_break', () => {
  const stable = readFileSync(
    new URL('../modules/youtube-ad-filter.sgmodule', import.meta.url),
    'utf8',
  )
  expect(stable).not.toContain('ad_break')
  const url = new URL(
    '../modules/youtube-ad-break-experimental.sgmodule',
    import.meta.url,
  )
  let supplement = ''
  try {
    supplement = readFileSync(url, 'utf8')
  } catch {
    /* missing implementation */
  }
  expect(validateModule(supplement, fileURLToPath(url))).toEqual([])
  const pattern = supplement.match(/pattern=([^,]+)/)?.[1]
  expect(pattern).toBeTruthy()
  expect(new RegExp(pattern).test(target)).toBe(true)
  expect(new RegExp(pattern).test(target.replace('/ad_break', ''))).toBe(false)
  expect(supplement).toContain('argument=adBreakExperiment=strip-config')
  expect(supplement).toContain('hostname = %APPEND% youtubei.googleapis.com')
  expect(supplement).not.toMatch(/\[Rule\]|\[URL Rewrite\]|googlevideo|QUIC/)
})

test('malformed payload inside the known ad endpoint is not silently deleted', () => {
  const broken = field(
    61554017,
    message(wrap([13, 106875026], [255]), field(14, 'opaque')),
  )
  expect(execute(response({ items: [broken] }))).toEqual({})
})

test('module argument reaches the experiment and logs only whitelisted diagnostics', () => {
  const module = readFileSync(
    new URL(
      '../modules/youtube-ad-break-experimental.sgmodule',
      import.meta.url,
    ),
    'utf8',
  )
  const argument = module.match(/(?:^|,)argument=([^,]+)/m)?.[1]
  const logs = []
  const input = response({
    unknown: field(999, 'sensitive-canary-video-session'),
  })
  const result = execute(input, {
    argument,
    logs,
    url: target + '&token=sensitive-canary-query',
  })
  expect(result.body).toBeDefined()
  expect(logs).toHaveLength(1)
  expect(logs[0]).toBe(
    '[YTAdBreak] ' +
      JSON.stringify({
        hit: true,
        parameterValid: true,
        beforeBytes: input.length,
        afterBytes: result.body.length,
        placementsRemoved: 2,
        slotsRemoved: 1,
        reason: 'filtered',
      }),
  )
  expect(logs[0]).not.toMatch(/sensitive-canary|https:|token|session|Sponsored/)
})
test.each([
  [{ noArgument: true }, 'argument-mismatch'],
  [{ argument: 'private-argument-canary' }, 'argument-mismatch'],
  [{ status: 503 }, 'http-status'],
  [{ contentType: 'application/json' }, 'content-type'],
])(
  'experimental pass-through logs a fixed reason without argument or header values',
  (options, reason) => {
    const logs = []
    expect(execute(response(), { ...options, logs })).toEqual({})
    expect(logs).toHaveLength(1)
    expect(JSON.parse(logs[0].slice('[YTAdBreak] '.length)).reason).toBe(reason)
    expect(logs[0]).not.toContain('private-argument-canary')
  },
)
test('unchanged and malformed experiments report byte counts and no deleted objects', () => {
  for (const [input, reason] of [
    [response({ flag: 1, placement: null, slot: null }), 'status-not-zero'],
    [response({ slot: null }), 'missing-ad-branches'],
    [new Uint8Array([255]), 'parse-or-script-error'],
  ]) {
    const logs = []
    expect(execute(input, { logs })).toEqual({})
    expect(logs).toHaveLength(1)
    expect(JSON.parse(logs[0].slice('[YTAdBreak] '.length))).toMatchObject({
      parameterValid: true,
      beforeBytes: input.length,
      afterBytes: input.length,
      placementsRemoved: 0,
      slotsRemoved: 0,
      reason,
    })
  }
})
test('logging failures cannot change filtering, and non-experimental interfaces stay quiet', () => {
  expect(
    Buffer.from(
      execute(response(), {
        console: {
          log() {
            throw new Error('logger-canary')
          },
        },
      }).body ?? [],
    ),
  ).toEqual(expected())
  const logs = []
  execute(field(1, 'opaque'), {
    url: 'https://youtubei.googleapis.com/youtubei/v1/browse',
    logs,
  })
  execute(response(), {
    url: target.replace('/ad_break', '/ad_break/more'),
    logs,
  })
  expect(logs).toHaveLength(0)
})

test('display branch removes the complete confirmed slot with no placement and keeps opaque root777 intact', () => {
  const options = {
    placement: null,
    slot: displaySlot(),
    unknown: message(field(777, [255, 0, 128]), field(777, 'second-unknown')),
  }
  const result = execute(response(options))
  expect(Buffer.from(result.body ?? [])).toEqual(
    response({ ...options, slot: null }),
  )
  expect(execute(response(options), { noArgument: true })).toEqual({})
})
test('display branch retains unknown slot wrapper siblings without leaving an empty recognized slot', () => {
  const sibling = field(999, 'opaque-sibling')
  const options = {
    placement: null,
    slot: displaySlot({ sibling }),
    unknown: field(777, 'opaque'),
  }
  expect(Buffer.from(execute(response(options)).body ?? [])).toEqual(
    response({ ...options, slot: sibling }),
  )
})
test('shared renderers alone, unknown layouts, ad labels alone or foreign tracking hosts do not trigger display edits', () => {
  for (const options of [
    { label: 'Normal' },
    { headerLayout: 'unknown' },
    { cardLayout: 'unknown' },
    { url: 'https://example.invalid/pagead/adview' },
    { type: 357104972 },
  ]) {
    expect(
      execute(response({ placement: null, slot: displaySlot(options) })),
    ).toEqual({})
  }
  expect(execute(response({ slot: displaySlot() }))).toEqual({}) // do not relax the video branch
})
test('malformed known display structures fail open while nonzero response state stays untouched', () => {
  const broken = wrap(
    [424701016, 2, 1, 357104971, 2, 361256913, 1, 138681066],
    [255],
  )
  expect(execute(response({ placement: null, slot: broken }))).toEqual({})
  expect(
    execute(response({ placement: null, slot: displaySlot(), flag: 1 })),
  ).toEqual({})
})
