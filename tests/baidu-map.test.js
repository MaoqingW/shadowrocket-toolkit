import { existsSync, readFileSync } from 'node:fs'
import { URL } from 'node:url'
import { runInNewContext } from 'node:vm'
import { expect, test } from 'vitest'
import { validateModule } from '../tools/validate-module.js'

const modulePath = new URL(
  '../modules/baidu-map-ad-filter.sgmodule',
  import.meta.url,
)
const module = existsSync(modulePath) ? readFileSync(modulePath, 'utf8') : ''
const splashScriptPath = new URL(
  '../scripts/baidu-map/splash.js',
  import.meta.url,
)
const homeScriptPath = new URL('../scripts/baidu-map/home.js', import.meta.url)
const splashScript = existsSync(splashScriptPath)
  ? readFileSync(splashScriptPath, 'utf8')
  : ''
const homeScript = existsSync(homeScriptPath)
  ? readFileSync(homeScriptPath, 'utf8')
  : ''

const afdInfo = {
  material: [{ id: 'fixture-material', info: '[{"adType":"3"}]' }],
  id: 'fixture-ad-info',
  extra: [],
  advisible: 1,
  productId: 100,
  moduleType: 1,
  clientType: 1,
  ext_info: '{}',
}
const afdPayload = {
  errno: 0,
  errmsg: '',
  res: {
    imTimeSign: 'fixture-sign',
    reqId: 'fixture-request',
    ad: [{ locCode: 'fixture-location', adInfo: [afdInfo] }],
    splash: { cmd: 1, src_ext_info: '{"freq":1}' },
  },
  preserved: true,
}

const ecomPolicy = {
  show_limit: { expose_interval: 1, expose_times: 50 },
  screen: { maximum_startup_time: 1300 },
  shake_limit: { is_shake: 2 },
  wakeup_limit: { voice_switch: 1, carplay_switch: 1 },
  cold_start_config: {
    limit_show_times: 5,
    limit_show_interval: 10,
    limit_show_progamming_switch: 1,
  },
  hot_start_config: {
    limit_show_times: 2,
    cold_interval: 30,
    hot_interval: 30,
  },
  speed_limit: { speed_switch: 1 },
}
const ecomAd = {
  material_id: 'fixture-material',
  template_id: 1,
  priority: 1,
  channel: 'fixture-channel',
  data_src: 1,
  shake_limit: { is_shake: 2 },
}
const ecomPayload = {
  code: 0,
  message: '',
  result: {
    policy: ecomPolicy,
    ad_info: [ecomAd, { ...ecomAd, resource_id: 'kaiping_ad' }],
    req_id: 'fixture-request',
  },
}

const platformPayload = {
  error_code: 0,
  error_message: 'success',
  data: {
    global: {
      nad_splash_query_enable: '1',
      nad_splash_query_timeout: '1100',
      query_uniform_enable: '1',
    },
    place_conf: {},
  },
}

function homeContent() {
  return [
    {
      type: 'user_home_activity_banner_new',
      data: JSON.stringify({
        action_type: 'openApi',
        title: 'Fixture campaign banner',
        button_title: 'Open',
        pic_url: 'https://example.invalid/banner.png',
        jump_url: 'fixture://campaign',
      }),
      order: 1,
    },
    ...Array.from({ length: 12 }, (_, index) => ({
      type: 'user_home_icon',
      data: JSON.stringify({
        action_type: 'openApi',
        title: `Fixture feature ${index + 1}`,
        jump_url: `fixture://feature/${index + 1}`,
      }),
      order: index + 2,
    })),
  ]
}

const phpuiUrl =
  'https://newclient.map.baidu.com/client/phpui2/?qt=ads&type=user_home_ctb_card_banner%2Cuser_home_activity_banner_new%2Cuser_home_icon'
const richContentUrl =
  'https://newclient.map.baidu.com/feed/govui/rich_content?page=fixture'

function execute(script, body, url) {
  const calls = []
  runInNewContext(script, {
    $request: Object.freeze({ url }),
    $response: Object.freeze({ body }),
    $done: (value) => calls.push(value),
  })
  expect(calls).toHaveLength(1)
  return calls[0]
}

test.each([
  ['query', 'https://afd.baidu.com/afd/entry?action=query&platform=fixture'],
  ['update', 'https://afd.baidu.com/afd/entry?platform=fixture&action=update'],
])('afd entry 的 %s 响应只清空广告数组并保留排期字段', (_action, url) => {
  const result = execute(splashScript, JSON.stringify(afdPayload), url)
  const output = JSON.parse(result.body)
  expect(output).toEqual({
    ...afdPayload,
    res: { ...afdPayload.res, ad: [] },
  })
  expect(typeof output.res.splash.src_ext_info).toBe('string')
  expect(JSON.parse(output.res.splash.src_ext_info)).toEqual({ freq: 1 })
})

test('ecom entry 清空广告数据但原样保留展示策略和摇一摇策略', () => {
  const url = 'https://ecom.map.baidu.com/ad-ops/afd/entry?scene=fixture'
  const result = execute(splashScript, JSON.stringify(ecomPayload), url)
  const output = JSON.parse(result.body)
  expect(output.result.ad_info).toEqual([])
  expect(output.result.policy).toEqual(ecomPolicy)
  expect(output.result.req_id).toBe('fixture-request')
})

