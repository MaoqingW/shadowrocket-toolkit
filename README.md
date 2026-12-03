# shadowrocket-toolkit

个人维护的 Shadowrocket App 优化模块与脚本仓库。继续使用现有 `.conf` 管理节点、分流、DNS、Skip Proxy 和 Always Real IP。这里集中维护一份 `modules/my-rules.sgmodule`，按需加入经过抓包和回归验证的优化。

主模块包含知乎 `commercial_api/` 路径拦截、推荐流及回答流广告过滤，其他 App 暂保留分组注释。推荐流脚本处理 `data` 和 `dataV1` 中的品牌广告及推广回答；回答流脚本仅移除 `/next-render` 的 `data` 中 `type=ad` 的条目。模块已配置 `main` 分支的公开 HTTPS 脚本地址，日常开发和更新统一使用 `main`。详见[知乎广告过滤](docs/zhihu-ad-filter.md)。示范脚本仅处理模拟 JSON，独立于模块。

跨 App 的技术选型、Proxyman 与 ChatGPT、Codex、Shadowrocket 协作流程，以及工程验证原则和技术边界，见[iPhone App 广告过滤工作流](docs/ios-ad-filter-workflow.md)。

## 本地开发

使用 `.nvmrc` 中的 Node.js 22 LTS。安装依赖后可运行整套检查。

```bash
npm ci
npm run check
```

| 命令                                            | 用途                                  |
| ----------------------------------------------- | ------------------------------------- |
| `npm test`                                      | 运行 Vitest，覆盖模拟响应与模块检查   |
| `npm run lint`                                  | 检查 JavaScript                       |
| `npm run format`                                | 写入 Prettier 格式                    |
| `npm run validate`                              | 检查模块的仓库约定和明显问题          |
| `npm run rules:fetch`                           | 下载并缓存 EasyList 与 EasyList China |
| `npm run rules:build`                           | 拉取上游并生成独立 ABP 转换规则       |
| `npm run rules:build -- --source=easylistchina` | 仅构建 EasyList China                 |
| `node tools/abp-rules.js build --offline`       | 使用成功下载的本地缓存离线构建        |

ABP 转换器只发布语义明确的纯域名阻断规则；输出位于 `dist/abp/`，不会自动合并或激活到个人模块。例外、路径、资源类型限制、正则及其他高级选项会保守跳过并记录在 JSON 报告中。详见[ABP 规则转换](docs/abp-rule-conversion.md)。

网易云音乐「领福利」入口和默认选中配置改写已接入主模块，手机效果待验证。支持二进制 EAPI 解密与重新加密，构建、导入与回滚见[测试说明](docs/netease-home-filter.md)。本地改动尚未推送时，远程脚本地址不会更新。

豆瓣 App 开屏响应、已确认的第三方广告域名及豆瓣广告图片路径过滤见[独立模块](modules/douban-ad-filter.sgmodule)。信息流卡片的广告分发仍受 `frodo.douban.com` HTTPS 解密限制，HAR 分析、规则覆盖和真机步骤见[豆瓣去广告说明](docs/douban-ad-filter.md)。原 EasyList China 域名实验见[测试模块](modules/douban-easylistchina-test.sgmodule)。

百度地图的开屏、附近信息流广告卡片及个人中心活动 Banner 过滤见[独立模块](modules/baidu-map-ad-filter.sgmodule)，HAR 证据、处理范围和真机验证事项见[百度地图去广告说明](docs/baidu-map-ad-filter.md)。

养基宝仅改写广告配置接口中的开屏和发现页开关，配置分析与真机检查步骤见[养基宝去广告说明](docs/yangjibao-ad-filter.md)。

智行火车票模块只清空确认成功的 `tripAds` 响应 `seats`，配置及共享域名影响说明见[智行火车票去广告说明](docs/zhixing-ad-filter.md)。

