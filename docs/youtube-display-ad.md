# A：播放器底部展示广告过滤

2026-11-30。用户真机反馈：首页广告已消失；开启既有中插实验后暂未再次看到中插，但尚不能确认完全解决；前贴片与底部 Sponsored 面板仍存在。本轮给现有独立实验模块增加展示分支，稳定首页模块保持原样。

## 最新 HAR 复核

`17-57-55.har`（完整文件名按用户提供，原件在仓库外）共142条：200=90、204=33、302=4、304=2、999=13。核心业务含2 browse、2 next、1 ad_break；媒体成功 POST 含1 initplayback与5 videoplayback，均为UMP；无传统player/get_watch。Proxyman此次能解密CDN不代表日常模块需要相同MITM。

entry41为POST `youtubei.googleapis.com/youtubei/v1/player/ad_break`，200、Base64正文、`application/x-protobuf`，280730字节。根结构为：

| 字段 | wire类型/内容                              |
| ---- | ------------------------------------------ |
| 1    | length-delimited，5045字节                 |
| 2    | 不存在                                     |
| 5    | Varint 0                                   |
| 8    | length-delimited，34字节                   |
| 10   | length-delimited，86338字节，包含广告slot  |
| 777  | length-delimited，189297字节，未知数据分支 |

旧处理器需要根2与根10同时存在；因此会以 `missing-ad-branches` 放行本次响应，并非解析失败或共享renderer编号漏删。

## 完整识别路径与删除层级

