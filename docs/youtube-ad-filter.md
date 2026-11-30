# YouTube iOS 广告过滤

核查日期：2026-11-30。第一阶段首页过滤已收到用户 iPhone 真机成功反馈，支持 GitHub Raw 安装；传统播放器广告配置已实现，启用中插实验后暂未再观察到中插，尚未确认完全解决；前贴片和播放器底部展示仍有广告。新版 ad_break 的四份真实样本研究与独立实验见[中插协议报告](youtube-ad-break.md)；稳定模块范围保持不变。

本轮[展示广告分支](youtube-display-ad.md)继续使用独立实验模块，[Onesie研究](youtube-onesie-research.md)只提供本地工具与评估，不增加媒体运行规则。

收尾状态：底部展示分支已通过真实 HAR 离线验证、等待真机测试；前贴片缺少匹配客户端密钥，暂不实现。本轮发布后停止 Onesie 深入研究与密钥查找，不新增规则、外部服务或播放器回退，不扩大 MITM、不改媒体链路。

## 参考方案与许可证

- [Maasea/sgmodule](https://github.com/Maasea/sgmodule)：核查固定提交 [`65075cdb388fc5e3094afd7e7314c67b243f3525`](https://github.com/Maasea/sgmodule/commit/65075cdb388fc5e3094afd7e7314c67b243f3525)，YouTube 相关最新提交日期为 2026-07-19。检查了实际 request/response 脚本和内嵌 Protobuf 定义。来源为 Apache-2.0，完整许可位于 [licenses/Maasea-Apache-2.0.txt](licenses/Maasea-Apache-2.0.txt)。本地借鉴字段映射，过滤与保留字节逻辑独立实现；不是整体镜像增强模块。
- [macong0420/quantumultx-youtube-adblock](https://github.com/macong0420/quantumultx-youtube-adblock)：核查提交 `fab364805411b530e06a7e417efd3e8c61acd427`，2026-07-27。检查两份实际脚本；其实现主要封装 Maasea，不能视为另一份独立的去广告有效性证明。仓库自身 MIT，vendored 脚本仍有 Apache 来源声明。本次未复制代码，其 Quantumult X 专属 `bodyBytes`/QUIC 设置不直接移植。
- [protobuf-ts runtime](https://github.com/timostamm/protobuf-ts/tree/v2.11.1/packages/runtime)：固定 `@protobuf-ts/runtime@2.11.1`，仅打包成熟的 BinaryReader/BinaryWriter 及必需依赖，不自写完整 Protobuf 解析器。许可证为 Apache-2.0 AND BSD-3-Clause；生成脚本保留包内 Apache 文本和 Google varint 源文件 BSD 版权/条款。作者 Timo Stamm，varint 部分 Copyright 2008 Google Inc.
- [LuanRT/googlevideo](https://github.com/LuanRT/googlevideo)：研究 UMP/SABR 的传输边界，未引入其运行时。SABR 是服务器控制码率选择的播放机制，UMP 是可携带配置、媒体头、音视频数据和后续请求策略的分块容器；不是一个可按普通 protobuf 根消息重写的媒体文件。项目已提供这类协议的专用处理。

Maasea 的首页判断依赖解码后的 renderer/EML 与 `pagead` 特征及缓存；本地不沿用未知字段编号黑名单、全局文本扫描或 Shorts 布局删除。其 browse 定义覆盖首次加载和普通分页，却不包含本 HAR 的 `32→1→6` 分支。本地补充该实际结构，采用更保守的布局与结构化广告 URL 联合识别。

## 本次 HAR 证据

原件保持在仓库外，文件名 `192.168.201.199_11-30-2026-14-38-53.har`。没有保存或提交响应二进制。复核得到 171 条：200=119、204=27、304=11、302=4、999=10。`youtubei.googleapis.com` 共 20 条，19 条 POST 返回 `application/x-protobuf`，核心业务正文在 HAR 中可解密。未发现此次抓包被明显 pinning 阻断；这不保证其他设备或版本。

请求 `postData.text` 虽没有单独的 encoding 标志，实为 Base64；响应 `content.encoding=base64`。首次请求解码含 `FEwhat_to_watch`，资料库请求含 `FElibrary`；其余分页使用 continuation，不把“请求中没出现主页字符串”误判成非首页。

验证的首页容器路径：

```text
9 → 58173949 → 1 → 58174010 → 4 → 49399797
10 → 49399797
10 → 49399797 → 32 → 1 → 6
```

每个容器的重复字段 `1` 是本次被过滤的外层卡片。其内部 `50195462→1→153515154→172660663` 同时用于普通视频和广告，**这些字段编号不是广告判据**。在共同视频 renderer 下：

- `2→183314536→1` 为布局标识；普通视频样本为 `lockup.eml-fe`。
- 广告有五类已核实布局，对应广告 payload 字段为 `454362329`、`478840678`、`461080918`、`491441836`、`486719342`。具体完整路径见 `src/youtube/response.js` 的 `adLayouts`。
- 只有已知布局匹配对应 payload，且其精确跟踪路径含 `https://www.youtube.com/pagead/adview`，才移除广告 rich item。不会对二进制进行字符串替换。
- 当全部 rich item 都是广告，移除整个重复外层 card，连同广告专属 metadata；混合 section 保留普通 rich item。未知/多 renderer 外壳保守放行。
- `32→1→6` 中剩余的字段 `2` 等控制信息保留，避免为了消除容器而破坏后续加载。

曝光、可见性和点击地址还包括 `/pcs/activeview`、`ddm/trackimp`、`ddm/trackclk`。它们是证据，不另加统计拦截；已有主模块包含 `DOMAIN-SUFFIX,doubleclick.net,REJECT` 等全局广告规则，不重复添加。

## Shadowrocket 二进制兼容边界

| 项目            | 本次采用方式与证据等级                                                                                                                                                                                                                                                                                                                                                                         |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 二进制读取/写回 | `binary-body-mode=1`，读取 `$response.body`，`$done({body: Uint8Array, headers})`；接受 ArrayBuffer、Uint8Array 子视图和合法 byte array。参考[原作者二进制脚本](https://github.com/app2smile/rules/blob/master/js/bilibili-proto.js)使用的非 QX body 分支以及 [Shadowrocket 社区模块配置](https://github.com/llygad/Shadowrocket-modules/blob/main/All.sgmodule)。属于社区兼容依据，未真机确认 |
| 请求正文        | 二进制请求也有社区配置先例，本模块不读取/改写请求，不依赖请求体注入能力                                                                                                                                                                                                                                                                                                                        |
| Protobuf        | Reader/Writer 处理 Varint 和长度编码；只重新编码被修改祖先的长度，保留 tag 和所有未改字段的原始字节、顺序及重复值                                                                                                                                                                                                                                                                              |
| 未知字段        | 非目标路径不递归、不反射解码；保留未知 length-delimited、64/32-bit fixed 及 Varint。超长/非法 Varint 或废弃 group 直接全响应放行                                                                                                                                                                                                                                                               |
| gzip/br         | 只处理宿主已提供的解压 Protobuf。没有在 iOS 上实测解压行为，不把带压缩头等同于 body 仍压缩。实际压缩字节无法作为目标消息解析时放行；不额外打包 gzip/br 库                                                                                                                                                                                                                                      |
| 响应头          | 只有改写成功时去掉 Content-Length、Content-Encoding、ETag、Content-MD5、Digest，保留内容类型等其他头，由宿主重新处理长度；该写回行为仍需手机验证                                                                                                                                                                                                                                               |
| 大响应与资源    | module 与脚本均限制 4 MiB；扫描预算 50,000 字段，timeout=10，engine=webview。超限/异常返回 `{}`，不返回部分改写。宿主硬性内存/超时限制未测，不承诺具体值                                                                                                                                                                                                                                       |
| 运行时          | ES2018 单文件，无 Node、网络、持久存储或外部脚本依赖；不要求 TextEncoder/TextDecoder；构建期只有一个新增协议库依赖                                                                                                                                                                                                                                                                             |

离线 Node VM 已验证二进制类型转换与异常回退，不能代替 Shadowrocket 的真实 bridge、脚本下载/路径、解压、超时与内存测试。JavaScript 执行前的宿主超时也无法由脚本 try/catch 兜底。

## 启用的规则与工程文件

只有一个 [modules/youtube-ad-filter.sgmodule](../modules/youtube-ad-filter.sgmodule)，一个响应脚本；只匹配精确 `youtubei.googleapis.com/youtubei/v1/(browse|player|get_watch)`，只处理 POST。MITM 只追加 `youtubei.googleapis.com`，启用 h2；不添加 Rule/Rewrite，不改变 DIRECT/PROXY，也不修改其他 App 模块。

| 文件                                                     | 用途                                                  |
| -------------------------------------------------------- | ----------------------------------------------------- |
| `src/youtube/response.js`                                | 可维护的广告判定、路径编辑与 Shadowrocket 入口        |
| `scripts/youtube/response.js`                            | esbuild 生成的独立脚本，含依赖许可                    |
| `tools/build-youtube.js`                                 | 构建；`npm run build:youtube`                         |
| `tools/verify-youtube-har.js`                            | 显式本地 HAR 验证；独立 wire oracle，不调用生产解析器 |
| `tests/youtube-ad-filter.test.js`                        | 合成边界与广告结构回归                                |
| `tests/helpers/youtube-fixtures.js`                      | 纯合成消息，非抓包脱敏副本                            |
| `tests/youtube-har-verifier.test.js`                     | 证明独立 oracle 能发现误删未知字段等破坏              |
| `docs/licenses/Maasea-Apache-2.0.txt`                    | 协议映射来源许可                                      |
| `docs/superpowers/plans/2026-11-30-youtube-ad-filter.md` | 实施方案与验证边界                                    |

修改 `package.json`/lock 增加构建依赖和命令，pretest 自动构建；ESLint/Prettier 排除生成文件并支持源文件；README 增加入口。生成脚本无需在手机安装 npm 依赖。

## 离线测试结果

测试数据分三类：本次私有 HAR 为真实数据；仓库 fixture 全为合成；社区仅提供协议定义和代码参考，未把其代码或测试当作本次真机样本。

独立 oracle 从原件定位同时含曝光地址和 Sponsored 的实际广告卡，验证只有一条 rich item 及共同 renderer，再删整张卡片生成预期消息。它不复用生产布局白名单和解析器。输出必须与预期二进制逐字节一致，并独立重新解析所有已知祖先路径。因此验证包括普通卡片、未修改的不透明子消息、未知字段、分页字段以及顺序；没有声称解码所有未知 payload 的完整业务语义。

| HAR entry（从 0 开始） |  原始字节 | 过滤后字节 | 移除整卡 | 保留非广告外层卡 |
| ---------------------- | --------: | ---------: | -------: | ---------------: |
| 35 首次首页            | 2,408,471 |  2,285,553 |        1 |                8 |
| 44 普通分页            |   544,739 |    432,954 |        1 |                5 |
| 45 普通分页            |   322,150 |    207,487 |        1 |                5 |
| 47 资料库              | 1,012,054 |  1,012,054 |        0 |                1 |
| 50 新分页              | 1,153,358 |     17,134 |        1 |                0 |
| 51 普通分页            |   648,870 |    163,472 |        1 |                6 |
| 52 新分页              |   123,457 |     13,424 |        1 |                0 |

50/52 的目标分页容器只含广告卡，因此体积降幅大；页面配置、游标等剩余控制数据均按原字节保留。最大样本超过 2 MiB。一次本地 Node VM 执行加独立核验耗时约 1–6 ms/条，仅为桌面观察，不是 iPhone 性能结果。

合成测试另覆盖混合 section、共享字段号、未知布局/renderer、伪造跟踪域名、重复 renderer、未知字段/重复字段顺序、64-bit 数值、非规范 Varint、损坏/截断与嵌套损坏、压缩字节、非目标接口、错误状态/内容类型、异常 getter、超 4 MiB 与字段预算、无广告放行、头更新以及传统播放器/get_watch 映射。

```bash
npm run build:youtube
npx vitest run tests/youtube-ad-filter.test.js tests/youtube-har-verifier.test.js
npm run youtube:verify-har -- /绝对路径/192.168.201.199_11-30-2026-14-38-53.har
npm run check
```

HAR 验证显式要求本次 7 份 browse 的覆盖，换用其他 HAR 时应调整验证基线；不是通用“任何 HAR 都成功”的命令。报告只输出统计、大小和索引，失败不打印原始异常，避免泄露消息。

## 工程检查结果

本次 16 个测试文件共 195 项通过（其中 YouTube 定向 19 项），lint、现有主模块静态校验和新模块回归校验通过；本次变更文件格式检查及 `git diff --check` 通过。真实 HAR 在最终构建后再次通过上述独立核验。只读审查发现合成 oracle fixture 缺少 Sponsored 标签，已修正并复测。

`npm run check` 的最后一步全仓库格式检查未通过，唯一报错为已被 Git 忽略的本地 `.claude/settings.local.json` 格式；该文件不是本次修改，保持原样。因此不将整条 check 命令报告为通过。远程发布状态以 Git 提交记录和 Raw URL 实际访问结果为准。

## 播放广告、UMP 与尚未解决的范围

第一阶段 HAR 没有 player/next/get_watch 响应。已确认 4 条成功 POST 的 UMP 大小为 1,131,553、320,835、370,915、980,944 字节；其中 370,915 字节一条与广告统计请求通过 cpn 匹配。广告与普通播放都用 googlevideo `/initplayback`，`oad=5500` 不能作为区分条件。

传统配置处理限于社区 Player 根字段 `7=adPlacements`、`68=adSlots`，以及 get_watch 的 `1→2` 内嵌 Player；不改 playability、媒体地址、字幕、播放功能或 tracking，未加入未经当前定义证实的其他广告字段。只能说**代码和合成样本通过**，不保证本次实际视频走过这些接口，更不能保证前贴片/中插广告已去除。

当前 Maasea 请求脚本使用 log_event/config 缓存密钥，initplayback 命中缓存时重定向外部 `init-stream.maasea.workers.dev`，密钥不符时空响应以尝试回退传统 player。macong README 明确说明会发送目标 URL 与客户端密钥。是否仍可回退、压缩/加密结构及播放会话恢复均不能从本 HAR 确认。本地不采用这条处理链；也不按 `oad` 盲目 reject，不对 CDN 启用 MITM，不阻断 QUIC，不实现 UMP 媒体/加密配置改写。

近期公开反馈进一步限制可承诺范围：

- [Maasea #110](https://github.com/Maasea/sgmodule/issues/110)，2026-10-23：用户报告中插广告通过未匹配的 `player/ad_break` 下发。尚无可依赖的本次样本或同结构证据，因此本模块也不匹配该子路径，不把它按 Player 强行解码。
- [Maasea #111](https://github.com/Maasea/sgmodule/issues/111)，2026-11-25：用户报告 Shadowrocket 适配模块在自动下一部时出错，停用 initplayback 请求改写后恢复；多文件回退后恢复的反馈未定位单一根因。这是风险证据，不能据此保证历史版本在本机有效。
- [Maasea README](https://github.com/Maasea/sgmodule) 自身说明基于 Surge 测试，不能将其整体视作 Shadowrocket 官方兼容承诺。

搜索、next 相关推荐、Shorts/reel 未启用过滤；第一阶段无对应样本，新专项 HAR 的 next 有关联广告展示信息，但尚未证明它是播放配置来源，不能直接扩大过滤。社区虽有对应 schema/处理器，当前版本覆盖及误删边界仍待验证。不会默认移除 Shorts、直播、频道或创作者录制的植入推广。

## 远程安装地址与发布检查

[Module Raw URL](https://raw.githubusercontent.com/MaoqingW/shadowrocket-toolkit/refs/heads/main/modules/youtube-ad-filter.sgmodule)

[独立脚本 Raw URL](https://raw.githubusercontent.com/MaoqingW/shadowrocket-toolkit/refs/heads/main/scripts/youtube/response.js)

`script-path` 与项目其他远程模块一致，固定使用 `refs/heads/main`。手机只需导入 Module URL。GitHub Raw 必须能访问；下载失败应检查代理连接和脚本缓存，不扩大解密域名或拦截协议。

维护者发布前执行 `npm ci`、`npm run build:youtube` 和相关检查，把生成脚本与源码、模块、锁文件、许可证一并发布。`@protobuf-ts/runtime@2.11.1` 仅为构建期依赖；生成的 IIFE 已内嵌 Reader/Writer、Apache 文本和 Google varint BSD 声明，不在手机运行时加载 npm、模块导入或外部密钥服务。过滤器源码保持第一阶段版本，远程化不扩大接口、MITM 或广告识别范围。

## 真机试用与快速回退

1. 保留现有可用配置。在 iPhone 上进入 Shadowrocket「配置 → 模块 → +」，粘贴下方 Module Raw URL 导入。模块会自动从同仓库 `main` 分支下载已打包的脚本，无须单独导入本地脚本或安装 npm 依赖。更新时刷新模块并确认脚本下载成功。远程安装要求模块和生成脚本均已提交并推送到 `main`；只有本地修改时，Raw 地址不会随之更新。
2. 开启模块、脚本重写和 MITM，确认 HTTPS 证书已安装并完全信任；确认脚本无加载错误、命中 browse 且能拿到二进制。YouTube 仍需现有代理节点正常连接，模块不配置节点或分流。
3. 冷启动并反复下滑/分页，观察广告卡及空占位、重复加载；同时检查资料库/历史、账户登录状态。对照停用模块时的行为，记录 App/iOS/Shadowrocket 版本。
4. 测视频前贴片、中插、自动下一部及连续手动切换，拖动进度、切换清晰度、投屏，检查黑屏/卡顿/播放失败。即使首页成功，也单独记录视频广告结果。
5. 验证搜索、详情相关推荐和 Shorts 正常，观察耗电/内存/CPU/网络开销；这些区域未承诺去广告。如果请求走 QUIC 未进入脚本，先记录这一事实，不自动添加全局 UDP 拦截。
6. 任何异常先关闭整个 `YouTube 广告过滤` 模块并重启 YouTube；必要时重启隧道。本模块无持久状态或网络分流修改，关闭即可回到既有配置。手机试用结果未完成前，不把离线通过写成实际去广告成功。