test('平台配置只关闭 NAD 开屏查询并保留原字符串类型及超时', () => {
  const result = execute(
    splashScript,
    JSON.stringify(platformPayload),
    'https://afdconf.baidu.com/afd/platform',
  )
  const output = JSON.parse(result.body)
  expect(output.data.global).toEqual({
    ...platformPayload.data.global,
    nad_splash_query_enable: '0',
  })
  expect(typeof output.data.global.nad_splash_query_enable).toBe('string')
  expect(output.data.global.nad_splash_query_timeout).toBe('1100')
})

test.each([
  ['malformed JSON', '{', 'https://afd.baidu.com/afd/entry?action=query'],
  [
    'non-success AFD response',
    JSON.stringify({ ...afdPayload, errno: 1 }),
    'https://afd.baidu.com/afd/entry?action=query',
  ],
  [
    'unknown AFD action',
    JSON.stringify(afdPayload),
    'https://afd.baidu.com/afd/entry?action=delete',
  ],
  [
    'unrelated host',
    JSON.stringify(afdPayload),
    'https://example.invalid/afd/entry?action=query',
  ],
  [
    'invalid ecom code',
    JSON.stringify({ ...ecomPayload, code: 1 }),
    'https://ecom.map.baidu.com/ad-ops/afd/entry',
  ],
  [
    'platform field type change',
    JSON.stringify({
      ...platformPayload,
      data: {
        ...platformPayload.data,
        global: { ...platformPayload.data.global, nad_splash_query_enable: 1 },
      },
    }),
    'https://afdconf.baidu.com/afd/platform',
  ],
])('遇到%s时放行原始响应', (_name, body, url) => {
  expect(execute(splashScript, body, url)).toEqual({})
})

test('个人中心只移除活动 Banner，保留 12 个可操作入口及序列化 data', () => {
  const payload = {
    result: { type: 708, error: 0 },
    ads: { option: { enabled: 1 }, content: homeContent() },
  }
  const result = execute(homeScript, JSON.stringify(payload), phpuiUrl)
  const output = JSON.parse(result.body)
  expect(output.ads.content).toHaveLength(12)
  expect(
    output.ads.content.every((item) => item.type === 'user_home_icon'),
  ).toBe(true)
  expect(typeof output.ads.content[0].data).toBe('string')
  expect(output.ads.option).toEqual(payload.ads.option)
})

test('附近推荐只过滤显式 feed_fengchao_ad_card 类型', () => {
  const payload = {
    errno: 0,
    errmsg: '',
    data: {
      posts: {
        content: [
          { content_type: 'article', title: 'Fixture article' },
          {
            content_type: 'feed_fengchao_ad_card',
            resource_id: 'fixture-ad-resource',
          },
          { content_type: 'feed_dynamic_card_new', id: 'fixture-dynamic' },
        ],
        has_more: true,
      },
      preserved: true,
    },
  }
  const result = execute(homeScript, JSON.stringify(payload), richContentUrl)
  const output = JSON.parse(result.body)
  expect(output.data.posts.content.map((item) => item.content_type)).toEqual([
    'article',
    'feed_dynamic_card_new',
  ])
  expect(output.data.posts.has_more).toBe(true)
  expect(output.data.preserved).toBe(true)
})

test.each([
  ['malformed JSON', '{', phpuiUrl],
  [
    'incorrect qt',
    JSON.stringify({
      result: { type: 708, error: 0 },
      ads: { content: homeContent() },
    }),
    phpuiUrl.replace('qt=ads', 'qt=profile'),
  ],
  [
    'wrong personal-center host',
    JSON.stringify({
      result: { type: 708, error: 0 },
      ads: { content: homeContent() },
    }),
    phpuiUrl.replace('newclient.map.baidu.com', 'example.invalid'),
  ],
  [
    'non-success feed response',
    JSON.stringify({
      errno: 401,
      errmsg: 'unavailable',
      data: { posts: { content: [] } },
    }),
    richContentUrl,
  ],
  [
    'unrecognized feed content structure',
    JSON.stringify({
      errno: 0,
      data: { posts: { content: [{ content_type: 1 }] } },
    }),
    richContentUrl,
  ],
])('个人中心/附近接口%s时放行原响应', (_name, body, url) => {
  expect(execute(homeScript, body, url)).toEqual({})
})

test('百度模块规则和 MITM 仅覆盖实际处理的精确主机', () => {
  expect(
    validateModule(
      module,
      new URL('../modules/baidu-map-ad-filter.sgmodule', import.meta.url)
        .pathname,
    ),
  ).toEqual([])
  expect(module).toContain(
    'hostname = %APPEND% afd.baidu.com, ecom.map.baidu.com, afdconf.baidu.com, newclient.map.baidu.com',
  )
  expect(module).not.toMatch(/\*\.baidu\.com|bcebos\.com/i)
  for (const rule of [
    'DOMAIN,sdk.adx.adwangmai.com,REJECT',
    'DOMAIN,sdk.1rtb.net,REJECT',
    'DOMAIN,adx-micro.statisticslinks.com,REJECT',
  ])
    expect(module).toContain(rule)
  for (const line of module
    .split(/\r?\n/)
    .filter((value) => value.startsWith('baidu-map-')))
    expect(line).toContain('type=http-response')
})
