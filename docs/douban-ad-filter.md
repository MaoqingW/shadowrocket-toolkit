# 豆瓣 App 去广告

## 默认开屏模块

`modules/douban-ad-filter.sgmodule` 独立于 `modules/my-rules.sgmodule`。它只为 `api.douban.com` 添加 HTTPS 解密，并将 `splash_show`、`splash_preload` 响应交给 `scripts/douban/splash.js`。不匹配其他开屏接口、统计请求或业务 API；尤其不包含 `frodo.douban.com`。

`splash_show` 仅在七个已知字段齐全且类型符合抓包时，将 `ad_info`、预加载和备用广告字段置空，并将序列化字段保留为 JSON 字符串：`sdk_info="[]"`、`ad_bid_info="{}"`。`splash_preload` 仅在 `ads` 是已识别广告对象数组时清空该数组。其他响应字段会保留。

空响应或直接拒绝可能让 App 走错误/重试分支；修改已解密的 JSON 可以保留接口外层结构。此方案仍需真机验收，当前不能视为已确认去除了开屏广告。脚本遇到空正文、非法 JSON、未知接口、字段缺失或结构变化时调用 `$done({})` 放行原响应。响应体处理上限为 1 MiB，超过上限时 Shadowrocket 可能跳过脚本。

## 实验候选

`modules/douban-ad-experimental.sgmodule` 中的规则均以注释关闭，供之后逐项复制和验证：

- 第三方广告 SDK 精确域名：抓包出现过相关广告接口，但 HAR 来自整台手机；域名级 REJECT 会影响使用相同 SDK 的其他 App。
- 豆瓣自营广告图片路径：仅匹配 `/view/dale-online/dale_ad/public/`，但需要对 `img2`、`img3.doubanio.com` 解密，可能留下空白卡片。
- `erebor.douban.com` 的 `/count/`、`/stock/`、`/win/`：属于广告统计/竞价候选，须单独 MITM；拦截不代表卡片会消失。

暂不对核心业务响应编写过滤脚本。`frodo.douban.com` 不加入 MITM、URL Rewrite、DOMAIN 或其他拦截规则。`api.douban.com` 虽有抓包证据，但只包含开屏处理所需的 MITM 主机范围。

## iPhone 验证与回滚

先在 Shadowrocket 里单独导入并启用 `douban-ad-filter.sgmodule`，不要同时打开实验文件中的候选规则。若使用本地导入，确认 `scripts/douban/splash.js` 的本地脚本路径可解析；若改用 Raw URL 发布，模块和脚本都必须来自同一已发布提交。

重启豆瓣后检查脚本是否命中，并分别观察冷启动开屏、首页、搜索、影视、小组、登录、图片及视频加载。核对 `splash_show` 与 `splash_preload` 是否仍返回正常 JSON、是否有空白开屏或加载等待。停用模块即可快速回退；之后按实验文件逐条验证候选规则。真机效果和 Shadowrocket 对本地脚本路径、响应上限及 MITM 的处理仍未验证。
