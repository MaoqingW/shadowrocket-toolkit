/*
 * Ad-only, lossless wire editing. Protocol field mappings informed by
 * Maasea/sgmodule (Apache-2.0), commit 65075cdb388fc5e3094afd7e7314c67b243f3525.
 * Locally verified extensions and provenance: docs/youtube-ad-filter.md.
 */
import { BinaryReader } from '@protobuf-ts/runtime/build/es2015/binary-reader.js'
import { BinaryWriter } from '@protobuf-ts/runtime/build/es2015/binary-writer.js'

const MAX_BYTES = 4194304
const MAX_FIELDS = 50000
// No UTF-8 APIs are needed: only bounded ASCII protocol identifiers are read.
const decoder = {
  decode() {
    throw new Error('unexpected text decoding')
  },
}
const encoder = {
  encode() {
    throw new Error('unexpected text encoding')
  },
}
const adLayouts = {
  'video_display_full_buttoned_layout.eml-fe': [
    454362329, 32, 10, 2, 8, 325347951, 2, 169495254, 3, 1,
  ],
  'full_width_portrait_image_layout.eml-fe': [
    478840678, 27, 5, 3, 325347951, 2, 169495254, 3, 1,
  ],
  'full_width_square_image_layout.eml-fe': [
    461080918, 55, 5, 3, 325347951, 2, 169495254, 3, 1,
  ],
  'video_display_button_group_layout.eml-fe': [
    491441836, 19, 7, 2, 8, 325347951, 2, 169495254, 3, 1,
  ],
  'video_display_carousel_buttoned_layout.eml-fe': [
    486719342, 7, 2, 8, 325347951, 2, 169495254, 3, 1,
  ],
}
const browseTree = {
  9: { 58173949: { 1: { 58174010: { 4: { 49399797: { cards: true } } } } } },
  10: { 49399797: { cards: true, 32: { 1: { 6: { cards: true } } } } },
}

function uint32(reader) {
  const start = reader.pos
  const value = reader.uint32()
  const length = reader.pos - start
  if (
    reader.pos > reader.len ||
    length > 5 ||
    (length === 5 && reader.buf[reader.pos - 1] > 15)
  )
    throw new Error('invalid uint32')
  return value
}

function fields(bytes, budget) {
  const reader = new BinaryReader(bytes, decoder)
  const result = []
  while (reader.pos < reader.len) {
    if (++budget.fields > MAX_FIELDS) throw new Error('field budget')
    const start = reader.pos
    const tag = uint32(reader)
    const no = tag >>> 3,
      wire = tag & 7,
      tagEnd = reader.pos
    // Groups are obsolete and not part of these schemas. Fail open rather than
    // recursively skipping an unbounded, potentially malicious group structure.
    if (!no || ![0, 1, 2, 5].includes(wire)) throw new Error('unsupported tag')
    let data
    if (wire === 2) {
      const length = uint32(reader)
      const end = reader.pos + length
      if (end > reader.len) throw new Error('truncated bytes')
      data = bytes.subarray(reader.pos, end)
      reader.pos = end
    } else {
      const valueStart = reader.pos
      reader.skip(wire)
      if (
        wire === 0 &&
        (reader.pos - valueStart > 10 ||
          (reader.pos - valueStart === 10 && bytes[reader.pos - 1] > 1))
      )
        throw new Error('invalid varint64')
    }
    result.push({ no, wire, start, tagEnd, end: reader.pos, data })
  }
  return result
}

function concat(chunks) {
  const result = new Uint8Array(
    chunks.reduce((size, chunk) => size + chunk.length, 0),
  )
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.length
  }
  return result
}

// undefined = unchanged, null = remove field, bytes = replace payload.
// Keep original tag encoding and all untouched field slices, including unknowns.
function rewrite(bytes, visit, budget) {
  const chunks = []
  let changed = false
  for (const field of fields(bytes, budget)) {
    const replacement = visit(field)
    if (replacement === undefined)
      chunks.push(bytes.subarray(field.start, field.end))
    else {
      changed = true
      if (replacement !== null) {
        chunks.push(
          bytes.subarray(field.start, field.tagEnd),
          new BinaryWriter(encoder).uint32(replacement.length).finish(),
          replacement,
        )
      }
    }
  }
  return changed ? concat(chunks) : undefined
}

