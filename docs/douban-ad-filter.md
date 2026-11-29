# 豆瓣 App 去广告

## 默认开屏模块

`modules/douban-ad-filter.sgmodule` 独立于 `modules/my-rules.sgmodule`。模块启用八条精确第三方广告 SDK 域名规则，以及豆瓣开屏和自营广告素材处理；不包含 `open.e.kuaishou.com`、`erebor.douban.com` 或 `frodo.douban.com` 的规则。

第三方 `DOMAIN,REJECT` 规则不需要 MITM，但会对所有 App 生效。图片路径规则仅匹配 `img2`、`img3.doubanio.com/view/dale-online/dale_ad/public/`，需要对这两个图片主机启用 MITM；广告图请求会被拒绝，卡片可能留白，证书校验也可能影响正常图片加载。

`splash_show` 仅在七个已知字段齐全且类型符合抓包时，将 `ad_info`、预加载和备用广告字段置空，并将序列化字段保留为 JSON 字符串：`sdk_info="[]"`、`ad_bid_info="{}"`。`splash_preload` 仅在 `ads` 是已识别广告对象数组时清空该数组。其他响应字段会保留。

空响应或直接拒绝可能让 App 走错误/重试分支；修改已解密的 JSON 可以保留接口外层结构。此方案仍需真机验收，当前不能视为已确认去除了开屏广告。脚本遇到空正文、非法 JSON、未知接口、字段缺失或结构变化时调用 `$done({})` 放行原响应。响应体处理上限为 1 MiB，超过上限时 Shadowrocket 可能跳过脚本。

开屏响应处理仍只匹配 `api.douban.com` 的 `splash_show` 和 `splash_preload`。`frodo.douban.com` 不加入 MITM、URL Rewrite、DOMAIN 或其他拦截规则；也不拦截 `erebor` 的统计/竞价请求，因为抓包没有证据表明它们能移除广告卡片。

## iPhone 验证与回滚

先在 Shadowrocket 里导入并启用 `douban-ad-filter.sgmodule`。模块和脚本均从 `main` 分支的 Raw 地址加载。

重启豆瓣后检查脚本是否命中，并观察冷启动开屏、首页、搜索、影视、小组、登录、图片及视频加载。核对两个开屏响应是否仍为有效 JSON、图片规则是否误伤正常素材、第三方域名是否造成 SDK 重试或加载等待。停用模块即可快速回退。真机效果和 Shadowrocket 对规则、响应上限及 MITM 的处理仍未验证。
