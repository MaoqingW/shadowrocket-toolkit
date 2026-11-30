// Read-only local research. No payloads, identities, keys, cookies or URLs leave
// this process; CLI serializes only the whitelisted summary objects below.
// Protocol references and evidence limits: docs/youtube-onesie-research.md.
import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { pathToFileURL, URL } from 'node:url'
import { parseUmp, reassembleUmp } from './lib/youtube-ump.js'
import { splitWire } from './verify-youtube-har.js'

function get(bytes, path) {
  if (!path.length) return [bytes]
  return splitWire(bytes)
    .filter((f) => f.no === path[0] && f.wire === 2)
    .flatMap((f) => get(f.data, path.slice(1)))
}
function scalar(fields, no, fallback) {
  const found = fields.filter((f) => f.no === no)
  if (!found.length) return fallback
  if (found.length !== 1 || found[0].wire !== 0)
    throw new Error('unexpected scalar')
  let value = 0n,
    shift = 0n
  for (const byte of found[0].raw.subarray(found[0].key.length)) {
    value |= BigInt(byte & 127) << shift
    shift += 7n
  }
  if (value > BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error('unsafe numeric metadata')
  return Number(value)
}
function data(fields, no) {
  const found = fields.filter((f) => f.no === no)
  if (found.length > 1 || found.some((f) => f.wire !== 2))
    throw new Error('unexpected bytes')
  return found[0]?.data
}
function cryptoEnvelope(payload) {
  try {
    const fields = splitWire(payload),
      cipher = data(fields, 1),
      hmac = data(fields, 2),
      iv = data(fields, 3)
    const compression = scalar(fields, 4, 0)
    return {
      valid: Boolean(
        cipher?.length && hmac?.length === 32 && iv?.length === 16,
      ),
      ciphertextBytes: cipher?.length ?? 0,
      hmacBytes: hmac?.length ?? 0,
      ivBytes: iv?.length ?? 0,
      compressionAlgorithm: compression,
      integrityVerified: false,
      decrypted: false,
    }
  } catch {
    return { valid: false, integrityVerified: false, decrypted: false }
  }
}
function control(frame, index) {
  const result = { frame: index, type: frame.type, decoded: false }
  try {
    const fields = splitWire(frame.payload)
    if (frame.type === 35) {
      const names = {
        1: 'targetAudioReadaheadMs',
        2: 'targetVideoReadaheadMs',
        3: 'maxTimeSinceLastRequestMs',
        4: 'backoffTimeMs',
        5: 'minAudioReadaheadMs',
        6: 'minVideoReadaheadMs',
      }
      const values = {}
      for (const [no, name] of Object.entries(names)) {
        const value = scalar(fields, Number(no))
        if (value !== undefined) values[name] = value
      }
      return {
        ...result,
        decoded: true,
        ...values,
        hasPlaybackCookie: Boolean(data(fields, 7)),
        hasVideoIdentity: Boolean(data(fields, 8)),
      }
    }
    const values = {}
    for (const [no, name] of [
      [4, 'startTimeoutMs'],
      [5, 'resumeTimeoutMs'],
    ]) {
      const value = scalar(fields, no)
      if (value !== undefined) values[name] = value
    }
    for (const [no, name] of [
      [1, 'startPolicy'],
      [2, 'resumePolicy'],
    ]) {
      const nested = data(fields, no)
      if (nested) {
        const parsed = splitWire(nested)
        values[name] = {
          minBandwidthBytesPerSec: scalar(parsed, 1),
          minReadaheadMs: scalar(parsed, 2),
        }
      }
    }
    return {
      ...result,
      decoded: true,
      ...values,
      hasVideoIdentity: Boolean(data(fields, 3)),
    }
  } catch {
    return result
  }
}
export function analyzeUmp(bytes) {
  const frames = parseUmp(bytes),
    typeCounts = {},
    typePayloadBytes = {},
    onesiePairs = [],
    controls = []
  let pending,
    headersWithoutData = 0,
    unpairedDataFrames = 0,
    malformedHeaders = 0
  const mediaVideoIds = new Set()
  for (const [index, frame] of frames.entries()) {
    typeCounts[frame.type] = (typeCounts[frame.type] || 0) + 1
    typePayloadBytes[frame.type] =
      (typePayloadBytes[frame.type] || 0) + frame.size
    if (frame.type === 10) {
      if (pending) headersWithoutData++
      try {
        const fields = splitWire(frame.payload)
        pending = { index, type: scalar(fields, 1, 0) }
      } catch {
        pending = { index, type: null }
        malformedHeaders++
      }
    } else if (frame.type === 11) {
      if (!pending) unpairedDataFrames++
      else {
        onesiePairs.push({
          headerFrame: pending.index,
          dataFrame: index,
          onesieType: pending.type,
          dataBytes: frame.size,
          ...(pending.type === 25
            ? { cryptoEnvelope: cryptoEnvelope(frame.payload) }
            : {}),
        })
        pending = undefined
      }
    }
    if (frame.type === 20) {
      try {
        const id = data(splitWire(frame.payload), 2)
        if (id) mediaVideoIds.add(Buffer.from(id).toString('base64'))
      } catch {
        /* opaque malformed payload is preserved */
      }
    }
    if (frame.type === 35 || frame.type === 47)
      controls.push(control(frame, index))
  }
  if (pending) headersWithoutData++
  return {
    bytes: bytes.length,
    frameCount: frames.length,
    typeCounts,
    typePayloadBytes,
    roundTripUnchanged: Buffer.from(reassembleUmp(frames)).equals(
      Buffer.from(bytes),
    ),
    onesiePairs,
    headersWithoutData,
    unpairedDataFrames,
    malformedHeaders,
    mediaVideoIdentityCount: mediaVideoIds.size,
    controls,
  }
}
function decode(content) {
  if (content?.encoding !== 'base64' || typeof content.text !== 'string')
    throw new Error('expected base64 body')
  return Buffer.from(content.text, 'base64')
}
function requestBytes(entry) {
  const text = entry.request.postData?.text
  if (
    typeof text !== 'string' ||
    !text.length ||
    !/^[A-Za-z0-9+/=\s]+$/.test(text)
  )
    throw new Error('expected base64 request')
  return Buffer.from(text, 'base64')
}
function requestInfo(entry) {
  try {
    const bytes = requestBytes(entry),
      inner = get(bytes, [3])
    if (inner.length !== 1) return { summary: { decoded: false } }
    const fields = splitWire(inner[0]),
      key = data(fields, 5),
      flag = scalar(fields, 13)
    return {
      summary: {
        decoded: true,
        bytes: bytes.length,
        hasEncryptedRequest: Boolean(data(fields, 2)),
        encryptedClientKeyBytes: key?.length ?? 0,
        ivBytes: data(fields, 6)?.length ?? 0,
        hmacBytes: data(fields, 7)?.length ?? 0,
        prerollFlagPresent: flag !== undefined,
        ...(flag !== undefined ? { prerollFlag: Boolean(flag) } : {}),
        unencryptedRequestPresent: Boolean(data(fields, 16)),
      },
      key,
    }
  } catch {
    return { summary: { decoded: false } }
  }
}
export function analyzeHarData(har) {
  const entries = har?.log?.entries
  if (!Array.isArray(entries)) throw new Error('invalid HAR')
  const umpResponses = [],
    keyPairs = [],
    initRecords = [],
    mediaIds = [],
    nextRecords = [],
    statuses = {}
  let checked = 0
  for (const [index, entry] of entries.entries()) {
    const url = new URL(entry.request.url),
      response = entry.response
    statuses[response.status] = (statuses[response.status] || 0) + 1
    if (
      url.hostname === 'youtubei.googleapis.com' &&
      response.content.mimeType === 'application/x-protobuf' &&
      response.status === 200
    ) {
      checked++
      try {
        for (const config of get(
          decode(response.content),
          [1, 16, 7, 138536474, 146311580],
        )) {
          const fields = splitWire(config),
            plain = data(fields, 1),
            encrypted = data(fields, 2)
          if (plain?.length === 32) keyPairs.push({ plain, encrypted })
        }
      } catch {
        /* not every response uses the same root */
      }
    }
    if (
      response.status === 200 &&
      response.content.mimeType === 'application/vnd.yt-ump'
    ) {
      const body = decode(response.content),
        path = ['/initplayback', '/videoplayback'].includes(url.pathname)
          ? url.pathname
          : 'other'
      const request = path === '/initplayback' ? requestInfo(entry) : undefined
      const report = {
        entry: index,
        path,
        ...(request ? { request: request.summary } : {}),
      }
      try {
        const analysis = analyzeUmp(body)
        Object.assign(report, { framingValid: true, ...analysis })
        for (const frame of parseUmp(body))
          if (frame.type === 20 || frame.type === 10) {
            try {
              const id = data(splitWire(frame.payload), 2)
              if (id?.length === 11) mediaIds.push(Buffer.from(id))
            } catch {
              /* opaque */
            }
          }
      } catch {
        Object.assign(report, {
          framingValid: false,
          bytes: body.length,
          reason: 'malformed-or-truncated',
        })
      }
      umpResponses.push(report)
      if (request)
        initRecords.push({
          entry: index,
          key: request.key,
          body,
          cpn: url.searchParams.get('cpn'),
          start: Date.parse(entry.startedDateTime),
        })
    }
    if (
      url.hostname === 'youtubei.googleapis.com' &&
      url.pathname === '/youtubei/v1/next'
    ) {
      try {
        const bytes = requestBytes(entry),
          id = get(bytes, [2])[0],
          parameter = get(bytes, [6])[0]
        const encoded = parameter
            ? decodeURIComponent(parameter.toString('ascii'))
            : undefined,
          decoded =
            encoded && /^[A-Za-z0-9+/=_-]+$/.test(encoded)
              ? Buffer.from(encoded, 'base64url')
              : undefined
        if (decoded) splitWire(decoded)
        nextRecords.push({
          entry: index,
          id,
          decoded,
          start: Date.parse(entry.startedDateTime),
        })
      } catch {
        nextRecords.push({ entry: index })
      }
    }
  }
  const normalMediaIds = mediaIds.filter((id) =>
    entries.some((entry) => {
      const u = new URL(entry.request.url)
      return (
        u.pathname === '/api/stats/playback' &&
        !u.searchParams.has('adformat') &&
        initRecords.some(
          (init) => init.cpn && init.cpn === u.searchParams.get('cpn'),
        ) &&
        [...u.searchParams.values()].some((value) =>
          id.equals(Buffer.from(value)),
        )
      )
    }),
  )
  const next = nextRecords.map((record) => {
    const related = record.id
      ? entries.filter((e) => {
          const u = new URL(e.request.url)
          return (
            u.pathname.startsWith('/api/stats/') &&
            [...u.searchParams.values()].some((value) =>
              record.id.equals(Buffer.from(value)),
            )
          )
        })
      : []
    const playback = related.filter(
      (e) => new URL(e.request.url).pathname === '/api/stats/playback',
    )
    const adGroup = related.find((e) => {
      const u = new URL(e.request.url)
      return (
        u.pathname === '/api/stats/ads' &&
        u.searchParams.get('m_pos') === '0' &&
        u.searchParams.get('slot_len') === '2'
      )
    })
    const init = initRecords[0]
    return {
      entry: record.entry,
      root6Base64UrlDecoded: Boolean(record.decoded),
      root6DecodedBytes: record.decoded?.length ?? 0,
      requestedIdPresentInParams: Boolean(
        record.id && record.decoded?.includes(record.id),
      ),
      mediaIdentityPresentInParams: Boolean(
        record.decoded && mediaIds.some((id) => record.decoded.includes(id)),
      ),
      normalPlaybackIdentityPresentInParams: Boolean(
        record.decoded &&
        normalMediaIds.some((id) => record.decoded.includes(id)),
      ),
      initResponseContainsRequestedId: Boolean(
        record.id && init?.body.includes(record.id),
      ),
      issuedAfterInitStart: Boolean(init && record.start > init.start),
      playbackCorrelated: playback.length > 0,
      preRollGroupEvidence: Boolean(adGroup),
      ...(adGroup &&
      ['0', '1'].includes(
        new URL(adGroup.request.url).searchParams.get('slot_pos'),
      )
        ? {
            slotPosition: Number(
              new URL(adGroup.request.url).searchParams.get('slot_pos'),
            ),
          }
        : {}),
    }
  })
  return {
    entries: entries.length,
    statuses,
    umpResponses,
    nextRequests: next,
    keyAvailability: {
      protobufResponsesChecked: checked,
      plaintext32ByteKeys: keyPairs.length,
      initRequestsWithMatchingConfigKey: initRecords.filter(
        (init) =>
          init.key &&
          keyPairs.some(
            (pair) =>
              pair.encrypted && Buffer.from(pair.encrypted).equals(init.key),
          ),
      ).length,
      integrityVerificationPerformed: false,
      decryptionPerformed: false,
    },
  }
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    if (process.argv.length < 3) throw new Error('provide local HAR paths')
    const reports = process.argv.slice(2).map((file, index) => ({
      capture: index,
      ...analyzeHarData(JSON.parse(readFileSync(file, 'utf8'))),
    }))
    console.log(JSON.stringify(reports, null, 2))
  } catch {
    console.error('Onesie 本地分析失败；不打印原始异常、URL或响应正文。')
    process.exitCode = 1
  }
}
