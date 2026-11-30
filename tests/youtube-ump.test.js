import { Buffer } from 'node:buffer'
import { describe, expect, it } from 'vitest'
import {
  encodeUmpInteger,
  readUmpInteger,
  encodeUmpFrame,
  parseUmp,
  reassembleUmp,
} from '../tools/lib/youtube-ump.js'

describe('UMP framing', () => {
  // These wire fixtures distinguish UMP from protobuf LEB128 and catch threshold errors.
  it.each([
    [0, [0]],
    [127, [127]],
    [128, [128, 2]],
    [16383, [191, 255]],
    [16384, [192, 0, 2]],
    [2097151, [223, 255, 255]],
    [2097152, [224, 0, 0, 2]],
    [268435455, [239, 255, 255, 255]],
    [268435456, [240, 0, 0, 0, 16]],
    [4294967295, [240, 255, 255, 255, 255]],
  ])('encodes and reads uint32 %s', (value, wire) => {
    expect([...encodeUmpInteger(value)]).toEqual(wire)
    expect(readUmpInteger(Uint8Array.from(wire))).toEqual({
      value,
      nextOffset: wire.length,
    })
  })

  it('keeps unknown frames and nonminimal integer encodings byte for byte', () => {
    const bytes = Uint8Array.from([
      0x80, 0, 0x80, 0, 0xff, 42, 0, 0, 0, 0xf0, 0, 0, 0, 0,
    ])
    const frames = parseUmp(bytes)
    expect(frames.map(({ type, size }) => [type, size])).toEqual([
      [0, 0],
      [42, 0],
    ])
    expect(reassembleUmp(frames)).toEqual(bytes)
  })

  it('returns zero copy payload/raw views relative to a Buffer slice', () => {
    const backing = Buffer.from([99, 10, 2, 7, 8, 11, 0, 99])
    const bytes = backing.subarray(1, 7)
    const frames = parseUmp(bytes)
    expect(
      frames.map(({ offset, payloadOffset, end }) => [
        offset,
        payloadOffset,
        end,
      ]),
    ).toEqual([
      [0, 2, 4],
      [4, 6, 6],
    ])
    expect(frames[0].payload.buffer).toBe(bytes.buffer)
    expect(frames[0].payload.byteOffset).toBe(bytes.byteOffset + 2)
    expect(frames[0].raw.byteOffset).toBe(bytes.byteOffset)
    expect([...reassembleUmp(frames)]).toEqual([...bytes])
    expect(readUmpInteger(bytes, 4)).toEqual({ value: 11, nextOffset: 5 })
  })

  it('writes frames and handles empty input and zero payload', () => {
    expect([...encodeUmpFrame(123456, Uint8Array.of(1, 2))]).toEqual([
      192, 18, 15, 2, 1, 2,
    ])
    expect(parseUmp(new Uint8Array())).toEqual([])
    expect(reassembleUmp([])).toEqual(new Uint8Array())
    expect(parseUmp(encodeUmpFrame(4294967295, new Uint8Array()))[0].size).toBe(
      0,
    )
  })

  it.each([-1, 4294967296, 1.5, NaN, Infinity, '1', null])(
    'rejects invalid uint32 %s',
    (value) => {
      expect(() => encodeUmpInteger(value)).toThrow()
      expect(() => encodeUmpFrame(value, new Uint8Array())).toThrow()
    },
  )

  it('rejects non-byte inputs, invalid offsets and truncated integers', () => {
    for (const value of [
      [],
      new ArrayBuffer(1),
      new Uint16Array(1),
      'abc',
      null,
    ]) {
      expect(() => readUmpInteger(value)).toThrow()
      expect(() => parseUmp(value)).toThrow()
      expect(() => encodeUmpFrame(1, value)).toThrow()
    }
    for (const offset of [-1, 0.5, 2, NaN, '0'])
      expect(() => readUmpInteger(Uint8Array.of(0), offset)).toThrow()
    for (const bytes of [[], [128], [192, 0], [224, 0, 0], [240, 0, 0, 0]]) {
      expect(() => readUmpInteger(Uint8Array.from(bytes))).toThrow(/truncated/i)
    }
  })

  it('rejects incomplete framing and declared lengths beyond the body', () => {
    for (const wire of [
      [1],
      [1, 128],
      [1, 3, 0],
      [1, 240, 255, 255, 255, 255],
    ]) {
      expect(() => parseUmp(Uint8Array.from(wire))).toThrow()
    }
  })

  it('enforces byte/frame budgets and validates options', () => {
    const bytes = Uint8Array.of(1, 0, 2, 0)
    expect(() => parseUmp(bytes, { maxBytes: 3 })).toThrow(/maxBytes/)
    expect(() => parseUmp(bytes, { maxFrames: 1 })).toThrow(/maxFrames/)
    expect(parseUmp(bytes, { maxBytes: 4, maxFrames: 2 })).toHaveLength(2)
    expect(parseUmp(new Uint8Array(), { maxBytes: 0, maxFrames: 0 })).toEqual(
      [],
    )
    expect(() => parseUmp(new Uint8Array(64 * 1024 * 1024 + 1))).toThrow(
      /maxBytes/,
    )
    expect(() => parseUmp(new Uint8Array(200002))).toThrow(/maxFrames/)
    for (const options of [
      null,
      [],
      { maxBytes: -1 },
      { maxFrames: 1.5 },
      { maxBytes: Infinity },
    ]) {
      expect(() => parseUmp(bytes, options)).toThrow()
    }
    expect(() => reassembleUmp(null)).toThrow()
    expect(() => reassembleUmp([{}])).toThrow()
  })
})
