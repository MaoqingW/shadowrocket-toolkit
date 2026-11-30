import { expect, test } from 'vitest'
import { verifyAdBreak } from '../tools/verify-youtube-ad-break-har.js'
import {
  response,
  expected,
  displaySlot,
} from './helpers/youtube-ad-break-fixtures.js'
import { field, message } from './helpers/youtube-fixtures.js'

test('independent oracle checks full structural edit and rejects status, unknown or session loss', () => {
  const unknown = field(999, 'future-root')
  const original = response({ unknown }),
    output = expected({ unknown })
  expect(verifyAdBreak(original, output)).toMatchObject({
    placementsRemoved: 2,
    slotsRemoved: 1,
    contextPreserved: true,
    statusPreserved: true,
    sessionPreserved: true,
  })
  expect(() => verifyAdBreak(original, expected())).toThrow('wire preservation')
  expect(() =>
    verifyAdBreak(
      original,
      response({ items: [], slot: null, flag: 1, unknown }),
    ),
  ).toThrow('wire preservation')
  expect(() =>
    verifyAdBreak(original, message(output, field(5, [1], 0))),
  ).toThrow('wire preservation')
})

test('display oracle rejects root777 loss even after the ad slot is correctly removed', () => {
  const unknown = field(777, [255, 128, 0])
  const original = response({ placement: null, slot: displaySlot(), unknown })
  const after = response({ placement: null, slot: null, unknown })
  expect(verifyAdBreak(original, after)).toMatchObject({
    placementsRemoved: 0,
    slotsRemoved: 1,
    contextPreserved: true,
    statusPreserved: true,
    sessionPreserved: true,
  })
  expect(() =>
    verifyAdBreak(original, response({ placement: null, slot: null })),
  ).toThrow('wire preservation')
})
