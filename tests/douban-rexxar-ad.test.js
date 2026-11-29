import { readFileSync } from 'node:fs'
import { URL } from 'node:url'
import { runInNewContext } from 'node:vm'
import { expect, test } from 'vitest'
import { validateModule } from '../tools/validate-module.js'

const script = readFileSync(
  new URL('../scripts/douban/rexxar-ad.js', import.meta.url),
  'utf8',
)
const module = readFileSync(
  new URL('../modules/douban-rexxar-ad-experimental.sgmodule', import.meta.url),
  'utf8',
)
const subjectUrl =
  'https://asset.doubanio.com/cuphead/rexxar-core/subject/subject-af3258498b.html'
const recommendationUrl =
  'https://asset.doubanio.com/cuphead/rexxar-core/subject/recommendation-c442d47892.html?platform=ios'
const subjectHtml =
  'show_ad_mark click_track_urls unknown suggestItem is_douban_ad_link:1 /api/v2/selection/dislike case"ad":return tv.createElement(fO,D);default:'
const recommendationHtml =
  'show_ad_mark click_track_urls unknown suggestItem is_douban_ad_link:1 webview_ua case"ad":return X.createElement(sa,e);default:'

function execute(body, url = subjectUrl) {
  const done = []
  const logs = []
  runInNewContext(script, {
    $request: Object.freeze({ url }),
    $response: Object.freeze({ body }),
    $done: (value) => done.push(value),
    console: { log: (...args) => logs.push(args.join(' ')) },
  })
  expect(done).toHaveLength(1)
  return { result: done[0], logs }
}

test.each([
  [subjectHtml, subjectUrl, /subject/],
  [recommendationHtml, recommendationUrl, /recommendation/],
])('只将 %s 的唯一广告分支替换为 null', (body, url, family) => {
  const { result, logs } = execute(body, url)
  expect(result.body).toBe(
    body.replace(/case"ad":return [^;]+;/, 'case"ad":return null;'),
  )
  expect(result.body).toContain('default:')
  expect(logs.join('\n')).toMatch(family)
  expect(logs.join('\n')).toMatch(/matches=1 result=patched/)
  expect(logs.join('\n')).not.toContain(body)
})

test('接受更新的文件哈希，不依赖 HAR 中的固定版本名', () => {
  const { result } = execute(
    subjectHtml,
    'https://asset.doubanio.com/cuphead/rexxar-core/subject/subject-0123456789abcdef.html',
  )
  expect(result.body).toContain('case"ad":return null;')
})

test.each([
  ['没有目标特征', 'normal html without markers', subjectUrl],
  [
    '没有分发分支',
    'show_ad_mark click_track_urls unknown suggestItem',
    subjectUrl,
  ],
  [
    '广告分支不唯一',
    `${subjectHtml} case"ad":return tv.createElement(fO,D);default:`,
    subjectUrl,
  ],
  [
    '非目标路径',
    subjectHtml,
    'https://asset.doubanio.com/other/subject-a.html',
  ],
  ['frodo 业务接口', subjectHtml, 'https://frodo.douban.com/api/v2/subject'],
  ['非法响应正文', null, subjectUrl],
])('遇到%s时原样放行', (_name, body, url) => {
  expect(execute(body, url).result).toEqual({})
})

test('实验模块只解密必要的 Rexxar 静态资源域名', () => {
  expect(
    validateModule(
      module,
      new URL(
        '../modules/douban-rexxar-ad-experimental.sgmodule',
        import.meta.url,
      ).pathname,
    ),
  ).toEqual([])
  expect(module).toContain('hostname = %APPEND% asset.doubanio.com')
  expect(module).not.toMatch(/frodo\.douban\.com/i)
  expect(module).not.toContain('douban-ad-filter.sgmodule')
  expect(module).toContain('subject|recommendation')
  expect(module).toContain('(?:subject|recommendation)-[a-f0-9]+')
})
