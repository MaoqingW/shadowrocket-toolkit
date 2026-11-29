import { existsSync, readFileSync } from 'node:fs'
import { URL } from 'node:url'
import { runInNewContext } from 'node:vm'
import { expect, test } from 'vitest'
import { validateModule } from '../tools/validate-module.js'

const modulePath = new URL(
  '../modules/yangjibao-ad-filter.sgmodule',
  import.meta.url,
)
const scriptPath = new URL('../scripts/yangjibao/ad-config.js', import.meta.url)
const module = existsSync(modulePath) ? readFileSync(modulePath, 'utf8') : ''
const script = existsSync(scriptPath) ? readFileSync(scriptPath, 'utf8') : ''

const configUrl = 'https://app-api.yangjibao.com/content/v1/ad/config'
const config = {
  code: 200,
  message: 'success',
  data: {
    app_id: 'fixture-app',
    splash: {
      full_mode: true,
      close_button: true,
      ad_id: 'fixture-ad',
      loading_limit_ms: 5000,
      daily_show_limit: 20,
      display_duration_ms: 5000,
      display_time_ranges: [{ start: '00:00', end: '23:59' }],
      switch: true,
    },
    feed: {
      discover: {
        ad_id: '',
        avatar: 'https://example.invalid/avatar.png',
        nickname: 'Fixture discover',
        position_start: 3,
        position_end: 6,
        switch: true,
      },
    },
    unrelated: { keep: true },
  },
  timestamp: 123456789,
  trace_id: 'fixture-trace',
}

function execute(body, url = configUrl, method = 'GET') {
  const calls = []
  runInNewContext(script, {
    $request: Object.freeze({ url, method }),
    $response: Object.freeze({ body }),
    $done: (value) => calls.push(value),
  })
  expect(calls).toHaveLength(1)
  return calls[0]
}

test('关闭开屏与发现页广告开关并保留全部其他字段', () => {
  const result = execute(JSON.stringify(config))
  const output = JSON.parse(result.body)
  expect(output.data.splash.switch).toBe(false)
  expect(output.data.feed.discover.switch).toBe(false)
  expect(output).toEqual({
    ...config,
    data: {
      ...config.data,
      splash: { ...config.data.splash, switch: false },
      feed: {
        ...config.data.feed,
        discover: { ...config.data.feed.discover, switch: false },
      },
    },
  })
})

test('已关闭的开关保持不变且不产生多余响应修改', () => {
  const closed = {
    ...config,
    data: {
      ...config.data,
      splash: { ...config.data.splash, switch: false },
      feed: {
        ...config.data.feed,
        discover: { ...config.data.feed.discover, switch: false },
      },
    },
  }
  expect(execute(JSON.stringify(closed))).toEqual({})
})

test('开屏开关已经关闭时保持关闭并仅关闭开启中的发现页广告', () => {
  const input = {
    ...config,
    data: {
      ...config.data,
      splash: { ...config.data.splash, switch: false },
    },
  }
  const result = execute(JSON.stringify(input))
  const output = JSON.parse(result.body)
  expect(output.data.splash.switch).toBe(false)
  expect(output.data.feed.discover.switch).toBe(false)
  expect(output.data.splash).toEqual(input.data.splash)
})

test.each([
  [
    'business status is not success',
    { ...config, code: 500 },
    configUrl,
    'GET',
  ],
  [
    'splash switch is missing',
    {
      ...config,
      data: {
        ...config.data,
        splash: { ...config.data.splash, switch: undefined },
      },
    },
    configUrl,
    'GET',
  ],
  [
    'discover switch has the wrong type',
    {
      ...config,
      data: {
        ...config.data,
        feed: {
          discover: { ...config.data.feed.discover, switch: 'true' },
        },
      },
    },
    configUrl,
    'GET',
  ],
  ['malformed JSON', '{', configUrl, 'GET'],
  [
    'a different endpoint',
    JSON.stringify(config),
    `${configUrl}/events`,
    'GET',
  ],
  [
    'a different host',
    JSON.stringify(config),
    configUrl.replace('app-api.', 'other.'),
    'GET',
  ],
  ['a non-GET request', JSON.stringify(config), configUrl, 'POST'],
])('遇到%s时放行原响应', (_name, body, url, method) => {
  expect(
    execute(
      typeof body === 'string' ? body : JSON.stringify(body),
      url,
      method,
    ),
  ).toEqual({})
})

test('Module 只为精确配置接口绑定响应脚本并 MITM 单一主机', () => {
  expect(
    validateModule(
      module,
      new URL('../modules/yangjibao-ad-filter.sgmodule', import.meta.url)
        .pathname,
    ),
  ).toEqual([])
  expect(module).toContain('hostname = %APPEND% app-api.yangjibao.com')
  expect(module).not.toMatch(/\*\.yangjibao\.com|DOMAIN[^\n]*yangjibao/i)
  const scriptEntry = module
    .split(/\r?\n/)
    .find((line) => line.startsWith('yangjibao-ad-config ='))
  expect(scriptEntry).toContain(
    'pattern=^https://app-api\\.yangjibao\\.com/content/v1/ad/config(?:\\?|$)',
  )
  expect(scriptEntry).toContain(
    'script-path=https://raw.githubusercontent.com/MaoqingW/shadowrocket-toolkit/refs/heads/main/scripts/yangjibao/ad-config.js',
  )
})
