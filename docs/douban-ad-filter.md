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

## Rexxar 信息流实验模块

`modules/douban-rexxar-ad-experimental.sgmodule` 是独立、默认不启用的实验模块，不修改上面的稳定开屏模块。它只匹配 `asset.doubanio.com/cuphead/rexxar-core/subject/` 下动态哈希的 `subject-*.html` 与 `recommendation-*.html`，并只对 `asset.doubanio.com` 开启 MITM；严禁把 `frodo.douban.com` 加入 MITM。需要回退时，在 Shadowrocket 中停用或移除该实验模块即可。

2026-11-29 的 11:41 HAR 解码结果显示，这两个 HTML 包都有 `case "ad"` 渲染分支；命中后创建的广告组件会从 item 的 `data.type`、`data.unit` 发起 `/api/v2/{type}/ad?unit=...` 请求，成功响应会渲染广告图、广告标记及点击跟踪；没有图片数据时组件返回 `null`。本实验在渲染分发处将唯一的 `ad` 分支改为 `return null`，并检查 `show_ad_mark`、`click_track_urls`、`unknown suggestItem`、`is_douban_ad_link:1` 四个稳定代码特征。修改前要求命中一个且仅一个分支；URL、代码特征或分支数量不符时原样放行。文件名哈希仅用于匹配文件族，不绑定 HAR 中的固定哈希。`suggest-cfd189748c.html` 暂未发现明确的 `ad` 分支，因此没有纳入匹配范围。

这里不能在列表数据进入客户端时过滤：列表 API 位于无法解密的 `frodo.douban.com`。跳过渲染分支可避免创建广告组件及其素材请求，`null` 不会产生广告组件自身的 DOM，也不改写列表数组或分页游标；服务端广告条目仍计入本页数据，父级列表容器是否保留空隙需真机确认。哈希族文件如果后续改变结构，脚本会因特征或分支数量不匹配而放行；如果同一静态包出现多个相同分发分支，也会放行。该修改尚未证明截图中的搜索/影视广告卡片一定由这两个 Rexxar 页面生成，搜索原生页面、其他 bundle 或服务端组件仍可能显示广告。

脚本只记录 family、必需特征命中数、分支匹配数和 patched/pass-through 结果，不输出 HTML、URL、广告 ID 或用户数据。实验模块对 HTML 响应执行 MITM，可能影响同域其他资源；且 5 MB 响应体上限、真机 Shadowrocket 的脚本执行与 HTML 重新编码都需要验证。

### HAR 中待评估的网易与腾讯广告素材域名

11:41 HAR 中发现 `iadmusicmat.music.126.net`、`iadmat.nosdn.127.net`（网易广告素材候选）及 `pgdt.ugdtimg.com`（腾讯广点通素材候选）；`adsmind.ugdtimg.com` 的广告视频请求已由稳定豆瓣模块按精确域名拒绝。检查 `modules/my-rules.sgmodule` 后，以上主机均未被全局规则覆盖；`my-rules` 没有对 `163.com`、`126.net`、`ugdtimg.com` 或 `gdt.qq.com` 的宽泛规则。当前不新增全局拒绝：HAR 来自整台手机，部分共享 CDN 请求无法单独确认发起 App，域名级规则也会影响其他 App。`iad.g.163.com` 的 win/impress 更偏向广告统计，不是素材主机；`v.gdt.qq.com` 在 HAR 中只有 CONNECT，证据不足，不据此拦截。

### Rexxar 实验验证步骤

1. 保持稳定模块原样，单独导入并启用 `douban-rexxar-ad-experimental.sgmodule`；确认 MITM 主机列表只新增 `asset.doubanio.com`。
2. 在 Shadowrocket 脚本日志中确认目标请求记录 `matches=1 result=patched`；特征变化时应为 `pass-through`。不要为了让脚本命中而添加 `frodo.douban.com` MITM。
3. 冷启动豆瓣并分别打开影视综合讨论、搜索结果；确认普通帖子、分页、图片、视频、登录及其他页面正常，再观察广告卡片是否消失、是否留白、加载等待是否变化。将页面现象与相邻 Rexxar 静态包请求对应，不能仅凭广告出现/消失断言来源。
4. 停用实验模块做对照；若页面报错、正常内容受影响或证书连接异常，立即停用/移除实验模块并清理 `asset.doubanio.com` 的 MITM 增补。
