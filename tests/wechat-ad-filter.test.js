import { existsSync, readFileSync } from 'node:fs'
import { URL } from 'node:url'
import { expect, test } from 'vitest'
import { validateModule } from '../tools/validate-module.js'

const modulePath = new URL(
  '../modules/wechat-ad-filter.sgmodule',
  import.meta.url,
)
const module = existsSync(modulePath) ? readFileSync(modulePath, 'utf8') : ''
const rewriteLine = module
  .split(/\r?\n/)
  .find((line) => line.endsWith(' - reject'))
const patternSource = rewriteLine?.slice(0, -' - reject'.length) ?? '(?!)'
const pattern = new RegExp(patternSource)

test('模块语法有效且仅添加一条精准 URL Rewrite，无 MITM 或域名封锁', () => {
  expect(
    validateModule(
      module,
      new URL('../modules/wechat-ad-filter.sgmodule', import.meta.url).pathname,
    ),
  ).toEqual([])
  expect(
    module.match(/^\^http:\/\/finderad\\\.video\\\.qq\\\.com/gm),
  ).toHaveLength(1)
  expect(module.match(/^\^http:/gm)).toHaveLength(1)
  expect(module).not.toContain('[MITM]')
  expect(module).not.toContain('DOMAIN,')
})

test.each([
  'http://finderad.video.qq.com/251/20302/stodownload?fad=1&bizid=1023&ftype=731',
  'http://finderad.video.qq.com/251/20302/stodownload?token=fixture&fad=1&bizid=1023',
])('精准匹配 fad=1 视频号广告素材请求：%s', (url) => {
  expect(pattern.test(url)).toBe(true)
})

test.each([
  'http://findervp.video.qq.com/251/20302/stodownload?fad=1&ftype=731',
  'http://finderad.video.qq.com/251/20302/stodownload?fad=0&ftype=731',
  'http://finderad.video.qq.com/251/20302/stodownload?fad=10&ftype=731',
  'http://finderad.video.qq.com/251/20302/other?fad=1',
  'https://finderad.video.qq.com/251/20302/stodownload?fad=1',
  'http://finderad.video.qq.com.evil.test/251/20302/stodownload?fad=1',
  'http://finderad.video.qq.com/251/20302/stodownload?other_fad=1',
])('不匹配普通视频或非目标请求：%s', (url) => {
  expect(pattern.test(url)).toBe(false)
})
