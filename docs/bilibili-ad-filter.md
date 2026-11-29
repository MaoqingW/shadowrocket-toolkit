# 哔哩哔哩去广告

## 实现范围

独立模块位于 `modules/bilibili-ad-filter.sgmodule`。目前只处理两类社区已公开的接口：

- 开屏：在 Shadowrocket `[Map Local]` 中仅匹配 `app.bilibili.com/x/v2/splash/list`、`show`、`brand/list`、`event/list2` 四条路径，返回 BiliSR 公开的成功空广告响应样本。它能阻止这些端点返回的在线开屏素材，但也会移除官方节日/品牌开屏。已缓存的素材仍可能出现。
- 首页推荐：仅匹配 `app.bilibili.com/x/v2/feed/index`。脚本按已公开的卡片类型和位置标记移除 `cm_v1/cm_v2/cm_double_v9` 广告卡；对 `banner_v8/banner_ipad_v8` 只移除 `type=ad` 或 `ad_inline` 的子项，普通轮播、未知卡片、分页及其他响应字段保留。

开屏响应体来自社区项目而非本次 HAR；首页 JSON 样本是脱敏构造的离线测试数据，字段判定参考公开实现。它们证明本地过滤逻辑，不证明当前 B 站客户端仍请求这些接口或真机效果。

MITM 仅追加 `app.bilibili.com`，并开启 HTTP/2 处理。若该域名证书解密导致 B 站首页、登录或其他请求异常，立即停用模块。`cm.bilibili.com` 统计上报、广告素材 CDN、`api.bilibili.com`、gRPC 域名及其他业务均不拦截。

## 调研依据

- [BiliSR](https://github.com/bkmashiro/BiliSR) v0.3.1 是当前发现的原生 Shadowrocket 专项实现。它使用 Map Local 返回开屏空数据，并对首页推荐进行定点 JSON 过滤；同时提醒开屏在清除数据后仍可能再次出现。本模块只借用其开屏响应样本和接口范围，首页过滤按公开字段独立实现。
- [Biliverse ADBlock](https://github.com/Biliverse/ADBlock) 是 Apache-2.0 项目，维护 JSON 与 gRPC/Protobuf 的不同处理路径。其 Protobuf 过滤依赖协议类型及重编码并需保留未知字段；本次 HAR 未捕获相关 gRPC 广告数据，因此未引入。
- [UserC23/bilibili-ads-loon](https://github.com/UserC23/bilibili-ads-loon) v2 提供较新的 Loon 抓包分析与卡片判定，其 README 明确说明广告卡与普通直播卡都可能含 `ad_info`，不能仅凭该字段删卡；Loon 的 `response-body-json-jq` 语法不直接用于 Shadowrocket。本模块没有复制其脚本。
- [Kelee 插件中心](https://hub.kelee.one/)明确说明其中插件为 Loon 专用。其 B 站插件依赖 Loon 的 MitM-over-HTTP/2，不能直接复制为 Shadowrocket Module。
- [blackmatrix7/ios_rule_script issue #292](https://github.com/blackmatrix7/ios_rule_script/issues/292) 记录了该项目在 2021 年停止 B 站去广告维护的原因之一：广告/动态接口转向 gRPC，既有 JSON 脚本无法处理。

## Shadowrocket 与 gRPC

Shadowrocket 具备 `[Map Local]`、HTTP 响应脚本和二进制响应处理能力；BiliSR 公开模块明确使用 `engine=webview`、`binary-body-mode=1`、HTTP/2 MITM 处理 JSON 与 gRPC。能力存在不代表任意脚本可移植：gRPC 帧、压缩、Protobuf schema 和未知字段保留均需单独实现并验证。

本模块不修改 gRPC/Protobuf，也不解密 `grpc.biliapi.net`。本次 HAR 没有 `app.bilibili.com` 或 `grpc.biliapi.net` 记录，不能确认 B 站当前版本使用的实际分发接口。首页脚本也不覆盖 `feed/index/story`、搜索、动态、评论、直播、番剧或视频详情。

## 验证与回退

离线测试覆盖社区开屏响应体格式、首页混合卡片过滤、普通与未知卡片保留、分页保留、异常结构及非目标 URL 放行。测试数据不来自 HAR，也不含用户信息。

真机验证时先检查 Shadowrocket 是否命中四条 splash 的 Map Local；首页再观察 `feed/index` 是否被脚本处理。分别测试多次冷启动、热启动、刷新分页、普通首页视频、搜索、播放、登录、评论、直播和番剧。如果出现空白启动页、首页失败、登录或视频异常，停用本模块并重连 Shadowrocket。

## 第三方许可

开屏 Map Local 的两份 JSON 模板取自 BiliSR v0.3.1。该项目采用 MIT License，版权声明与许可如下：

```text
MIT License

Copyright (c) 2026 bkmashiro

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