function at(bytes, path, budget) {
  if (!path.length) return [bytes]
  const result = []
  for (const field of fields(bytes, budget)) {
    if (field.no === path[0] && field.wire === 2)
      result.push(...at(field.data, path.slice(1), budget))
  }
  return result
}

function ascii(bytes, max) {
  if (bytes.length > max) return ''
  let text = ''
  for (const byte of bytes) {
    if (byte < 32 || byte > 126) return ''
    text += String.fromCharCode(byte)
  }
  return text
}

function isAd(bytes, budget) {
  const rich = fields(bytes, budget)
  if (rich.length !== 1 || rich[0].no !== 153515154 || rich[0].wire !== 2)
    return false
  const videos = fields(rich[0].data, budget).filter(
    (field) => field.no === 172660663,
  )
  if (videos.length !== 1 || videos[0].wire !== 2) return false
  for (const video of [videos[0].data]) {
    for (const layout of at(video, [2, 183314536, 1], budget)) {
      const name = ascii(layout, 256).split('|')[0]
      if (!Object.prototype.hasOwnProperty.call(adLayouts, name)) continue
      const urls = at(video, [1, 168777401, 5, ...adLayouts[name]], budget)
      if (
        urls.some((url) =>
          /^https:\/\/www\.youtube\.com\/pagead\/adview(?:\?|$)/.test(
            ascii(url, 16384),
          ),
        )
      )
        return true
    }
  }
  return false
}

function filterCard(bytes, budget) {
  const renderers = fields(bytes, budget)
  // Ambiguous/unknown alternate renderers are preserved.
  if (
    renderers.length !== 1 ||
    renderers[0].no !== 50195462 ||
    renderers[0].wire !== 2
  )
    return undefined
  let remaining = 0
  const result = rewrite(
    renderers[0].data,
    (field) => {
      if (field.no !== 1 || field.wire !== 2) return undefined
      if (isAd(field.data, budget)) return null
      remaining++
      return undefined
    },
    budget,
  )
  if (result === undefined) return undefined
  if (remaining === 0) return null // remove the whole outer repeated card
  return rewrite(bytes, () => result, budget)
}

function browse(bytes, tree, budget) {
  return rewrite(
    bytes,
    (field) => {
      if (field.wire !== 2) return undefined
      if (tree.cards && field.no === 1) return filterCard(field.data, budget)
      if (Object.prototype.hasOwnProperty.call(tree, field.no))
        return browse(field.data, tree[field.no], budget)
      return undefined
    },
    budget,
  )
}

function player(bytes, budget) {
  return rewrite(
    bytes,
    (field) =>
      field.wire === 2 && (field.no === 7 || field.no === 68)
        ? null
        : undefined,
    budget,
  )
}

function watch(bytes, budget) {
  return rewrite(
    bytes,
    (field) =>
      field.no === 1 && field.wire === 2
        ? rewrite(
            field.data,
            (child) =>
              child.no === 2 && child.wire === 2
                ? player(child.data, budget)
                : undefined,
            budget,
          )
        : undefined,
    budget,
  )
}

// Research-only configuration stripping. This deliberately does NOT synthesize
// an official no-ad status, response context, continuation or session token.
// Stable module does not match this endpoint; the supplement must opt in.
function displayAdBreakExperiment(bytes, slot, budget, diagnostic) {
  const renderers = fields(slot.data, budget).filter(
    (field) => field.no === 424701016,
  )
  if (renderers.length !== 1 || renderers[0].wire !== 2)
    throw new Error('unexpected display slot')
  const panels = at(
    renderers[0].data,
    [2, 1, 357104971, 2, 361256913, 1, 138681066],
    budget,
  )
  if (panels.length !== 1) {
    diagnostic.reason = 'display-slot-not-recognized'
    return undefined
  }
  const panel = panels[0]
  const headerPath = [2, 194605894, 1, 153515154, 172660663]
  const cardPath = [3, 49399797, 1, 50195462, 1, 153515154, 172660663]
  const layoutPath = [2, 183314536, 1]
  const sponsoredPath = [1, 168777401, 5, 403122092, 5, 1, 5, 1]
  const exposurePath = [
    1, 168777401, 5, 1176, 9, 3, 325347951, 2, 169495254, 3, 1,
  ]
  const headerMatched = at(panel, headerPath, budget).some(
    (header) =>
      at(header, layoutPath, budget).some(
        (layout) =>
          ascii(layout, 256).split('|')[0] === 'engagement_header.eml-fe',
      ) &&
      at(header, sponsoredPath, budget).some(
        (label) => ascii(label, 64) === 'Sponsored',
      ),
  )
  const cardMatched = at(panel, cardPath, budget).some(
    (card) =>
      at(card, layoutPath, budget).some(
        (layout) =>
          ascii(layout, 256).split('|')[0] ===
          'panel_image_carousel_card_one_button.eml-fe',
      ) &&
      at(card, exposurePath, budget).some((url) =>
        /^https:\/\/www\.youtube\.com\/pagead\/adview(?:\?|$)/.test(
          ascii(url, 16384),
        ),
      ),
  )
  if (!headerMatched || !cardMatched) {
    diagnostic.reason = 'display-slot-not-recognized'
    return undefined
  }
  const slotOutput = rewrite(
    slot.data,
    (field) => (field.no === 424701016 ? null : undefined),
    budget,
  )
  const output = rewrite(
    bytes,
    (field) =>
      field.no === 10 ? (slotOutput.length ? slotOutput : null) : undefined,
    budget,
  )
  diagnostic.slotsRemoved = 1
  return output
}