广告slot为根 `10→424701016`。该编号的AdSlot来源见[Maasea固定定义](https://github.com/Maasea/sgmodule/blob/65075cdb388fc5e3094afd7e7314c67b243f3525/Script/Youtube/youtube.response.js)。本次实际组件前缀P（从slot payload开始）为：

```text
P = 2→1→357104971→2→361256913→1→138681066
H = 2→194605894→1→153515154→172660663
C = 3→49399797→1→50195462→1→153515154→172660663
L = 2→183314536→1
S = 1→168777401→5→403122092→5→1→5→1
A = 1→168777401→5→1176→9→3→325347951→2→169495254→3→1
```

完整路径由 `10→424701016→P` 加后缀构成，且必须在**同一个面板P**内同时满足：

- `H→L` 布局标识为 `engagement_header.eml-fe`。
- `H→S` 文本精确为 `Sponsored`。
- `C→L` 布局标识为 `panel_image_carousel_card_one_button.eml-fe`。
- `C→A` 为精确 `https://www.youtube.com/pagead/adview` 曝光地址（只允许问号参数或结束）。

这些路径来自本次二进制递归核查。分类不依赖NordLayer品牌，也不把49399797、50195462、153515154、172660663等共享renderer单独当广告。两份正常/未知布局、普通文本、伪造跟踪域名均不会触发。

本次能确认它是广告slot中的播放器展示面板；尚不能单凭该结构定义它必然属于“暂停广告”。用户观察到播放正片后出现底部推广，缺少客户端生命周期证据时不扩展到所有暂停/伴随展示类型。

识别成功后删除**完整的424701016 slot对象**，包括展示卡、按钮、素材和其专属曝光/交互元数据；只有外层根10变空才删除根10。根10若有未知兄弟字段则保留并更新长度。不是仅删除图片或Sponsored文本。

根1、5、8保持原字节及顺序；**根777整个原样保留**。777中有多类嵌套对象，但未完成正式schema映射，没有足够证据将其整体视作广告；大体积或无已知广告字符串都不足以证明其语义。手机过滤器不递归扫描777。

## 实现与原有逻辑的隔离

- `src/youtube/response.js` 新增 `displayAdBreakExperiment`，仅在“无根2、有根10”的独立条件下进入，并验证上述整套形态；没有简单放宽旧视频分支。
- 既有两份视频中插的分支和输出不变；状态非0、类型不符、重复必需字段、损坏/截断、未知布局或URL不匹配时放行。
- 继续使用 `adBreakExperiment=strip-config` 显式开关、4MiB限制、50000字段预算、原始切片保留机制及现有不含敏感值诊断。展示成功日志为placementsRemoved=0、slotsRemoved=1、reason=filtered；未知展示结构使用固定原因 `display-slot-not-recognized`。
- `modules/youtube-ad-filter.sgmodule` 字节不变。只更新同一个实验模块的脚本缓存版本为 `?v=ad-break-20261130-2`，路径匹配、参数与MITM仍不变。
- 不改字段5，不造上下文、不引入UMP过滤、外部服务、统计阻断、QUIC或CDN规则。

## 真实数据与回归验证

| 样本      | 原始→输出字节 | 删除placement/slot | 保留结论                 |
| --------- | ------------: | ------------------ | ------------------------ |
| 旧entry17 |   502152→5155 | 2/1                | 与上一实验版输出一致     |
| 旧entry24 |     5213→5213 | 0/0                | 整份逐字节不变           |
| 旧entry27 |   412998→5158 | 2/1                | 与上一实验版输出一致     |
| 旧entry30 |     5146→5146 | 0/0                | 整份逐字节不变           |
| 新entry41 | 280730→194388 | 0/1                | 1/5/8及完整777逐字节不变 |

新样本删除86342字节，等于根10的86338字节payload加原字段头；未知777的189297字节payload未动。独立wire oracle生成预期消息后做全体字节比较，并重新解析已知外壳，不只检查广告字符串。无实验参数时五份响应均放行；截断与非法尾部测试放行。增加合成测试覆盖777任意不透明/重复字段、未知slot兄弟、错误布局和共享renderer反例、不同分支隔离。旧7份browse继续通过独立核验。

```bash
npm run build:youtube
npm run youtube:verify-display-har -- /本地/最新17-57-55.har
npm run youtube:verify-ad-break-har -- /本地/旧17-01-11.har
npm run youtube:verify-har -- /本地/首页14-38-53.har
npx vitest run tests/youtube-*.test.js
npm run lint
npm test
npm run validate
```

实际运行须使用用户提供的完整文件名；工具不包含默认私人绝对路径，不输出原始消息、签名、视频ID或会话值。真实HAR及完整响应未进入仓库，fixture为纯合成。

## 真机验证与回退

本轮新分支尚未在iPhone验证。需要加载本轮生成脚本后才生效；仅更新本地文件不会更新GitHub Raw。发布后更新既有实验模块，确认script-path末尾为`?v=ad-break-20261130-2`；未发布时可导入手机本地最新脚本并调整该实验模块的本地脚本引用。仍沿用[原实验模块安装方式](youtube-ad-break.md#真机实验与回退)。

对照关闭/开启实验，分别测试NordLayer类面板、没有底部广告的正片、中插触发与连续切换，检查面板是否整体消失以及正片/进度/点击/拖动是否正常。日志`filtered`只证明执行剥离，不代表业务响应合法或真机广告已消失。

若等待、黑屏、循环请求或播放失败，立即关闭 `YouTube 中插广告配置实验` 并重启YouTube；稳定首页模块保留。若只希望保留旧中插处理，可将实验脚本回退到本轮前固定提交 `0b4bfd1` 对应版本。前贴片尚未解决，研究结论另见[任务B](youtube-onesie-research.md)。

## 本轮工程检查与文件

全套20个测试文件247项通过，其中YouTube定向71项；lint、构建、两份模块校验、本轮文件格式及`git diff --check`通过。完整format:check仍只因原有`.claude/settings.local.json`格式未通过，该文件哈希不变。对照已发布版本，旧4份ad_break及7份browse输出相同，既有视频分支源码与稳定模块也保持不变。

A修改源码、生成脚本、既有实验模块（只改缓存版本/说明）、合成fixture、ad_break测试及独立HAR核验器；新增本报告和分项计划。B新增framing工具、只读HAR分析CLI、两份工具测试和MIT许可证，详见任务B文件清单。README、原YouTube文档、package.json补充入口和命令；未新增依赖、未修改锁文件。真实HAR、响应、标识和密钥不在改动范围内。本轮收尾将模块、生成脚本、工具、测试、报告及许可证一并发布；以 Raw 地址实际下载内容确认版本。本轮发布后暂时结束 YouTube 专项开发，后续根据真实使用问题决定维护。
