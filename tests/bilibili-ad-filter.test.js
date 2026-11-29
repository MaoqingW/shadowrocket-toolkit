import { existsSync, readFileSync } from 'node:fs'
import { Buffer } from 'node:buffer'
import { fileURLToPath, URL } from 'node:url'
import { runInNewContext } from 'node:vm'

import { expect, test } from 'vitest'
import { validateModule } from '../tools/validate-module.js'

const moduleUrl = new URL(
  '../modules/bilibili-ad-filter.sgmodule',
  import.meta.url,
)
const scriptUrl = new URL('../scripts/bilibili/feed.js', import.meta.url)
const module = existsSync(moduleUrl) ? readFileSync(moduleUrl, 'utf8') : ''
const script = existsSync(scriptUrl) ? readFileSync(scriptUrl, 'utf8') : ''
const target = 'https://app.bilibili.com/x/v2/feed/index?fixture=1'

function execute(
  body,
  url = target,
  headers = { 'Content-Type': 'application/json' },
) {
  const results = []
  runInNewContext(script, {
    $request: { url },
    $response: { body, headers },
    $done: (result) => results.push(result),
  })
  expect(results).toHaveLength(1)
  return results[0]
}

function sampleFeed() {
  return {
    code: 0,
    message: '0',
    data: {
      has_more: true,
      offset: 20,
      items: [
        { id: 123, card_type: 'small_cover_v2', title: '普通视频' },
        {
          id: 124,
          card_type: 'cm_v1',
          card_goto: 'ad_inline',
          title: '广告卡',
        },
        {
          id: 125,
          card_type: 'banner_v8',
          card_goto: 'banner',
          banner_item: [
            { type: 'image', title: '活动入口' },
            { type: 'ad', title: '广告轮播' },
            { type: 'ad_inline', title: '原生广告轮播' },
          ],
        },
        {
          id: 126,
          card_type: 'banner_ipad_v8',
          card_goto: 'banner',
          banner_item: [{ type: 'ad' }],
        },
        { id: 127, card_type: 'unknown_future_card', title: '未知卡片' },
      ],
    },
  }
}

test('Shadowrocket 模块只声明开屏 Map Local、首页 JSON 脚本和精确 MITM 域名', () => {
  expect(validateModule(module, fileURLToPath(moduleUrl))).toEqual([])
  expect(module).toContain('[Map Local]')
  expect(module).toContain('hostname = %APPEND% app.bilibili.com')
  expect(module).toContain('h2 = true')
  expect(module).not.toMatch(
    /\*\.bilibili\.com|\*\.hdslb\.com|grpc\.biliapi\.net/,
  )
  expect(module).not.toContain('cm.bilibili.com')
  expect(module).not.toContain('[Rule]')
})

test('开屏 Map Local 使用社区 Shadowrocket 样本并仅覆盖四条开屏路径', () => {
  const maps = module.split(/\r?\n/).filter((line) => line.startsWith('^https'))
  expect(maps).toHaveLength(2)
  expect(maps[0]).toMatch(/x\\\/v2\\\/splash\\\/list/)
  expect(maps[1]).toContain('(show|brand\\/list|event\\/list2)')
  for (const line of maps) {
    const encoded = line.match(/data="([A-Za-z0-9+/=]+)"/)?.[1]
    expect(encoded).toBeTruthy()
    expect(() =>
      JSON.parse(Buffer.from(encoded, 'base64').toString('utf8')),
    ).not.toThrow()
    expect(line).toContain('status-code=200')
  }
})

test('首页仅删除已知商业卡片及广告轮播项，保留普通内容、未知项和分页字段', () => {
  const response = sampleFeed()
  const result = execute(JSON.stringify(response))
  const output = JSON.parse(result.body)
  expect(output.data.items.map((item) => item.id)).toEqual([123, 125, 127])
  expect(output.data.items[1].banner_item).toEqual([
    { type: 'image', title: '活动入口' },
  ])
  expect(output.data.has_more).toBe(true)
  expect(output.data.offset).toBe(20)
  expect(result.headers).toEqual({ 'Content-Type': 'application/json' })
})

test('无广告首页原样放行', () => {
  const response = {
    code: 0,
    data: { items: [{ card_type: 'small_cover_v2' }] },
  }
  expect(execute(JSON.stringify(response))).toEqual({})
})

test.each([
  ['非目标接口', '{bad', 'https://app.bilibili.com/x/v2/feed/index/story'],
  ['错误业务码', JSON.stringify({ code: -1, data: { items: [] } }), target],
  ['错误 data 类型', JSON.stringify({ code: 0, data: [] }), target],
  ['items 缺失', JSON.stringify({ code: 0, data: {} }), target],
  ['items 类型异常', JSON.stringify({ code: 0, data: { items: {} } }), target],
  ['JSON 解析失败', '{', target],
])('遇到%s时放行原始响应', (_name, body, url) => {
  expect(execute(body, url)).toEqual({})
})

test('改写时移除与原始响应不再匹配的实体/压缩校验头', () => {
  const headers = {
    'Content-Type': 'application/json',
    'Content-Length': '999',
    'Content-Encoding': 'gzip',
    ETag: 'fixture',
    'X-Trace': 'fixture',
  }
  expect(
    execute(JSON.stringify(sampleFeed()), target, headers).headers,
  ).toEqual({
    'Content-Type': 'application/json',
    'X-Trace': 'fixture',
  })
})