function adBreakExperiment(bytes, budget, diagnostic) {
  const root = fields(bytes, budget)
  function single(list, no, wire) {
    const matches = list.filter((field) => field.no === no)
    if (matches.length !== 1 || matches[0].wire !== wire)
      throw new Error('unexpected ad_break shape')
    return matches[0]
  }
  const context = single(root, 1, 2)
  const status = single(root, 5, 0)
  const session = single(root, 8, 2)
  const statusReader = new BinaryReader(
    bytes.subarray(status.tagEnd, status.end),
    decoder,
  )
  if (uint32(statusReader) !== 0) {
    diagnostic.reason = 'status-not-zero'
    return undefined
  }
  // Separate observed display shape: never relax the existing video branch.
  if (
    !root.some((field) => field.no === 2) &&
    root.some((field) => field.no === 10)
  ) {
    const displaySlot = single(root, 10, 2)
    fields(context.data, budget)
    fields(session.data, budget)
    return displayAdBreakExperiment(bytes, displaySlot, budget, diagnostic)
  }
  if (
    !root.some((field) => field.no === 2) ||
    !root.some((field) => field.no === 10)
  ) {
    diagnostic.reason = 'missing-ad-branches'
    return undefined
  }
  const placement = single(root, 2, 2)
  const slot = single(root, 10, 2)
  // Validate only known envelopes, never reinterpret opaque unknown payloads.
  fields(context.data, budget)
  fields(session.data, budget)
  const slotFields = fields(slot.data, budget)
  const renderer = single(slotFields, 424701016, 2)
  const adViewPath = [
    2, 1, 500272857, 2, 500604390, 1, 500272857, 2, 61554017, 4, 1, 1,
  ]
  if (
    !at(renderer.data, adViewPath, budget).some((url) =>
      /^https:\/\/www\.youtube\.com\/pagead\/adview(?:\?|$)/.test(
        ascii(url, 16384),
      ),
    )
  ) {
    diagnostic.reason = 'slot-not-recognized'
    return undefined
  }

  const placementFields = fields(placement.data, budget)
  const placementRenderer = single(placementFields, 84813246, 2)
  const itemFields = fields(placementRenderer.data, budget)
  const removed = []
  for (const item of itemFields) {
    if (item.no !== 2) continue
    if (item.wire !== 2) throw new Error('unexpected placement item')
    const content = fields(item.data, budget)
    if (!content.some((field) => field.no === 61554017)) continue
    if (content.length !== 1) throw new Error('ambiguous ad video renderer')
    const video = single(content, 61554017, 2)
    const videoFields = fields(video.data, budget)
    single(videoFields, 14, 2)
    const endpoints = at(video.data, [13, 106875026], budget)
    if (endpoints.length !== 1) throw new Error('unexpected ad video endpoint')
    fields(endpoints[0], budget)
    removed.push(item.start)
  }
  if (!removed.length) {
    diagnostic.reason = 'placement-not-recognized'
    return undefined
  }

  const itemsOutput = rewrite(
    placementRenderer.data,
    (field) => (removed.includes(field.start) ? null : undefined),
    budget,
  )
  const placementOutput = rewrite(
    placement.data,
    (field) => (field.no === 84813246 ? itemsOutput : undefined),
    budget,
  )
  const slotOutput = rewrite(
    slot.data,
    (field) => (field.no === 424701016 ? null : undefined),
    budget,
  )
  const output = rewrite(
    bytes,
    (field) => {
      if (field.no === 2) return placementOutput
      if (field.no === 10) return slotOutput.length ? slotOutput : null
      return undefined
    },
    budget,
  )
  diagnostic.placementsRemoved = removed.length
  diagnostic.slotsRemoved = 1
  return output
}

