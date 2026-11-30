import { Buffer } from 'node:buffer'
import { expect, test } from 'vitest'
import { verifyBrowse } from '../tools/verify-youtube-har.js'
import {
  browse,
  card,
  field,
  message,
  richItem,
} from './helpers/youtube-fixtures.js'

test('independent oracle verifies whole-card deletion while retaining all other wire fields', () => {
  const keep = message(field(87, 'unknown'), field(88, [255, 255, 1], 0))
  const before = message(browse(), keep)
  const after = message(browse(undefined, [card([richItem(false)])]), keep)
  expect(verifyBrowse(before, after).removedCards).toBe(1)
  expect(() =>
    verifyBrowse(before, Buffer.from(after.subarray(0, -1))),
  ).toThrow()
  expect(() =>
    verifyBrowse(before, browse(undefined, [card([richItem(false)])])),
  ).toThrow('wire preservation comparison failed')
})
