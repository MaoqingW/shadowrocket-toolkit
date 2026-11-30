import { existsSync } from 'node:fs'
import { Buffer } from 'node:buffer'
import { URL } from 'node:url'
import { expect, test } from 'vitest'
import { encodeUmpFrame } from '../tools/lib/youtube-ump.js'
import { field, message, uint } from './helpers/youtube-fixtures.js'
const toolUrl = new URL(
  '../tools/analyze-youtube-onesie-har.js',
  import.meta.url,
)
const tool = existsSync(toolUrl)
  ? await import(toolUrl.href)
  : { analyzeUmp: () => ({}), analyzeHarData: () => ({}) }
const frame = (type, payload) =>
  Buffer.from(encodeUmpFrame(type, Buffer.from(payload)))
const envelope = message(
  field(1, new Uint8Array(40).fill(17)),
  field(2, new Uint8Array(32).fill(18)),
  field(3, new Uint8Array(16).fill(19)),
  field(4, uint(1), 0),
)

test('type25 metadata is parsed as a protected envelope and remains undecrypted', () => {
  const input = message(
    frame(10, message(field(1, uint(25), 0), field(2, 'private-video-canary'))),
    frame(11, envelope),
    frame(987654, [255, 0]),
  )
  const report = tool.analyzeUmp(input)
  expect(report.frameCount).toBe(3)
  expect(report.roundTripUnchanged).toBe(true)
  expect(report.onesiePairs).toEqual([
    {
      headerFrame: 0,
      dataFrame: 1,
      onesieType: 25,
      dataBytes: envelope.length,
      cryptoEnvelope: {
        valid: true,
        ciphertextBytes: 40,
        hmacBytes: 32,
        ivBytes: 16,
        compressionAlgorithm: 1,
        integrityVerified: false,
        decrypted: false,
      },
    },
  ])
  expect(report.typeCounts['987654']).toBe(1)
  expect(JSON.stringify(report)).not.toContain('private-video-canary')
})
test('unpaired data and malformed control payloads are reported without changing their raw frames', () => {
  const report = tool.analyzeUmp(
    message(
      frame(11, [255]),
      frame(10, field(1, uint(25), 0)),
      frame(10, field(1, uint(0), 0)),
      frame(11, []),
      frame(35, [255]),
    ),
  )
  expect(report.unpairedDataFrames).toBe(1)
  expect(report.headersWithoutData).toBe(1)
  expect(report.controls).toContainEqual({ frame: 4, type: 35, decoded: false })
  expect(report.roundTripUnchanged).toBe(true)
})
test('control inspection omits playback cookies and video identities', () => {
  const report = tool.analyzeUmp(
    frame(
      35,
      message(
        field(1, uint(5000), 0),
        field(7, 'private-cookie-canary'),
        field(8, 'private-id-canary'),
      ),
    ),
  )
  expect(report.controls[0]).toMatchObject({
    type: 35,
    decoded: true,
    hasPlaybackCookie: true,
    targetAudioReadaheadMs: 5000,
  })
  expect(JSON.stringify(report)).not.toMatch(
    /private-cookie-canary|private-id-canary/,
  )
})
test('HAR inspection only emits counts, protocol sizes and booleans, never request secrets', () => {
  const body = frame(10, field(1, uint(25), 0))
  const request = field(
    3,
    message(
      field(2, 'encrypted-canary'),
      field(5, 'private-key-canary'),
      field(6, new Uint8Array(16)),
      field(7, new Uint8Array(32)),
    ),
  )
  const report = tool.analyzeHarData({
    log: {
      entries: [
        {
          startedDateTime: '2026-11-30T09:56:00Z',
          request: {
            method: 'POST',
            url: 'https://rr1.googlevideo.com/initplayback?cpn=private-session-canary',
            headers: [
              { name: 'Authorization', value: 'Bearer private-auth-canary' },
            ],
            postData: { text: request.toString('base64') },
          },
          response: {
            status: 200,
            content: {
              mimeType: 'application/vnd.yt-ump',
              encoding: 'base64',
              text: body.toString('base64'),
            },
          },
        },
      ],
    },
  })
  expect(report.umpResponses).toHaveLength(1)
  expect(report.umpResponses[0]).toMatchObject({
    entry: 0,
    path: '/initplayback',
    request: {
      encryptedClientKeyBytes: 18,
      ivBytes: 16,
      hmacBytes: 32,
      prerollFlagPresent: false,
    },
  })
  expect(report.keyAvailability.plaintext32ByteKeys).toBe(0)
  expect(JSON.stringify(report)).not.toMatch(/private-|Bearer|https:\/\/rr1/)
})

test('next root6 is percent-decoded before base64url and ad-group evidence comes from ads stats', () => {
  const id = 'ad-id-fixture'
  const params = encodeURIComponent(field(43, id).toString('base64'))
  const request = message(field(2, id), field(6, params))
  const empty = {
    status: 200,
    content: {
      mimeType: 'application/x-protobuf',
      encoding: 'base64',
      text: '',
    },
  }
  const report = tool.analyzeHarData({
    log: {
      entries: [
        {
          request: {
            method: 'POST',
            url: 'https://youtubei.googleapis.com/youtubei/v1/next',
            postData: { text: request.toString('base64') },
          },
          response: empty,
        },
        {
          request: {
            url:
              'https://www.youtube.com/api/stats/ads?docid=' +
              id +
              '&m_pos=0&slot_len=2&slot_pos=1',
          },
          response: empty,
        },
      ],
    },
  })
  expect(report.nextRequests[0]).toMatchObject({
    root6Base64UrlDecoded: true,
    requestedIdPresentInParams: true,
    preRollGroupEvidence: true,
    slotPosition: 1,
  })
  expect(JSON.stringify(report)).not.toContain(id)
})

test('unknown UMP URL paths are reduced to a fixed label instead of exposing identities', () => {
  const report = tool.analyzeHarData({
    log: {
      entries: [
        {
          request: {
            url: 'https://cdn.invalid/private-session-path-canary/ump',
          },
          response: {
            status: 200,
            content: {
              mimeType: 'application/vnd.yt-ump',
              encoding: 'base64',
              text: frame(999, []).toString('base64'),
            },
          },
        },
      ],
    },
  })
  expect(report.umpResponses[0].path).toBe('other')
  expect(JSON.stringify(report)).not.toContain('private-session-path-canary')
})
