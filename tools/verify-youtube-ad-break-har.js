// Explicit local-only audit for the four supplied ad_break responses.
// No source protobuf parser/handler is imported; never emit payloads or IDs.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { pathToFileURL, URL } from 'node:url'
import { runInNewContext } from 'node:vm'
import { splitWire } from './verify-youtube-har.js'

function uint(value) {
  const out = []
  do {
    out.push((value % 128) | (value >= 128 ? 128 : 0))
    value = Math.floor(value / 128)
  } while (value)
  return Buffer.from(out)
}
function packed(field, data) {
  return data.equals(field.data)
    ? field.raw
    : Buffer.concat([field.key, uint(data.length), data])
}
function get(bytes, path) {
  return !path.length
    ? [bytes]
    : splitWire(bytes)
        .filter((f) => f.no === path[0] && f.wire === 2)
        .flatMap((f) => get(f.data, path.slice(1)))
}
function oracle(before, summary) {
  return Buffer.concat(
    splitWire(before).flatMap((root) => {
      if (root.no === 2 && root.wire === 2) {
        const data = Buffer.concat(
          splitWire(root.data).map((renderer) => {
            if (renderer.no !== 84813246 || renderer.wire !== 2)
              return renderer.raw
            const items = Buffer.concat(
              splitWire(renderer.data).flatMap((item) => {
                if (item.no === 2 && item.wire === 2) {
                  const content = splitWire(item.data)
                  if (
                    content.length === 1 &&
                    content[0].no === 61554017 &&
                    content[0].wire === 2
                  ) {
                    summary.placementsRemoved++
                    return []
                  }
                }
                return [item.raw]
              }),
            )
            return packed(renderer, items)
          }),
        )
        return [packed(root, data)]
      }
      if (root.no === 10 && root.wire === 2) {
        const data = Buffer.concat(
          splitWire(root.data).flatMap((f) => {
            if (f.no === 424701016 && f.wire === 2) {
              summary.slotsRemoved++
              return []
            }
            return [f.raw]
          }),
        )
        return data.length ? [packed(root, data)] : []
      }
      return [root.raw]
    }),
  )
}
export function verifyAdBreak(before, after) {
  const summary = {
    placementsRemoved: 0,
    slotsRemoved: 0,
    contextPreserved: false,
    statusPreserved: false,
    sessionPreserved: false,
  }
  const expected = oracle(before, summary)
  if (!expected.equals(after))
    throw new Error('ad_break wire preservation comparison failed')
  const original = splitWire(before),
    output = splitWire(after)
  for (const [no, key] of [
    [1, 'contextPreserved'],
    [5, 'statusPreserved'],
    [8, 'sessionPreserved'],
  ]) {
    const a = original.filter((f) => f.no === no),
      b = output.filter((f) => f.no === no)
    assert(
      a.length === 1 && b.length === 1 && a[0].raw.equals(b[0].raw),
      'control state changed',
    )
    summary[key] = true
  }
  // Reparse known output envelopes; opaque unknown children stay byte-identical.
  for (const data of get(after, [1])) splitWire(data)
  for (const data of get(after, [8])) splitWire(data)
  for (const data of get(after, [2, 84813246])) splitWire(data)
  return summary
}
function execute(script, entry, body, experiment, expectedPlacements = 2) {
  let result,
    calls = 0
  const logs = []
  runInNewContext(
    script,
    {
      $request: { url: entry.request.url, method: entry.request.method },
      $response: {
        body,
        status: entry.response.status,
        headers: Object.fromEntries(
          entry.response.headers.map((h) => [h.name, h.value]),
        ),
      },
      ...(experiment ? { $argument: 'adBreakExperiment=strip-config' } : {}),
      $done: (value) => {
        calls++
        result = value
      },
      console: { log: (line) => logs.push(line) },
      Uint8Array,
      ArrayBuffer,
    },
    { timeout: 5000 },
  )
  assert(calls === 1, 'unexpected completion count')
  const output = result.body ? Buffer.from(result.body) : body
  assert(
    logs.length === 1 && logs[0].startsWith('[YTAdBreak] '),
    'diagnostic missing',
  )
  const diagnostic = JSON.parse(logs[0].slice('[YTAdBreak] '.length))
  assert(
    Object.keys(diagnostic).join(',') ===
      'hit,parameterValid,beforeBytes,afterBytes,placementsRemoved,slotsRemoved,reason',
    'unexpected diagnostic fields',
  )
  assert(diagnostic.hit === true && diagnostic.parameterValid === experiment)
  if (experiment) {
    assert(
      diagnostic.beforeBytes === body.length &&
        diagnostic.afterBytes === output.length,
      'diagnostic size mismatch',
    )
    const changed = !body.equals(output)
    assert(
      diagnostic.placementsRemoved === (changed ? expectedPlacements : 0) &&
        diagnostic.slotsRemoved === (changed ? 1 : 0),
      'diagnostic count mismatch',
    )
    assert(
      ['filtered', 'status-not-zero', 'parse-or-script-error'].includes(
        diagnostic.reason,
      ),
      'unexpected supplied sample reason',
    )
  } else assert(diagnostic.reason === 'argument-mismatch')
  return output
}
export function verifyAdBreakHar(file) {
  const entries = JSON.parse(readFileSync(file, 'utf8')).log.entries
  const script = readFileSync(
    new URL('../scripts/youtube/response.js', import.meta.url),
    'utf8',
  )
  const samples = entries
    .map((entry, index) => ({ entry, index }))
    .filter(
      ({ entry }) =>
        new URL(entry.request.url).hostname === 'youtubei.googleapis.com' &&
        new URL(entry.request.url).pathname === '/youtubei/v1/player/ad_break',
    )
  assert(
    entries.length === 220 && samples.length === 4,
    'unexpected supplied HAR coverage',
  )
  const sizes = new Map([
    [17, 502152],
    [24, 5213],
    [27, 412998],
    [30, 5146],
  ])
  const reports = samples.map(({ entry, index }) => {
    assert(
      entry.request.method === 'POST' &&
        entry.response.status === 200 &&
        entry.response.content.mimeType === 'application/x-protobuf' &&
        entry.response.content.encoding === 'base64',
    )
    assert(
      /^[A-Za-z0-9+/=\s]+$/.test(entry.request.postData.text),
      'expected base64 request',
    )
    const request = Buffer.from(entry.request.postData.text, 'base64')
    splitWire(request)
    const before = Buffer.from(entry.response.content.text, 'base64')
    assert(before.length === sizes.get(index), 'unexpected sample size')
    const after = execute(script, entry, before, true)
    const audit = verifyAdBreak(before, after)
    const hasAds = index === 17 || index === 27
    assert(
      audit.placementsRemoved === (hasAds ? 2 : 0) &&
        audit.slotsRemoved === (hasAds ? 1 : 0),
      'unexpected removed object count',
    )
    if (!hasAds) assert(before.equals(after), 'no-ad sample changed')
    assert(
      execute(script, entry, before, false).equals(before),
      'stable mode intercepted ad_break',
    )
    for (const broken of [
      before.subarray(0, -1),
      Buffer.concat([before, Buffer.from([128])]),
    ])
      assert(
        execute(script, entry, broken, true).equals(broken),
        'damaged sample partially rewritten',
      )
    const root = splitWire(before)
    return {
      entry: index,
      bytesBefore: before.length,
      bytesAfter: after.length,
      changed: !before.equals(after),
      ...audit,
      control27Present: get(before, [1, 27]).length > 0,
      rootFields: root.map((f) => ({
        no: f.no,
        wire: f.wire,
        ...(f.data ? { payloadBytes: f.data.length } : {}),
      })),
    }
  })
  const sample = (i) => Buffer.from(entries[i].response.content.text, 'base64')
  const token = get(sample(24), [1, 27, 1])[0]
  const laterRequest = Buffer.from(entries[27].request.postData.text, 'base64')
  const controlPropagated = get(laterRequest, [1, 5, 33, 1]).some((value) =>
    value.equals(token),
  )
  assert(controlPropagated, 'control propagation evidence changed')
  const videoPath = [
    10, 424701016, 2, 1, 500272857, 2, 500604390, 1, 500272857, 2, 61554017, 1,
    11, 1,
  ]
  const videos = get(sample(17), videoPath)
  const linkedPaths = [
    '/api/stats/playback',
    '/api/stats/ads',
    '/api/stats/watchtime',
  ]
  const playbackLinks = Object.fromEntries(
    linkedPaths.map((path) => [
      path,
      entries.some((entry) => {
        const url = new URL(entry.request.url)
        return (
          url.pathname === path &&
          [...url.searchParams.values()].some((value) =>
            videos.some((id) => id.equals(Buffer.from(value))),
          )
        )
      }),
    ]),
  )
  assert(
    Object.values(playbackLinks).every(Boolean),
    'ad playback correlation missing',
  )
  const root8 = reports.map(({ entry }) => get(sample(entry), [8])[0])
  return {
    source: 'private HAR, no payloads exported',
    entries: entries.length,
    statuses: entries.reduce(
      (counts, e) => (
        (counts[e.response.status] = (counts[e.response.status] || 0) + 1),
        counts
      ),
      {},
    ),
    samples: reports,
    control24PropagatedIntoRequest27: controlPropagated,
    root8UniqueAcrossFour:
      new Set(root8.map((data) => data.toString('base64'))).size === 4,
    adVideoPlaybackLinks: playbackLinks,
    adVideoAlsoPresentInNext: videos.some((id) =>
      Buffer.from(entries[18].response.content.text, 'base64').includes(id),
    ),
  }
}
export function verifyDisplayHar(file) {
  const entries = JSON.parse(readFileSync(file, 'utf8')).log.entries
  const candidates = entries
    .map((entry, index) => ({ entry, index }))
    .filter(
      ({ entry }) =>
        new URL(entry.request.url).hostname === 'youtubei.googleapis.com' &&
        new URL(entry.request.url).pathname === '/youtubei/v1/player/ad_break',
    )
  assert(
    entries.length === 142 &&
      candidates.length === 1 &&
      candidates[0].index === 41,
    'unexpected display HAR',
  )
  const entry = candidates[0].entry
  assert(
    entry.response.status === 200 &&
      entry.response.content.encoding === 'base64' &&
      entry.response.content.mimeType === 'application/x-protobuf',
  )
  const before = Buffer.from(entry.response.content.text, 'base64')
  assert(before.length === 280730)
  const script = readFileSync(
    new URL('../scripts/youtube/response.js', import.meta.url),
    'utf8',
  )
  const after = execute(script, entry, before, true, 0)
  const audit = verifyAdBreak(before, after)
  assert(audit.placementsRemoved === 0 && audit.slotsRemoved === 1)
  assert(!splitWire(before).some((f) => f.no === 2))
  const original777 = splitWire(before).filter((f) => f.no === 777),
    output777 = splitWire(after).filter((f) => f.no === 777)
  assert(
    original777.length === 1 &&
      output777.length === 1 &&
      original777[0].raw.equals(output777[0].raw),
    'root777 changed',
  )
  assert(
    execute(script, entry, before, false, 0).equals(before),
    'missing parameter changed display',
  )
  for (const broken of [
    before.subarray(0, -1),
    Buffer.concat([before, Buffer.from([128])]),
  ])
    assert(
      execute(script, entry, broken, true, 0).equals(broken),
      'damaged display changed',
    )
  return {
    entries: entries.length,
    entry: 41,
    bytesBefore: before.length,
    bytesAfter: after.length,
    ...audit,
    root777Preserved: true,
    unknownRoot777PayloadBytes: original777[0].data.length,
  }
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    const display = process.argv[2] === '--display'
    assert(process.argv.length === (display ? 4 : 3))
    console.log(
      JSON.stringify(
        display
          ? verifyDisplayHar(process.argv[3])
          : verifyAdBreakHar(process.argv[2]),
        null,
        2,
      ),
    )
  } catch {
    console.error('ad_break HAR 验证失败；为保护隐私不打印原始异常或正文。')
    process.exitCode = 1
  }
}