微信模块仅按 `finderad.video.qq.com` 的精确视频路径和 `fad=1` 参数拒绝广告素材，MMTLS 与其他微信流量保持不变，详见[微信最小化广告过滤说明](docs/wechat-ad-filter.md)。

哔哩哔哩模块基于 Shadowrocket 社区方案，精确处理开屏接口及首页推荐广告卡；HAR 未捕获这些分发接口，真机效果仍待验证，详见[哔哩哔哩去广告说明](docs/bilibili-ad-filter.md)。

YouTube 当前功能状态：

| 功能               | 验证状态                                                         |
| ------------------ | ---------------------------------------------------------------- |
| 首页推荐广告       | 已通过 iPhone 真机验证                                           |
| 视频中插广告       | 初步测试未再出现，尚未完全确认                                   |
| 播放器底部展示广告 | 真实 HAR 离线验证通过，等待真机测试                              |
| 视频前贴片广告     | 涉及 Onesie 初始化和内部加密业务数据，当前缺少匹配密钥，暂不实现 |

在 Shadowrocket「配置 → 模块 → +」导入[稳定首页 Module](https://raw.githubusercontent.com/MaoqingW/shadowrocket-toolkit/refs/heads/main/modules/youtube-ad-filter.sgmodule)；中插与底部展示过滤通过[独立实验 Module](https://raw.githubusercontent.com/MaoqingW/shadowrocket-toolkit/refs/heads/main/modules/youtube-ad-break-experimental.sgmodule)启用，保留显式实验参数，脚本缓存版本为 `ad-break-20261130-2`，手机无须额外依赖。稳定模块范围保持不变；不扩大 MITM、不改媒体传输链路、不引入外部服务。

本轮发布后暂时结束 YouTube 专项开发及 Onesie 深入研究，不继续寻找客户端密钥或实施播放器回退。保留[中插报告](docs/youtube-ad-break.md)、[展示广告报告与回退步骤](docs/youtube-display-ad.md)、[Onesie/UMP 只读工具和研究记录](docs/youtube-onesie-research.md)，后续仅根据真实使用中发现的问题决定是否维护。完整安装说明见[YouTube 文档](docs/youtube-ad-filter.md)。

- `modules/` 保存可独立安装的模块。
- `scripts/zhihu/` 和 `fixtures/zhihu/` 保存知乎响应脚本与脱敏样本；`example/` 子目录保存独立模拟示例。
- `tests/` 和 `tools/` 保存测试与静态验证工具。
- `docs/` 保存安装、调试、规则开发和故障排查步骤。

## 新增规则

先用抓包和单变量实验确认请求用途，再选择 Rule、URL Rewrite 或 Script。将已确认的条目放进模块对应配置段，用 App 注释标记归属。涉及 HTTPS 解密时，使用 `hostname = %APPEND% …` 追加必要的精确域名。新增响应脚本时同时提交脱敏样本和回归测试。详见[规则开发](docs/rule-development.md)和[知乎开屏调试指南](docs/debugging-guide.md)。

## 安装、更新与回滚

在 iPhone 上进入 Shadowrocket 的「配置 → 模块」，新建本地模块后粘贴文件内容。可公开下载的版本可通过同一页面的「+」输入 Raw URL 导入。更新前保留可用版本，出现异常先关闭模块，再用旧提交的文件覆盖或重新导入。私有仓库优先走本地导入。详见[开始使用](docs/getting-started.md)。

排查冲突时，从同一个请求的命中规则入手，单次停用一个可疑模块并复测。详见[故障排查](docs/troubleshooting.md)。

## 隐私

抓包原件放在仓库外或被忽略的 `captures/`。提交前检查暂存区，剔除 Cookie、Authorization、Token、密码、账户和设备标识、代理订阅及凭据、证书和私钥、完整 HAR 与私人 `.conf`。样本只保留能复现行为的脱敏字段。静态校验只能识别部分明显凭据，人工检查仍然必要。
