import { existsSync, readFileSync } from 'node:fs'
import { URL } from 'node:url'
import { runInNewContext } from 'node:vm'
import { expect, test } from 'vitest'
import { validateModule } from '../tools/validate-module.js'

const modulePath = new URL(
  '../modules/zhixing-ad-filter.sgmodule',
  import.meta.url,
)
const scriptPath = new URL('../scripts/zhixing/trip-ads.js', import.meta.url)
const module = existsSync(modulePath) ? readFileSync(modulePath, 'utf8') : ''
const script = existsSync(scriptPath) ? readFileSync(scriptPath, 'utf8') : ''
const targetUrl = 'https://m.ctrip.com/restapi/soa2/13916/json/tripAds'

function makeAd(templateType, index = 1) {
  return {
    id: `fixture-ad-${index}`,
    impType: templateType === 'NEWSPLASH_FULL' ? '5' : '1',
    pageIndex: templateType === 'NEWSPLASH_FULL' ? '3' : '1',
    creativeMaterial: {
      creativeid: `fixture-creative-${index}`,
      templateType,
      width: templateType === 'NEWSPLASH_FULL' ? 1080 : 1035,
      height: templateType === 'NEWSPLASH_FULL' ? 2340 : 258,
    },
  }
}

function makeResponse(seats) {
  return {
    ResponseStatus: { Ack: 'Success' },
    id: 'fixture-response-id',
    trackingid: 'fixture-tracking-id',
    seats,
    code: 200,
    message: 'SUCCESS',
  }
}

function execute(body, url = targetUrl, method = 'POST') {
  const calls = []
  runInNewContext(script, {
    $request: Object.freeze({ url, method }),
    $response: Object.freeze({ body }),
    $done: (value) => calls.push(value),
  })
  expect(calls).toHaveLength(1)
  return calls[0]
}

test('服务端原始无广告响应保持不变', () => {
  const response = makeResponse([])
  expect(execute(JSON.stringify(response))).toEqual({})
})

test('NEWSPLASH_FULL 开屏广告从 seats 中清除', () => {
  const response = makeResponse([
    { id: 'fixture-splash-seat', ads: [makeAd('NEWSPLASH_FULL')] },
  ])
  const output = JSON.parse(execute(JSON.stringify(response)).body)
  expect(output.seats).toEqual([])
})

test('含 6 条 IMAGE_COMMON 横幅广告的响应从 seats 中清除', () => {
  const response = makeResponse([
    {
      id: 'fixture-banner-seat',
      ads: Array.from({ length: 6 }, (_, index) =>
        makeAd('IMAGE_COMMON', index + 1),
      ),
    },
  ])
  const output = JSON.parse(execute(JSON.stringify(response)).body)
  expect(output.seats).toEqual([])
})

test('多个广告 seat 一并清除', () => {
  const response = makeResponse([
    { id: 'fixture-seat-one', ads: [makeAd('NEWSPLASH_FULL')] },
    {
      id: 'fixture-seat-two',
      ads: Array.from({ length: 6 }, (_, index) =>
        makeAd('IMAGE_COMMON', index + 1),
      ),
    },
  ])
  const output = JSON.parse(execute(JSON.stringify(response)).body)
  expect(output.seats).toEqual([])
})

test('仅 seats 被修改，其他响应字段全部保留', () => {
  const response = makeResponse([
    { id: 'fixture-seat', ads: [makeAd('NEWSPLASH_FULL')] },
  ])
  const output = JSON.parse(execute(JSON.stringify(response)).body)
  expect(output).toEqual({ ...response, seats: [] })
  expect(output.ResponseStatus).toEqual(response.ResponseStatus)
  expect(output.id).toBe(response.id)
  expect(output.trackingid).toBe(response.trackingid)
  expect(output.code).toBe(response.code)
  expect(output.message).toBe(response.message)
})

test.each([
  ['malformed JSON', '{', targetUrl],
  [
    'missing seats',
    JSON.stringify({ ...makeResponse([]), seats: undefined }),
    targetUrl,
  ],
  [
    'seats has the wrong type',
    JSON.stringify({ ...makeResponse([]), seats: {} }),
    targetUrl,
  ],
  [
    'Ack is not success',
    JSON.stringify({
      ...makeResponse([{ ads: [makeAd('NEWSPLASH_FULL')] }]),
      ResponseStatus: { Ack: 'Failure' },
    }),
    targetUrl,
  ],
  [
    'business code is not successful',
    JSON.stringify({
      ...makeResponse([{ ads: [makeAd('NEWSPLASH_FULL')] }]),
      code: 500,
    }),
    targetUrl,
  ],
  [
    'a different endpoint',
    JSON.stringify(makeResponse([{ ads: [makeAd('NEWSPLASH_FULL')] }])),
    `${targetUrl}/other`,
  ],
  [
    'a different host',
    JSON.stringify(makeResponse([{ ads: [makeAd('NEWSPLASH_FULL')] }])),
    targetUrl.replace('m.ctrip.com', 'other.ctrip.com'),
  ],
])('遇到%s时原样放行', (_name, body, url) => {
  expect(execute(body, url)).toEqual({})
})

test('Module 只对 tripAds 响应绑定脚本，并仅 MITM m.ctrip.com', () => {
  expect(
    validateModule(
      module,
      new URL('../modules/zhixing-ad-filter.sgmodule', import.meta.url)
        .pathname,
    ),
  ).toEqual([])
  expect(module).toContain('hostname = %APPEND% m.ctrip.com')
  expect(module).not.toMatch(/\*\.ctrip\.com|DOMAIN[^\n]*ctrip/i)
  const lines = module.split(/\r?\n/)
  expect(lines.filter((line) => line.startsWith('yangjibao-'))).toHaveLength(0)
  const scriptEntry = lines.find((line) =>
    line.startsWith('zhixing-trip-ads ='),
  )
  expect(scriptEntry).toContain(
    'pattern=^https://m\\.ctrip\\.com/restapi/soa2/13916/json/tripAds(?:\\?|$)',
  )
  expect(scriptEntry).toContain(
    'script-path=https://raw.githubusercontent.com/MaoqingW/shadowrocket-toolkit/refs/heads/main/scripts/zhixing/trip-ads.js',
  )
})
