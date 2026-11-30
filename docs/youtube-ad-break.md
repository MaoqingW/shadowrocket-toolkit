# YouTube 新版中插广告：协议研究与独立实验

日期：2026-11-30。用户已确认第一阶段首页广告在 iPhone 消失，视频仍出现中插广告。本轮只研究/试验精确 `player/ad_break`，保持稳定 Module、browse/player/get_watch 过滤函数不变。

**结论：已确认两条广告配置分支，可以有结构依据地剥离；尚不能证明剥离后的响应等价于官方合法无广告响应。因此只提供显式启用的独立实验补充模块，不加入稳定 Module。尚未真机验证中插效果，不推广到前贴片。**

## HAR 复核与广告播放关联

原始 HAR 留在仓库外：`192.168.201.199_11-30-2026-17-01-11.har`。统计为 220 条，HTTP 200=150、204=51、304=7、302=2、999=10。四条精确 POST `/youtubei/v1/player/ad_break` 均为 200 和 `application/x-protobuf`。请求 `postData.text` 为 Base64（未单列 encoding），响应 `content.encoding=base64`；均按二进制而非 JSON 解读。

| entry（从 0 开始） |  字节数 | 根字段结构                             | 观测                                         |
| ------------------ | ------: | -------------------------------------- | -------------------------------------------- |
| 17                 | 502,152 | 1=5045、2=252501、5=0、8=34、10=244557 | 包含 X Business、曝光/点击数据及广告媒体配置 |
| 24                 |   5,213 | 1=5105、2=65、5=1、8=34，无 10         | 无明显广告；保留一个 6 字节空 renderer 标志  |
| 27                 | 412,998 | 1=5045、2=171966、5=0、8=34、10=235938 | 另一份广告配置                               |
| 30                 |   5,146 | 1=5105、5=1、8=34，无 2/10             | 无明显广告                                   |

表中 length-delimited 数值为 payload 长度，字段 5 为 Varint 值，不是字节数。

本地从 entry 17 slot 内嵌 Player 的 `videoDetails` 提取候选广告视频标识，仅在内存中比较，确认其中一个同时出现在 `/api/stats/playback`、`/api/stats/ads`、`/api/stats/watchtime` 请求中；广告标识也存在于 entry 18 的 next 响应。由此支持 ad_break 配置与实际播放的关联，**不能仅因 next 含相同广告标识就认定其是播放配置来源**。两条 placement 和一个 slot 不等于实际播放两次广告。

用户观测的正常视频约 811 秒暂停、广告播放后恢复，与首次请求字段 3=811406 的毫秒位置解释一致；仍不把未经确认的字段语义写成正式协议。视频签名、落地页参数、实际视频 ID 和会话值均未写入仓库或验证报告。

## 社区定义及字段语义的证据等级

