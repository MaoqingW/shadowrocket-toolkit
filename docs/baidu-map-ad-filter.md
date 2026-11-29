# 百度地图去广告

独立模块：[百度地图 App 去广告](../modules/baidu-map-ad-filter.sgmodule)。本说明基于 `192.168.1.100_11-29-2026-13-42-04.har` 的结构分析；HAR 保留在仓库外，样本和测试仅使用虚构字段。

## 已确认并处理

- `afd.baidu.com/afd/entry` 的 `action=query/update` 成功响应中，开屏广告位于 `res.ad[]`。脚本检查成功码、广告条目及序列化素材结构后仅清空该数组，保留 `res.splash` 和排期字符串。
- `ecom.map.baidu.com/ad-ops/afd/entry` 的成功响应中，广告位于 `result.ad_info[]`，其中包括 `kaiping_ad`。脚本校验策略和广告条目结构后清空广告数组，完整保留 `result.policy`；展示次数、间隔、摇一摇等策略值不作猜测性修改。
- `afdconf.baidu.com/afd/platform` 明确返回字符串开关 `nad_splash_query_enable="1"`。脚本只将该值改为字符串 `"0"`，保留超时及其他配置。此改写是否能减少平台查询并去除启动广告，需要真机确认。
- `newclient.map.baidu.com/feed/govui/rich_content` 的成功响应中，9 个内容条目之一明确标记为 `feed_fengchao_ad_card`。仅移除此类型，保留分页元数据和其他内容。
- `newclient.map.baidu.com/client/phpui2/?qt=ads` 返回一个 `user_home_activity_banner_new` 和 12 个 `user_home_icon`。脚本只移除唯一的活动 Banner，保留全部 12 个可操作入口及其序列化 `data`。
- 三个第三方专用广告域名通过无需 MITM 的 `DOMAIN,REJECT` 拦截：`sdk.adx.adwangmai.com`（广告 SDK 请求）、`sdk.1rtb.net`（`/sdk/req_ad` 请求；本次响应为 204，不代表获得广告）、`adx-micro.statisticslinks.com`（`/http_bid` 返回成功竞价结果及素材字段）。域名规则对设备上所有 App 生效。广告网麦域名也承载同一广告 SDK 的配置请求，域名级规则无法仅拦截其中的广告请求。

所有响应脚本限定目标主机和路径；数据结构、成功状态或类型不匹配、JSON 解析失败时均原样放行。MITM 仅追加 `afd.baidu.com`、`ecom.map.baidu.com`、`afdconf.baidu.com`、`newclient.map.baidu.com`，未加入宽泛的百度域名、`bcebos.com` 或地图资源 CDN。

## 暂不处理

- `newclient.map.baidu.com/feed-server/nearby/ads` 本次返回 `errno=401` 和空数据，没有可供过滤的广告；附近其他接口存在正常推荐、商家和个人中心数据，未发现足以支持删除的明确广告标记。
- 不逐项删除 12 个个人中心功能入口；它们虽然有营销属性，但均为可操作入口，删除会改变正常功能。
- `ecom.map.baidu.com/ad-ops/afd/material_async` 只返回请求 ID，不能确认其为素材响应。
- `afd/platform` 保留查询超时等配置；不拦截纯配置、统计、设备信息及用途未确认的 SDK 域名。摇一摇开屏数据随 `ad_info` 清空，策略开关本身保持不变。

## 离线测试与真机验证

脱敏模拟样本覆盖正常改写、已有空列表、错误码、无效 JSON、字段类型变化、错误 URL 和非目标内容。另将两个脚本直接用于 HAR 中的目标响应：AFD 4 条、Ecom 2 条、平台配置 2 条、个人中心 2 条、附近信息流 2 条均可解析；其中 10 条产生改写，2 条原本没有可清除广告而保持原样。此结果只验证脚本与抓包响应结构兼容，不代表真机去广告效果。

首次启用后逐项验证冷启动和热启动开屏、摇一摇广告、首页显示、地图缩放与定位、地点搜索、路线规划及语音导航、附近推荐和个人中心；同时观察广告卡片是否完整消失、是否留白或增加等待，以及普通图标入口是否可用。若出现业务异常，先关闭本模块复测；如仍需定位，依次关闭附近信息流和个人中心脚本，再关闭开屏脚本，最后检查三条全局域名拒绝规则是否影响其他 App。
