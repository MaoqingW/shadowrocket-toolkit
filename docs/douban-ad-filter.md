# 豆瓣 App 去广告

## 默认开屏模块

`modules/douban-ad-filter.sgmodule` 独立于 `modules/my-rules.sgmodule`。模块启用九条精确第三方广告 SDK 域名规则，以及豆瓣开屏和自营广告素材处理；不包含 `open.e.kuaishou.com`、`erebor.douban.com` 或 `frodo.douban.com` 的规则。

第三方 `DOMAIN,REJECT` 规则不需要 MITM，但会对所有 App 生效。图片路径规则仅匹配 `img2`、`img3.doubanio.com/view/dale-online/dale_ad/public/`，需要对这两个图片主机启用 MITM；广告图请求会被拒绝，卡片可能留白，证书校验也可能影响正常图片加载。

`splash_show` 仅在七个已知字段齐全且类型符合抓包时，将 `ad_info`、预加载和备用广告字段置空，并将序列化字段保留为 JSON 字符串：`sdk_info="[]"`、`ad_bid_info="{}"`。`splash_preload` 仅在 `ads` 是已识别广告对象数组时清空该数组。其他响应字段会保留。

空响应或直接拒绝可能让 App 走错误/重试分支；修改已解密的 JSON 可以保留接口外层结构。此方案仍需真机验收，当前不能视为已确认去除了开屏广告。脚本遇到空正文、非法 JSON、未知接口、字段缺失或结构变化时调用 `$done({})` 放行原响应。响应体处理上限为 1 MiB，超过上限时 Shadowrocket 可能跳过脚本。

开屏响应处理仍只匹配 `api.douban.com` 的 `splash_show` 和 `splash_preload`。`frodo.douban.com` 不加入 MITM、URL Rewrite、DOMAIN 或其他拦截规则；也不拦截 `erebor` 的统计/竞价请求，因为抓包没有证据表明它们能移除广告卡片。

## iPhone 验证与回滚

先在 Shadowrocket 里导入并启用 `douban-ad-filter.sgmodule`。模块和脚本均从 `main` 分支的 Raw 地址加载。

重启豆瓣后检查脚本是否命中，并观察冷启动开屏、首页、搜索、影视、小组、登录、图片及视频加载。核对两个开屏响应是否仍为有效 JSON、图片规则是否误伤正常素材、第三方域名是否造成 SDK 重试或加载等待。停用模块即可快速回退。真机效果和 Shadowrocket 对规则、响应上限及 MITM 的处理仍未验证。

## 2026-11-29 12:40 HAR：信息流广告链路

本次 `amonsul.douban.com/` 请求体是 Base64 编码的 multipart，内部包含 `ziplog.txt.gz`；解码、提取并 gzip 解压后得到 94 条 App 事件。日志记录了搜索成功、进入影视条目、`subject_module_explore`，并在同一影视综合信息流记录 `subject_feed_exposed`：`dale_app_tv_suggest` 出现在列表位置 2，`dale_app_tv_suggest_cycle` 出现在位置 7。两条曝光分别与 `erebor.douban.com/count/` 的相同 unit、广告 ID 和 impression 记录匹配；HAR 广告曝光参数为 `rexxar=0`。对应的 `erebor` `slot_index` 分别为 3 和 4，与客户端列表 `pos` 不同，不能把两个字段当成同一套位置编号。`subject_suggest` 的 `/stock/` 探测观察到 location 2、重复查询 location 2，以及 location 8；响应均为 `null`，不足以还原固定插入频率或循环策略。这比静态 Rexxar bundle 更直接地指向原生信息流，但不揭示数据如何进入原生列表。

`erebor /stock/` 请求携带 `stock_category=subject_suggest` 和 `stock_location`，响应为 `null`；`/count/` 的曝光及视频播放事件响应也为 `null`，`/redirect/` 只返回 `ok`。它们是库存探测/统计/跳转链路，不是广告卡片内容接口。请求上的 `disable_third=false` 是客户端随上报发出的参数，并非服务端下发的广告开关。日志中唯一 `ads_dismiss` 发生在开屏阶段，与同一开屏广告的 `ads_launch_success` 相邻；没有观察到能明确关联到这两张信息流卡片的反馈事件。不能据此判断“不感兴趣”是本地处理还是走了未解密的业务请求。

日志记录了搜索流程附近的 `gdt_ad_loaded`、`sdk_ad_render`（`gdtSDK`、`pangolinSDK`），并在 subject 信息流曝光附近出现穿山甲 SDK 加载事件；这些能确认 SDK 初始化/加载/渲染路径存在，但 SDK 内部广告 ID 与两条豆瓣 unit 的广告 ID 不同，不能据此认定它们就是目标卡片。滚动后日志记录多个 `subject_feed_exposed` 位置，但没有可确认的分页请求/响应事件；分页数据仍无法从 `frodo` 解密内容中复核。HAR 的请求 URL 与请求体中也没有可关联到信息流“不感兴趣”操作的独立反馈请求。

