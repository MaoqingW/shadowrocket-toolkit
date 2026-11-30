/**
 * Offline UMP framing only; no protocol payload edits or cryptography.
 * Format reference: LuanRT/googlevideo, commit
 * 5919ac856c999092e45ab500f526c7e0ff15b413, src/core/UmpReader.ts and UmpWriter.ts.
 * Upstream MIT notice: docs/licenses/LuanRT-googlevideo-MIT.txt.
 *
 * parseUmp returns zero-copy views. Do not mutate its input or returned views:
 * reassembleUmp copies frame.raw verbatim, including nonminimal wire headers.
 */

function assertBytes(bytes) {
  if (!(bytes instanceof Uint8Array))
    throw new TypeError('Expected Uint8Array or Buffer')
}

function assertUint32(value) {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
    throw new RangeError('Expected unsigned 32-bit integer')
  }
}

export function encodeUmpInteger(value) {
  assertUint32(value)
  if (value < 128) return Uint8Array.of(value)
  if (value < 16384) return Uint8Array.of((value & 63) | 128, value >>> 6)
  if (value < 2097152)
    return Uint8Array.of((value & 31) | 192, (value >>> 5) & 255, value >>> 13)
  if (value < 268435456) {
    return Uint8Array.of(
      (value & 15) | 224,
      (value >>> 4) & 255,
      (value >>> 12) & 255,
      value >>> 20,
    )
  }
  return Uint8Array.of(
    240,
    value & 255,
    (value >>> 8) & 255,
    (value >>> 16) & 255,
    value >>> 24,
  )
}

export function readUmpInteger(bytes, offset = 0) {
  assertBytes(bytes)
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > bytes.length) {
    throw new RangeError('Invalid UMP integer offset')
  }
  if (offset === bytes.length) throw new RangeError('Truncated UMP integer')
  const first = bytes[offset]
  const length =
    first < 128 ? 1 : first < 192 ? 2 : first < 224 ? 3 : first < 240 ? 4 : 5
  if (length > bytes.length - offset)
    throw new RangeError('Truncated UMP integer')
  let value
  if (length === 5) {
    value = new DataView(
      bytes.buffer,
      bytes.byteOffset + offset + 1,
      4,
    ).getUint32(0, true)
  } else {
    const initialBits = 8 - length
    value = first & ((1 << initialBits) - 1)
    for (let index = 1; index < length; index++) {
      value += bytes[offset + index] * 2 ** (initialBits + 8 * (index - 1))
    }
  }
  return { value, nextOffset: offset + length }
}

export function encodeUmpFrame(type, payload) {
  assertBytes(payload)
  const typeBytes = encodeUmpInteger(type)
  const sizeBytes = encodeUmpInteger(payload.length)
  const result = new Uint8Array(
    typeBytes.length + sizeBytes.length + payload.length,
  )
  result.set(typeBytes)
  result.set(sizeBytes, typeBytes.length)
  result.set(payload, typeBytes.length + sizeBytes.length)
  return result
}

export function parseUmp(bytes, options = {}) {
  assertBytes(bytes)
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('Expected UMP options object')
  }
  const { maxBytes = 64 * 1024 * 1024, maxFrames = 100000 } = options
  for (const [name, value] of Object.entries({ maxBytes, maxFrames })) {
    if (!Number.isSafeInteger(value) || value < 0)
      throw new RangeError(`Invalid ${name}`)
  }
  if (bytes.length > maxBytes) throw new RangeError('UMP exceeds maxBytes')
  const frames = []
  let offset = 0
  while (offset < bytes.length) {
    if (frames.length >= maxFrames)
      throw new RangeError('UMP exceeds maxFrames')
    const type = readUmpInteger(bytes, offset)
    const size = readUmpInteger(bytes, type.nextOffset)
    const payloadOffset = size.nextOffset
    if (size.value > bytes.length - payloadOffset)
      throw new RangeError('UMP payload length exceeds body')
    const end = payloadOffset + size.value
    frames.push({
      type: type.value,
      size: size.value,
      offset,
      payloadOffset,
      end,
      payload: bytes.subarray(payloadOffset, end),
      raw: bytes.subarray(offset, end),
    })
    offset = end
  }
  return frames
}

/** Reassemble unmodified parsed frames; raw bytes are authoritative. */
export function reassembleUmp(frames) {
  if (!Array.isArray(frames)) throw new TypeError('Expected UMP frame array')
  let length = 0
  for (const frame of frames) {
    assertBytes(frame?.raw)
    length += frame.raw.length
    if (!Number.isSafeInteger(length))
      throw new RangeError('UMP output too large')
  }
  const result = new Uint8Array(length)
  let offset = 0
  for (const frame of frames) {
    result.set(frame.raw, offset)
    offset += frame.raw.length
  }
  return result
}
