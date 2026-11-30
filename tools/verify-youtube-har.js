// Local-only verifier. Prints counts/sizes, never captured values or bodies.
// Independent wire oracle: deliberately does not import the production parser.
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { pathToFileURL, URL } from 'node:url'
import { runInNewContext } from 'node:vm'
import { performance } from 'node:perf_hooks'

function varint(bytes, cursor) {
  let value = 0n
  for (let i = 0; i < 10; i++) {
    assert(cursor.pos < bytes.length, 'truncated oracle varint')
    const byte = bytes[cursor.pos++]
    value |= BigInt(byte & 127) << BigInt(i * 7)
    if (!(byte & 128)) {
      assert(i < 9 || byte <= 1)
      return value
    }
  }
  throw new Error('invalid oracle varint')
}
function uint(value) {
  const out = []
  do {
    out.push((value % 128) | (value >= 128 ? 128 : 0))
    value = Math.floor(value / 128)
  } while (value)
  return Buffer.from(out)
}
export function splitWire(bytes) {
  const cursor = { pos: 0 },
    result = []
  while (cursor.pos < bytes.length) {
    const start = cursor.pos,
      tag = varint(bytes, cursor),
      tagEnd = cursor.pos
    const no = Number(tag >> 3n),
      wire = Number(tag & 7n)
    assert(no > 0 && no <= 536870911)
    let data
    if (wire === 2) {
      const size = Number(varint(bytes, cursor)),
        end = cursor.pos + size
      assert(end <= bytes.length)
      data = bytes.subarray(cursor.pos, end)
      cursor.pos = end
    } else if (wire === 0) varint(bytes, cursor)
    else if (wire === 1 || wire === 5) cursor.pos += wire === 1 ? 8 : 4
    else throw new Error('unsupported oracle wire type')
    assert(cursor.pos <= bytes.length)
    result.push({
      no,
      wire,
      data,
      raw: bytes.subarray(start, cursor.pos),
      key: bytes.subarray(start, tagEnd),
    })
  }
  return result
}
const routes = [
  [9, 58173949, 1, 58174010, 4, 49399797],
  [10, 49399797],
  [10, 49399797, 32, 1, 6],
]
function get(bytes, path) {
  if (!path.length) return [bytes]
  return splitWire(bytes)
    .filter((f) => f.no === path[0] && f.wire === 2)
    .flatMap((f) => get(f.data, path.slice(1)))
}
function oracle(bytes, path, summary) {
  const current = path.join('.')
  const container = routes.some((route) => route.join('.') === current)
  return Buffer.concat(
    splitWire(bytes).flatMap((f) => {
      if (container && f.no === 1 && f.wire === 2) {
        // The supplied HAR has one rich item in each ad-only outer card.
        // Discovery uses marker conjunction, independently of production layout
        // allowlists and tracking paths. This is an audit oracle, not a rule.
        if (
          f.data.includes('https://www.youtube.com/pagead/adview') &&
          f.data.includes('Sponsored')
        ) {
          const wrapper = splitWire(f.data)
          assert(wrapper.length === 1 && wrapper[0].no === 50195462)
          const rich = splitWire(wrapper[0].data).filter((x) => x.no === 1)
          assert(rich.length === 1)
          assert(get(rich[0].data, [153515154, 172660663]).length === 1)
          summary.removedCards++
          return []
        }
        summary.retainedCards++
      }
      const next = path.concat(f.no)
      const descend =
        f.wire === 2 &&
        routes.some(
          (route) =>
            next.length <= route.length && next.every((n, i) => route[i] === n),
        )
      if (!descend) {
        summary.retainedFields++
        return [f.raw]
      }
      const data = oracle(f.data, next, summary)
      return [
        data.equals(f.data)
          ? f.raw
          : Buffer.concat([f.key, uint(data.length), data]),
      ]
    }),
  )
}
export function verifyBrowse(before, after) {
  const summary = { removedCards: 0, retainedCards: 0, retainedFields: 0 }
  const expected = oracle(before, [], summary)
  // Avoid assert byte dumps containing private HAR data on a failed comparison.
  if (!expected.equals(after))
    throw new Error('wire preservation comparison failed')
  oracle(after, [], { removedCards: 0, retainedCards: 0, retainedFields: 0 })
  return summary
}
function decodeContent(content) {
  assert(content.encoding === 'base64', 'expected HAR base64 response')
  return Buffer.from(content.text, 'base64')
}
export function verifyHar(file) {
  const entries = JSON.parse(readFileSync(file, 'utf8')).log.entries
  const script = readFileSync(
    new URL('../scripts/youtube/response.js', import.meta.url),
    'utf8',
  )
  const results = [],
    statuses = {},
    upstream = {},
    statsCpns = new Set(),
    ump = []
  for (const [index, entry] of entries.entries()) {
    const url = new URL(entry.request.url)
    const response = entry.response
    statuses[response.status] = (statuses[response.status] || 0) + 1
    if (/^\/youtubei\/v1\/(player|next|get_watch)$/.test(url.pathname))
      upstream[url.pathname.split('/').pop()] =
        (upstream[url.pathname.split('/').pop()] || 0) + 1
    if (
      url.pathname.startsWith('/api/stats/') &&
      (url.searchParams.get('is_ad') === '1' ||
        url.searchParams.has('adformat') ||
        url.searchParams.has('adcontext'))
    ) {
      const cpn = url.searchParams.get('cpn')
      if (cpn) statsCpns.add(cpn)
    }
    if (
      response.status === 200 &&
      response.content.mimeType === 'application/vnd.yt-ump'
    )
      ump.push(entry)
    if (
      url.hostname !== 'youtubei.googleapis.com' ||
      url.pathname !== '/youtubei/v1/browse'
    )
      continue
    const body = decodeContent(response.content)
    const headers = Object.fromEntries(
      response.headers.map((header) => [header.name, header.value]),
    )
    let output,
      calls = 0
    const start = performance.now()
    runInNewContext(
      script,
      {
        $request: { url: entry.request.url, method: entry.request.method },
        $response: { body, headers, status: response.status },
        $done: (result) => {
          output = result
          calls++
        },
        Uint8Array,
        ArrayBuffer,
      },
      { timeout: 5000 },
    )
    assert(calls === 1, 'script completion count')
    const after = output.body ? Buffer.from(output.body) : body
    const audit = verifyBrowse(body, after)
    const requestText = Buffer.from(entry.request.postData.text, 'base64')
    const library = requestText.includes('FElibrary')
    if (library) assert(body.equals(after), 'library changed')
    results.push({
      entry: index,
      source: 'private HAR',
      library,
      bytesBefore: body.length,
      bytesAfter: after.length,
      ...audit,
      elapsedMs: Math.round((performance.now() - start) * 100) / 100,
    })
  }
  assert(
    results.length === 7 &&
      results.filter((x) => x.removedCards === 1).length === 6 &&
      results.filter((x) => x.library).length === 1,
    'unexpected supplied HAR coverage',
  )
  const matched = ump.filter((entry) =>
    statsCpns.has(new URL(entry.request.url).searchParams.get('cpn')),
  )
  return {
    entries: entries.length,
    statuses,
    browse: results,
    capturedPlayerEndpoints: upstream,
    umpResponses: ump.map(
      (entry) => decodeContent(entry.response.content).length,
    ),
    umpAdSessionMatches: matched.length,
  }
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    assert(process.argv.length === 3, 'provide local HAR path')
    console.log(JSON.stringify(verifyHar(process.argv[2]), null, 2))
  } catch {
    console.error(
      'YouTube HAR 验证失败；请检查本地路径、样本及脚本。为保护隐私，不打印原始异常或正文。',
    )
    process.exitCode = 1
  }
}