可解密的 `api.douban.com/v2/app_ads/splash_*` 只覆盖开屏，不是信息流广告配置。Rexxar `subject` HTML 的 `ad` 分支虽存在，但真机实验没有影响残留卡片，且此次曝光标记 `rexxar=0`；对应实验 Module、脚本和测试已删除。HAR 中 `frodo.douban.com` 仍只有 CONNECT，无法读取信息流响应。当前没有找到可在不解密 `frodo` 的情况下将列表广告项改为空的可靠接口或设置。投放开关、插入频率和降级来源可能由原生组件、本地配置或 `frodo` 响应控制；现有证据无法区分。

### 第三方广告链路与规则取舍

- 新增的 `api-access.pangolin-sdk-toutiao-b.com` 有 4 次 `/api/ad/union/sdk/get_ads/`：前两次是 HTTP 200 的不透明二进制 SDK 响应，后两次虽然 HTTP 200，JSON 业务码是 `20001`、reason 为 `210`；响应说明其与近期屏蔽策略调整有关，不能把它解释成“无广告”或目标卡片内容。App 日志记录穿山甲 SDK 加载成功，但 SDK 广告 ID 与两条豆瓣 `subject_feed_exposed` 广告 ID 不同，不能证明这些请求分发了目标卡片。该 host 是明确的广告获取端点，已加入豆瓣 Module 的精确 `DOMAIN,REJECT` 规则；它无需 MITM，但规则对所有 App 生效。
- `mi.gdt.qq.com/gdt_mview.fcg` 返回可读的 GDT 广告数据，App 日志记录 `gdt_ad_loaded` 与 `sdk_ad_render`。此分发主机已在现有 Module 中拒绝；目前不能把其中的 SDK 展示事件与影视综合信息流的两个 Douban unit 直接等同。HAR 也有 `dg.k.jd.com` SDK 配置及 JD 广告 SDK 请求，但设备级抓包和 App 内日志均不足以将它们归因到豆瓣或这两条卡片。
- `www.pangolin-dsp-toutiao.com` 的 `/win`、`/show`、`/event`、`/click` 均返回成功但空数据，是投放回调/统计，不负责返回卡片；不新增拦截。`iad.g.163.com` 的 `/win`、`/impress` 也是统计回调，不新增规则。
- 两个网易素材主机 `iadmusicmat.music.126.net`、`iadmat.nosdn.127.net` 在首条广告曝光前后加载素材，时间上高度相关，但没有共享广告 ID 可证明它们就是该卡片素材。它们未被项目全局规则覆盖。因拦截素材最多隐藏图片，可能留下标题、视频控件及占位，暂不加入规则。
- `pgdt.ugdtimg.com` 有腾讯素材请求，未被全局规则覆盖；不能仅凭同一抓包确认它属于豆瓣信息流，且只拦素材无法移除容器，因此不新增。`api-access.pangolin-sdk-toutiao-b.com` 是本次唯一新增的高置信获取域名；全局规则 `modules/my-rules.sgmodule` 不重复包含这些规则。
- 覆盖核对：本次列出的六个域名此前都未被 `modules/my-rules.sgmodule` 覆盖；`api-access.pangolin-sdk-toutiao-b.com` 现只新增在豆瓣 Module。`www.pangolin-dsp-toutiao.com`、`iad.g.163.com`、两个网易素材 host 和 `pgdt.ugdtimg.com` 仍不拦截。已在豆瓣 Module 的 `mi.gdt.qq.com`、原有两个 Pangolin SDK host 没有重复添加。
- `img9.doubanio.com` 有 1 条 `/view/dale-online/dale_ad/public/` 素材请求，也承载多条正常头像、帖子图、影人图和海报请求。本次不把它加入 MITM：即使精确拒绝广告路径，也需要解密整个共享主机，而且只会屏蔽素材，不会移除卡片。

`frodo.douban.com` 禁止加入 MITM；也不为追踪 `/count/`、`/stock/` 或 `erebor` 证书错误而新增 MITM。当前没有证据支持编写信息流响应脚本。真机复测时重点观察搜索与影视详情广告是否受穿山甲 `-b.com` 新规则影响、卡片及留白变化、正常搜索和影视内容是否正常；同时记录“不感兴趣”后的新请求，并确认其是否到达可解密 host。若无效果，保留稳定开屏能力并回退新增域名规则即可。