function binary(body) {
  if (body instanceof Uint8Array) return body
  if (body instanceof ArrayBuffer) return new Uint8Array(body)
  if (
    Array.isArray(body) &&
    body.length <= MAX_BYTES &&
    body.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)
  )
    return new Uint8Array(body)
  return undefined
}

function logAdBreakDiagnostic(diagnostic) {
  // Only fixed reasons, booleans and counts. Never URLs, arguments, headers,
  // protobuf values, identifiers, exception text or captured response bytes.
  try {
    if (typeof console !== 'undefined' && typeof console.log === 'function')
      console.log('[YTAdBreak] ' + JSON.stringify(diagnostic))
  } catch {
    // Diagnostic failures must never change a filtering/pass-through result.
  }
}

function filterResponse() {
  let diagnostic
  try {
    const match =
      /^https:\/\/youtubei\.googleapis\.com\/youtubei\/v1\/(browse|player|get_watch|player\/ad_break)(?:\?[^#]*)?$/.exec(
        $request.url,
      )
    if (!match) return {}
    if (match[1] === 'player/ad_break') {
      diagnostic = {
        hit: true,
        parameterValid:
          typeof $argument === 'string' &&
          $argument === 'adBreakExperiment=strip-config',
        beforeBytes: null,
        afterBytes: null,
        placementsRemoved: 0,
        slotsRemoved: 0,
        reason: 'unchanged',
      }
    }
    if ($request.method !== 'POST') {
      if (diagnostic) diagnostic.reason = 'method'
      return {}
    }
    if (diagnostic && !diagnostic.parameterValid) {
      diagnostic.reason = 'argument-mismatch'
      return {}
    }
    const response = $response
    if (response.status !== undefined && Number(response.status) !== 200) {
      if (diagnostic) diagnostic.reason = 'http-status'
      return {}
    }
    const headers = response.headers || {}
    const typeKey = Object.keys(headers).find(
      (key) => key.toLowerCase() === 'content-type',
    )
    if (
      typeKey &&
      !/^application\/(?:x-protobuf|protobuf)(?:\s*;|$)/i.test(headers[typeKey])
    ) {
      if (diagnostic) diagnostic.reason = 'content-type'
      return {}
    }
    const bytes = binary(response.body)
    if (diagnostic && bytes) {
      diagnostic.beforeBytes = bytes.length
      diagnostic.afterBytes = bytes.length
    }
    if (!bytes || !bytes.length || bytes.length > MAX_BYTES) {
      if (diagnostic)
        diagnostic.reason = !bytes
          ? 'body-unavailable'
          : !bytes.length
            ? 'body-empty'
            : 'body-too-large'
      return {}
    }
    const budget = { fields: 0 }
    const output =
      match[1] === 'browse'
        ? browse(bytes, browseTree, budget)
        : match[1] === 'player'
          ? player(bytes, budget)
          : match[1] === 'get_watch'
            ? watch(bytes, budget)
            : adBreakExperiment(bytes, budget, diagnostic)
    if (output === undefined) return {}
    const cleanHeaders = {}
    for (const key of Object.keys(headers)) {
      if (
        !/^(content-length|content-encoding|etag|content-md5|digest)$/i.test(
          key,
        )
      )
        cleanHeaders[key] = headers[key]
    }
    if (diagnostic) {
      diagnostic.afterBytes = output.length
      diagnostic.reason = 'filtered'
    }
    // Shadowrocket binary-body-mode uses body, unlike Quantumult X bodyBytes.
    return { body: output, headers: cleanHeaders }
  } catch {
    if (diagnostic) {
      diagnostic.reason = 'parse-or-script-error'
      diagnostic.afterBytes = diagnostic.beforeBytes
      diagnostic.placementsRemoved = 0
      diagnostic.slotsRemoved = 0
    }
    return {}
  } finally {
    if (diagnostic) logAdBreakDiagnostic(diagnostic)
  }
}

$done(filterResponse())
