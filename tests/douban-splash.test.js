import { readFileSync } from 'node:fs'
import { URL } from 'node:url'
import { runInNewContext } from 'node:vm'
import { expect, test } from 'vitest'
import { validateModule } from '../tools/validate-module.js'

const script = readFileSync(
  new URL('../scripts/douban/splash.js', import.meta.url),
  'utf8',
)
const module = readFileSync(
  new URL('../modules/douban-ad-filter.sgmodule', import.meta.url),
  'utf8',
)

function execute(body, url = 'https://api.douban.com/v2/app_ads/splash_show') {
  const calls = []
  const context = {
    $request: Object.freeze({ url }),
    $response: Object.freeze({ body }),
    $done: (value) => calls.push(value),
  }
  runInNewContext(script, context)
  expect(calls).toHaveLength(1)
  return calls[0]
}

const splashShow = {
  ad_info: { ad_id: 'sample-ad' },
  sdk_info: '[{"sdk":"sample"}]',
  ad_bid_info: '{"bid":"sample"}',
  preload_ad_id: 'preload-id',
  preload_ad_info: { ad_id: 'preload-ad' },
  backup_ad_id: 'backup-id',
  backup_ad_info: { ad_id: 'backup-ad' },
  interval: 60,
}

test('开屏 show 清除广告字段并保留序列化 JSON 字符串类型及其他字段', () => {
  const result = execute(JSON.stringify(splashShow))
  const output = JSON.parse(result.body)
  expect(output).toEqual({
    ...splashShow,
    ad_info: null,
    sdk_info: '[]',
    ad_bid_info: '{}',
    preload_ad_id: null,
    preload_ad_info: null,
    backup_ad_id: null,
    backup_ad_info: null,
  })
  expect(typeof output.sdk_info).toBe('string')
  expect(typeof output.ad_bid_info).toBe('string')
})

test('开屏 preload 仅清空已识别的广告数组并保留其余响应字段', () => {
  const input = {
    ads: [{ ad_id: 'one' }, { ad_id: 'two' }],
    paging: { next: 2 },
  }
  const result = execute(
    JSON.stringify(input),
    'https://api.douban.com/v2/app_ads/splash_preload?device=sample',
  )
  expect(JSON.parse(result.body)).toEqual({ ...input, ads: [] })
})

test.each([
  ['', 'https://api.douban.com/v2/app_ads/splash_show'],
  ['{', 'https://api.douban.com/v2/app_ads/splash_show'],
  ['null', 'https://api.douban.com/v2/app_ads/splash_show'],
  ['[]', 'https://api.douban.com/v2/app_ads/splash_show'],
  [
    JSON.stringify({ ...splashShow, sdk_info: [] }),
    'https://api.douban.com/v2/app_ads/splash_show',
  ],
  [
    JSON.stringify({ ads: 'unexpected' }),
    'https://api.douban.com/v2/app_ads/splash_preload',
  ],
  [JSON.stringify(splashShow), 'https://api.douban.com/v2/app_ads/splash_bid'],
])('异常、未知结构或其他接口原样放行', (body, url) => {
  expect(execute(body, url)).toEqual({})
})

test('模块启用指定第三方域名与精准图片路径规则，不扩大到共享域名', () => {
  expect(validateModule(module)).toEqual([])
  expect(module).toContain(
    'hostname = %APPEND% api.douban.com, img2.doubanio.com, img3.doubanio.com',
  )
  expect(module).not.toMatch(/frodo\.douban\.com/i)
  const domainRules = [
    'DOMAIN,api-access.pangolin-sdk-toutiao.com,REJECT',
    'DOMAIN,api-access.pangolin-sdk-toutiao1.com,REJECT',
    'DOMAIN,api-access.pangolin-sdk-toutiao-b.com,REJECT',
    'DOMAIN,dsp-x.jd.com,REJECT',
    'DOMAIN,mi.gdt.qq.com,REJECT',
    'DOMAIN,sdk.e.qq.com,REJECT',
    'DOMAIN,im-x.jd.com,REJECT',
    'DOMAIN,adsmind.ugdtimg.com,REJECT',
    'DOMAIN,p66-ad.adkwai.com,REJECT',
  ]
  for (const rule of domainRules) expect(module).toContain(rule)
  expect(module).not.toContain('open.e.kuaishou.com')
  expect(module).not.toContain('erebor.douban.com')

  const imagePattern = new RegExp(
    module.match(/^(\^https:\/\/img\[23\].+?) - reject$/m)[1],
  )
  for (const host of ['img2.doubanio.com', 'img3.doubanio.com'])
    expect(
      imagePattern.test(
        `https://${host}/view/dale-online/dale_ad/public/sample.jpg`,
      ),
    ).toBe(true)
  for (const url of [
    'https://img4.doubanio.com/view/dale-online/dale_ad/public/sample.jpg',
    'https://img2.doubanio.com/view/group_topic/l/public/sample.jpg',
    'https://img2.doubanio.com.evil/view/dale-online/dale_ad/public/sample.jpg',
  ])
    expect(imagePattern.test(url)).toBe(false)

  expect(module.match(/script-path=https:\/\/[^\s]+/g)).toEqual([
    'script-path=https://raw.githubusercontent.com/MaoqingW/shadowrocket-toolkit/refs/heads/main/scripts/douban/splash.js',
    'script-path=https://raw.githubusercontent.com/MaoqingW/shadowrocket-toolkit/refs/heads/main/scripts/douban/splash.js',
  ])
  const patterns = module
    .split(/\r?\n/)
    .filter((line) => line.startsWith('douban-splash-'))
    .map((line) => new RegExp(line.match(/pattern=([^,]+),requires-body=/)[1]))
  expect(patterns).toHaveLength(2)
  expect(
    patterns[0].test('https://api.douban.com/v2/app_ads/splash_show'),
  ).toBe(true)
  expect(
    patterns[1].test('https://api.douban.com/v2/app_ads/splash_preload'),
  ).toBe(true)
  expect(
    patterns[0].test('https://api.douban.com/v2/app_ads/splash_statistics'),
  ).toBe(false)
  expect(
    patterns[0].test('https://api.douban.com.evil/v2/app_ads/splash_show'),
  ).toBe(false)
  expect(
    patterns[1].test('https://api.douban.com/v2/app_ads/splash_statistics'),
  ).toBe(false)
})