核对 [Maasea 固定源码](https://github.com/Maasea/sgmodule/blob/65075cdb388fc5e3094afd7e7314c67b243f3525/Script/Youtube/youtube.response.js)，当前 upstream tree SHA 仍为该提交。

- `youtube.response.player.AdPlacement` 中 `84813246=adPlacementRenderer`，支持 root2 是广告位数据分支的解释。
- `youtube.response.player.AdSlot` 中 `424701016=render`，支持 root10 包含广告 slot 的解释。
- 上游没有本端点的 AdBreakResponse 定义；它对上述 renderer 的内部定义也不完整。不能据此直接套用 Player 的根字段 7/68。
- [Maasea #110](https://github.com/Maasea/sgmodule/issues/110) 仍指出精确匹配遗漏及需单独解析，核查时无评论补充正式状态语义。没有找到可依赖的字段 5 或 `1→27` 无广告状态构造依据。
- [PoomSmart/YouTubeHeader](https://github.com/PoomSmart/YouTubeHeader) 的公开头文件未提供本任务需要的完整 ad_break 描述符。[原作者请求逆向记录](https://crifan.github.io/ios_re_protobuf_reverse/website/protobuf_re/youtube/normal_ios/ytiadbreakrequest.html) 有 breakPositionMs 等历史属性，但不证明当前字段编号映射。

仅复用第一阶段已有的 Apache-2.0 协议映射与 protobuf-ts Reader/Writer，新增部分依据本地结构观测独立实现，无新增依赖；既有许可证仍适用。

| 字段/路径               | 研究结论                                                                                                                      | 本轮处理                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 根 1                    | 与 ResponseContext 的 service tracking 结构一致，含未知控制数据                                                               | 全字段原始字节保留                                                  |
| `1→27→1`                | 两个小响应存在 55 字节结构化对象；entry24 的内容逐字节出现在 entry27 请求 `1→5→33→1` 中，证实后续状态传递。正式消息名称未确认 | 不复制其他响应，不合成、不删除                                      |
| 根 2→84813246           | 广告位 renderer；含位置信息、状态、metadata、重复对象                                                                         | 保留外壳、metadata 和未知字段                                       |
| `2→84813246→2→61554017` | 两个广告响应各有两条；内部包含 `13→106875026` endpoint 和 14 的不透明播放器载荷                                               | 只有与同响应已确认 slot 同时存在且结构符合时，删除整条重复字段2对象 |
| `2→84813246→2→84818269` | entry24 中为空 payload，整体 descriptor 为6字节；仅能称为“无明显广告样本中的空 renderer”                                      | 原样保留；不插入其他响应，不假定正式语义                            |
| 根 5                    | 本次 0 与广告响应、1 与小响应相关；尚不清楚是 no-fill、查询状态、重试或其他枚举                                               | 原值及 Varint 编码保留，绝不从0改1                                  |
| 根 8                    | 四份长度相同但数据各不相同，含本次未知运行控制信息                                                                            | 全字段原始字节保留，不把等长误当可复制                              |
| 根 10→424701016         | 已知广告 slot，含媒体、广告播放器、曝光/交互及关联元数据                                                                      | 删除已确认 slot；若其外壳有未知兄弟则保留，否则移除空的根10外壳     |

最新用户反馈：启用中插实验后暂未再次观察到中插，仍未确认完全解决；播放器底部展示与前贴片继续存在。新增独立展示分支见[任务A](youtube-display-ad.md)，Onesie只读研究见[任务B](youtube-onesie-research.md)。

## 实验过滤方案（既有视频中插分支）

共用 `src/youtube/response.js` 的 `fields`、`at`、`rewrite`、ASCII 检查及大小/扫描预算，增加独立 `adBreakExperiment`。原有 browse 相关布局表、路径、判定与保留字节代码均保持原样。

只有精确 POST、200、Protobuf、4 MiB 内二进制响应才可能进入。还必须满足：

1. 脚本参数精确等于 `adBreakExperiment=strip-config`，其他参数或缺少参数一律放行。
2. 根 1/5/8 具有单一且符合预期的 wire 类型，根5当前值为0；根2、10各一个。未知或重复必需字段不强行处理。
3. slot 中存在 `424701016`，其已确认路径
   `2→1→500272857→2→500604390→1→500272857→2→61554017→4→1→1`
   中的叶子是精确 `https://www.youtube.com/pagead/adview` 地址。
4. placement 的待删重复对象只有一个 `61554017` renderer，且包含已观测的 `13→106875026` 和字段14；未知其他 renderer 保留，已知 renderer 结构异常时整响应放行。

确定全部必要结构后，原子性地删除广告对象；只更新受影响祖先长度。上下文、状态、会话、根未知字段、placement metadata、未知重复对象和 slot 外壳未知兄弟均保留原字节及顺序。异常/截断/超预算返回 `{}`，不会返回部分编辑。不依赖 Sponsored 消失作成功判据。

**保留状态0且清空广告对象，与服务器小响应的“状态1+额外控制字段”仍有差异。** 本实验不是已证明合法的 no-ad 协议转换。可能出现等待广告、重复请求、广告错误或继续播放失败；如果客户端需要其他配套状态，单纯剥离可能无效。选择不改状态是为了避免伪造请求关联，但不能据此保证播放安全。

## 稳定模块与实验模块

- `modules/youtube-ad-filter.sgmodule` **字节不变**，仍只匹配 browse、player、get_watch。
- 新增 `modules/youtube-ad-break-experimental.sgmodule`，只匹配精确 `player/ad_break`（不含子路径），显式传实验参数；用于搭配稳定模块，不接管首页。
- 同一生成脚本增加独立分支，未传实验参数时 ad_break 原样放行。传统 player/get_watch 不走新处理器，传实验参数也不改变其原有行为。
- 不修改 next，不涉及媒体协议、googlevideo、initplayback/videoplayback、QUIC、广告统计拦截或分流；MITM 仍只有 `youtubei.googleapis.com`。
- `scripts/youtube/response.js` 已构建为独立文件，手机无需额外依赖。新增测试、独立核验工具及 npm 命令，不保存实际响应二进制。

## 离线验证

| entry | 实验输出字节数 | 删除 placement / slot | 控制状态与会话      |
| ----- | -------------: | --------------------- | ------------------- |
| 17    |          5,155 | 2 / 1                 | 根1、5、8逐字节保留 |
| 24    |          5,213 | 0 / 0                 | 整份逐字节不变      |
| 27    |          5,158 | 2 / 1                 | 根1、5、8逐字节保留 |
| 30    |          5,146 | 0 / 0                 | 整份逐字节不变      |

`tools/verify-youtube-ad-break-har.js` 的 oracle 复用既有**独立审计** wire splitter，而不导入生产解析器/过滤器。独立删除确切对象、重新组包生成期望值，与实际输出全体字节比较；随后重新解析根、上下文、控制及保留的 placement 外壳。不宣称解释了未知不透明 payload 的完整业务语义。

验证还检查：四份响应在无实验参数时不变；每份截断和非法尾部时放行原始字节；状态和未知字段误改会让 oracle 失败。6+1份第一阶段 browse 私有样本再次通过独立核验。全仓库18个测试文件213项通过，含 YouTube 37项；lint、模块校验与构建通过。只读审查未发现明确缺陷。

```bash
npm run build:youtube
npx vitest run tests/youtube-*.test.js
npm run youtube:verify-ad-break-har -- /绝对路径/192.168.201.199_11-30-2026-17-01-11.har
npm run youtube:verify-har -- /绝对路径/192.168.201.199_11-30-2026-14-38-53.har
npm run lint
npm test
npm run validate
```

HAR 核验命令针对本次指定样本基线，打印统计/大小/布尔关联结果，不打印 Cookie、Token、签名、视频ID、会话值、原始异常或正文。fixture 完全合成，不是完整真实二进制的脱敏替代。全仓库 Prettier 仍有无关 `.claude/settings.local.json` 既有格式问题，本轮保持该文件不变。

## 精简实验诊断

每次精确 ad_break 接口调用最多记录一条 `[YTAdBreak]` JSON 摘要；browse/player/get_watch 不记录实验日志。字段严格限于接口命中、参数是否正确、过滤前后字节数、成功删除的 placement/slot 数量、固定结果或放行原因：

```text
[YTAdBreak] {"hit":true,"parameterValid":true,"beforeBytes":502152,"afterBytes":5155,"placementsRemoved":2,"slotsRemoved":1,"reason":"filtered"}
```

示例仅为本次样本统计，不含响应正文。日志不输出完整 URL、查询参数、实际实验参数值、响应头、视频ID、Token、会话标识或异常文本。日志输出失败不影响过滤；任何解析/执行失败均放行并将删除数量记为0。

- `parameterValid=true`：宿主已把预期字符串传给 `$argument`；这是手机端确认参数注入的观测点。
- `reason=filtered`：仅表示已执行候选配置剥离，仍不代表广告实际跳过或正片必然恢复。
- `argument-mismatch`：参数缺失/类型或值不符，未读取正文，字节数为 null。更新实验模块并检查 argument 项，不记录其实际值。
- `status-not-zero`、`missing-ad-branches`、`slot-not-recognized`、`placement-not-recognized`、`display-slot-not-recognized`：相应条件不符合，原样放行。`status-not-zero` 不推断字段5的正式语义。
- `method`、`http-status`、`content-type`、`body-unavailable`、`body-empty`、`body-too-large`：入口或数据不符合处理条件。
- `parse-or-script-error`：解析或脚本异常，原样放行；禁止输出异常原文。读到正文后放行时，afterBytes 等于 beforeBytes；读取前放行则字节数可能为 null。

新日志测试涵盖参数从模块传递、敏感值 canary 不出现在日志、固定字段白名单、放行原因、logger 自身抛错及非实验接口静默。私有 HAR 核验也逐次检查诊断字段与实际输出字节数/对象数量一致。

## 真机实验与回退

[实验 Module Raw URL](https://raw.githubusercontent.com/MaoqingW/shadowrocket-toolkit/refs/heads/main/modules/youtube-ad-break-experimental.sgmodule)

[本版独立脚本](https://raw.githubusercontent.com/MaoqingW/shadowrocket-toolkit/refs/heads/main/scripts/youtube/response.js?v=ad-break-20261130-2)

模块和最新生成脚本应在同一次提交发布到 `main`；只有本地变更时远程脚本不会更新。在 iPhone Shadowrocket「配置 → 模块 → +」导入实验 Module Raw URL，并保留稳定首页模块。实验模块明确传入 `argument=adBreakExperiment=strip-config`；脚本直接比较 `$argument` 字符串，仅完全匹配才进入实验分支。已用从实际模块文件提取的参数完成离线注入测试；真机注入与日志可见性仍通过下面的日志确认。

**刷新脚本缓存：** 已安装实验模块时，更新或重新导入实验模块，确认它的 `script-path` 末尾为 `?v=ad-break-20261130-2`。该下载地址与原来的无参数 URL 不同，用于获取本次新脚本。保存后重启隧道，强制退出并重新打开 YouTube。若命中请求后仍完全没有 `[YTAdBreak]` 日志，检查是否加载到旧脚本；可在实验模块的脚本地址末尾改用新的版本值，如 `?v=ad-break-20261130-2-reload`，保存以触发新的 URL 下载，然后再次复测。不要改稳定模块或通过扩大 MITM/阻断 QUIC解决缓存问题。

1. 保留已成功的稳定模块和旧脚本备份；实验补充模块作为独立开关，首次试用时从关闭状态开始。
2. 确认加载的是本轮构建脚本、显式参数传递正确、精确 ad_break 请求命中；不通过扩大 MITM 或阻断 QUIC 强行制造命中。
3. 同一视频先关闭实验复现广告，再开启实验测试811秒附近及其他中插点；分别测试正常播放至中插、拖动跨中插、连续请求和切换视频。确认正片进度持续增长，而不是黑屏或停在广告位置。
4. 同时观察重试频率、缓冲时长、播放错误与重复广告；确认首页仍正常、冷启动/账户/资料库正常。出现卡住、循环重试或视频失败，立即停用补充模块。
5. 停用 `YouTube 中插广告配置实验`，强制退出并重启 YouTube；必要时重启隧道。稳定首页模块保留。如果仍异常，恢复原脚本版本并复测。
6. 记录 App/iOS/Shadowrocket版本、匹配入口、实验开关、广告/正片恢复结果。新HAR仍本地保存，分享结论使用脱敏统计；不能将离线对象删除描述为真机中插去广告成功。
