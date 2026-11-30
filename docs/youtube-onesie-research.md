# B：Onesie / UMP 与前贴片广告研究

核查日期2026-11-30。本轮交付为**本地只读分析工具与路线评估**。没有添加任何initplayback/videoplayback脚本或CDN MITM；没有解密或删除媒体，也没有外部密钥服务。首页已获用户真机确认；中插仅为“启用实验后暂未再观察到”；新展示分支只有真实HAR离线依据，不能混称全部广告已解决。

当前收尾决定：前贴片暂不实现；本轮发布后停止 Onesie 深入研究及客户端密钥查找，不新增运行规则、不引入外部服务或播放器回退。以下路线评估仅作技术归档，不是继续执行的开发计划。后续根据真实使用问题再决定是否维护。

## 抓包顺序与证据等级

四份用户本地HAR按14-38-53、17-01-11、17-41-35、17-57-55顺序分析。最新142条的状态统计和业务入口见[任务A](youtube-display-ad.md)。本次只读工具还对四份HAR共78份成功UMP响应做framing与无修改round-trip：4、67、1、6份，均逐字节重组一致；这只证明外层framing覆盖，不证明所有控制/媒体或加密业务语义。

前贴片证据重新核查如下：

| 抓包/next entry | root6解码后字节 | 对应广告ID在请求参数中 | 与播放统计关联 | stats/ads广告组              |
| --------------- | --------------: | ---------------------- | -------------- | ---------------------------- |
| 17-41-35 / 20   |           66918 | 是                     | 是             | m_pos0、slot_len2、slot_pos0 |
| 17-41-35 / 21   |           81460 | 是                     | 是             | m_pos0、slot_len2、slot_pos1 |
| 17-57-55 / 32   |           98321 | 是                     | 是             | m_pos0、slot_len2、slot_pos0 |
| 17-57-55 / 33   |          101254 | 是                     | 是             | m_pos0、slot_len2、slot_pos1 |

HAR请求postData.text先Base64解码得到外层Protobuf。next根6中有百分号转义的Base64URL文本，须先URI解码再Base64URL解码，而不是直接按Protobuf读该字符串。四份参数均包含广告视频标识；最新两份也含与initplayback会话及正常播放统计关联的正常视频标识。工具只输出布尔关联，不输出实际ID、参数或观看记录。

两条最新next请求晚于entry109 initplayback发起。initplayback原始响应可找到Trip.com对应广告ID与正常播放标识，Firstrade的ID没有在其**明文字节**中找到。由此：

- 客户端在发next前已有丰富广告参数，不能把next响应直接认定为原始分发入口。
- initplayback是时间顺序和载荷均支持的上游候选，至少包含Trip.com相关明文标识。
- 不能声称两份完整广告配置都已定位在type25，更不能把“没有明文标识”解释成Firstrade不在密文或其他来源中。
- 未修改next请求字段6、未拦截next，也没有重放私人请求。

## Onesie流程及特殊framing

LuanRT的[Onesie示例](https://github.com/LuanRT/googlevideo/blob/5919ac856c999092e45ab500f526c7e0ff15b413/examples/onesie-request/main.ts#L119-L235)展示：将Innertube初始化请求包在OnesieRequest中发送到CDN initplayback，响应可包含播放器业务数据、控制消息以及音视频。Onesie不是传统player根消息，UMP则是其外层分块传输格式。

UMP每帧为 `specialInt(type) + specialInt(length) + payload`，整数不是Protobuf LEB128。根据[Reader](https://github.com/LuanRT/googlevideo/blob/5919ac856c999092e45ab500f526c7e0ff15b413/src/core/UmpReader.ts#L58-L166)与[Writer](https://github.com/LuanRT/googlevideo/blob/5919ac856c999092e45ab500f526c7e0ff15b413/src/core/UmpWriter.ts#L18-L47)：首字节分别小于0x80/0xc0/0xe0/0xf0时使用1/2/3/4字节；否则用5字节，后4字节为uint32LE。工具保留非最短头编码以及未知帧，原始raw切片不做规范化。

最新6份响应：

| entry | 路径          |    字节 | 帧数 | round-trip |
| ----- | ------------- | ------: | ---: | ---------- |
| 109   | initplayback  | 1048907 |  105 | 逐字节相同 |
| 111   | videoplayback |    8421 |   11 | 相同       |
| 112   | videoplayback |    2897 |    6 | 相同       |
| 113   | videoplayback |    2898 |    6 | 相同       |
| 117   | videoplayback |    1101 |    5 | 相同       |
| 118   | videoplayback |    2688 |   16 | 相同       |

entry109分布复核为10×16、11×12、12×5、20×9、21×43、22×7、35×3、42×4、47×3、49×1、51×2。根据[官方项目枚举](https://github.com/LuanRT/googlevideo/blob/5919ac856c999092e45ab500f526c7e0ff15b413/protos/video_streaming/ump_part_id.proto)：10/11/12为Onesie Header/Data/Encrypted Media，20/21/22为Media Header/Media/End，35为NextRequestPolicy、42格式初始化、47播放启动策略、49带宽采样提示、51可选格式。工具只解析有明确schema依据的35/47数值控制信息，隐藏playback_cookie和video_id。

Header/Data关联采用原作者“最近Header→后续Data”的规则，DATA消费后清空。本样本配出12组，其中两组Header.field1=25。另4个Header没有后续DATA，不能因此认定损坏：它们可能是ACK、提示等不带DATA消息。ONESIE_ENCRYPTED_MEDIA独立保留，未误配成类型25的DATA。

本样本Header还出现当前enum未完整列出的11/23/24/26，表明公开定义覆盖有限，工具保留其数值但不猜测含义。媒体关联依赖header ID、视频/格式、段时序及控制状态；[MediaHeader schema](https://github.com/LuanRT/googlevideo/blob/5919ac856c999092e45ab500f526c7e0ff15b413/protos/video_streaming/media_header.proto)没有通用isAd字段。

## 类型25：已看到的是加密信封，不是已解密广告

这里的25是 **ONESIE_HEADER的field1枚举值**，不是UMP帧ID25。[OnesieHeaderType](https://github.com/LuanRT/googlevideo/blob/5919ac856c999092e45ab500f526c7e0ff15b413/protos/video_streaming/onesie_header_type.proto#L4-L16)将其命名为ENCRYPTED_INNERTUBE_RESPONSE_PART。

| Header/Data帧索引（0起） | DATA长度 | field1密文 | field2 HMAC | field3 IV | field4压缩标志 |
| ------------------------ | -------: | ---------: | ----------: | --------: | -------------- |
| 66 / 67                  |   163107 | 163049字节 |      32字节 |    16字节 | 1=GZIP         |
| 103 / 104                |   505396 | 505338字节 |      32字节 |    16字节 | 1=GZIP         |

信封字段结构与[Maasea旧版youtube.ump.js](https://github.com/Maasea/sgmodule/blob/2ead6ff5950d7722c4aa6658998904ef78eee531/Script/Youtube/youtube.ump.js#L2-L6)一致。**valid只代表外壳与长度符合，不代表HMAC校验通过。** 两份都未验证完整性、未解密、未gunzip；不能据此确认内部完整广告配置，也不能把其当作广告媒体帧删除。

旧实现采用成熟cipher/hash：32字节clientKey前16字节AES-128 key、后16字节HMAC key；先验证HMAC-SHA256(ciphertext||IV)，再AES-CTR解密、gzip解压，读取OnesieInnertubeResponse的field4 contents，然后处理内嵌Player/Next，重新gzip、按原IV加密、更新HMAC与UMP长度。该顺序与[googlevideo密码学辅助代码](https://github.com/LuanRT/googlevideo/blob/5919ac856c999092e45ab500f526c7e0ff15b413/examples/onesie-request/utils.ts#L9-L85)吻合，但其主示例处理Header.type0并从header.cryptoParams读取IV/HMAC；**不可直接将type0边界套到type25的DATA信封**。旧Maasea定义了NONE/GZIP/BROTLI枚举，却直接gunzip，不能声称它支持全部算法。

## 客户端密钥与请求flag的实际可见性

根据Maasea当前实际定义，可能的明文clientKey路径为：

```text
responseContext(1)→globalConfigGroup(16)→hotConfigGroup(7)
→mediaHotConfig(138536474)→onesieHotConfig(146311580)
→clientKey(1) / encryptKey(2)
```

initplayback请求中 `[3,5]` 则是encryptedClientKey，并非明文key；同一内部请求中有ciphertext(2)、IV(6)、HMAC(7)。本次entry109请求7894字节，其中encryptedClientKey为53字节、IV16字节、HMAC32字节，有加密请求，无已观察到的unencrypted请求。

四份HAR合计85份可解密youtubei Protobuf响应，在上述已知配置路径中都未找到32字节明文key，也未找到与请求密文key匹配的配置对。**不证明App此前缓存中不存在key，也不证明其他字段没有配置；只是当前采集证据不具备安全解密前提。** 没有把16字节MEDIA_DECRYPTION_KEY误当32字节Onesie客户端key，也没有尝试伪造或绕过完整性校验。

额外线索：[googlevideo TV示例](https://github.com/LuanRT/googlevideo/blob/5919ac856c999092e45ab500f526c7e0ff15b413/examples/onesie-request/main.ts#L119-L156)显式设置 `enableAdPlacementsPreroll:false`（路径3→13）。最新iOS请求没有该位；缺失并不等于已实测的显式false。TVHTML5自建请求、JSON/响应加密开关与iOS原生播放的上下文不同，仓库没有证明它能安全禁用当前iOS前贴片，因此本轮不强行写0。

## 社区来源、历史与兼容性

| 来源                                   | 固定提交/最近提交日期                                            | 核查与许可证                                                                              |
| -------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| LuanRT/googlevideo                     | 5919ac856c999092e45ab500f526c7e0ff15b413；2026-11-30（北京时间） | Reader/Writer、Onesie示例与proto；MIT，完整许可保存到licenses/LuanRT-googlevideo-MIT.txt  |
| Maasea/sgmodule当前                    | 65075cdb388fc5e3094afd7e7314c67b243f3525；2026-07-19             | request/response/Module；Apache-2.0，既有许可证保留                                       |
| Maasea历史本地UMP                      | 2ead6ff5950d7722c4aa6658998904ef78eee531                         | 四入口含response.init与本地UMP；另带noble-ciphers MIT notice；本轮没有引入其cipher bundle |
| macong0420/quantumultx-youtube-adblock | fab364805411b530e06a7e417efd3e8c61acd427；2026-07-27             | 原创部分MIT，镜像脚本Apache-2.0；与Maasea同源，不能算独立有效性证明                       |

Maasea在[acfc867](https://github.com/Maasea/sgmodule/commit/acfc867c2d1bf125ddf4f287bf128317baf28b0e)（2026-07-12）删除本地UMP入口并转用Worker流；当前[请求源码](https://github.com/Maasea/sgmodule/blob/65075cdb388fc5e3094afd7e7314c67b243f3525/Script/Youtube/youtube.request.js)在key匹配时把plaintext clientKey及完整target URL交给外部Worker，不匹配时尝试空响应促传统player回退。[macong第三方说明](https://github.com/macong0420/quantumultx-youtube-adblock/blob/fab364805411b530e06a7e417efd3e8c61acd427/THIRD_PARTY_NOTICES.md)明确其镜像来源；不会主动发Cookie的自述不能扩大成目标URL/签名无隐私风险。本轮不调用该服务。

[Issue110](https://github.com/Maasea/sgmodule/issues/110)仅证明精确pattern漏ad_break、需独立结构处理；[Issue111](https://github.com/Maasea/sgmodule/issues/111)报告Shadowrocket连续播放异常、多入口整组回退后恢复。两者核查时open、0评论；111不是单一根因证明，也不是维护者对当前设备的兼容承诺。

旧bundle主要适配Surge/Loon/QuanX；与Shadowrocket的body/存储接口相似只能作为适配线索。旧本地流程需要完整缓冲、额外输出buffer、解密/解压/Protobuf/重压缩，不能当成端到端流式。googlevideo Reader支持分块feed，不代表Shadowrocket的HTTP重写支持流式媒体修改。当前4MiB业务脚本限制不是Shadowrocket官方内存上限，媒体MITM还会扩大解密成本；需要单独真机测峰值内存、启动延迟、拖动、画质切换和自动下一部，不能从桌面1MiB样本推断稳定。

## 三条路线的比较与建议

| 路线                     | 可行性/证据                                                           | 开发/维护成本                                       | SR兼容、隐私与播放风险                                                 | 本轮决定                                               |
| ------------------------ | --------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------ |
| 传统player/get_watch回退 | 历史与当前社区有空init响应触发代码；未证实本版iOS必定回退             | 低/中，依赖App回退策略                              | 需CDN解密/拦截；本地可避免外部服务，但可能等待、循环请求、自动播放异常 | 不引入空响应或拒绝；不能用旧社区代码代替实测           |
| 本地Onesie业务数据处理   | 旧公开实现证明不必依赖外部Worker；当前类型25外壳吻合，但缺匹配明文key | 高/高，需要正确HMAC、压缩、schema、重编码及会话保持 | 隐私优于Worker；SR能力、缓冲及内存未验证，需独立实验                   | 仅归档技术条件；本轮不继续获取密钥、验证解密或实现改写 |
| 删除“广告媒体”帧         | 有媒体/时序字段，但无通用广告标志；尚无调度状态闭环                   | 很高/很高                                           | 即使分类正确也可能等帧、黑屏、重试；认证和时间线风险大                 | 不采用，不删任何未知帧或媒体                           |

当前保持前贴片现状，停止进一步密钥查找及路线实验。历史实现与请求位3→13只作为未执行的技术线索归档，不构成当前兼容性结论或启用依据；不复制TV key，不尝试错误key解密，不把type25或媒体type12本身认作广告。

## 工具、测试与运行方式

- `tools/lib/youtube-ump.js`：小型纯framing工具，5个API；默认64MiB、100000帧上限，截断整数/异常长度/非法预算检测。raw/payload为零拷贝视图，不得修改；无修改reassemble按原始头与payload逐字节复制。
- `tools/analyze-youtube-onesie-har.js`：只读HAR汇总，Header/Data、type25外壳、35/47控制数值、next参数及已知配置路径布尔关联。只输出固定路径枚举、索引、类型、数量、大小及安全控制数值；不输出任意原URL路径、ID、Cookie、key、签名或异常原文，不写出帧或媒体。
- `tests/youtube-ump.test.js`：23项，覆盖整数边界/未知帧/非最短编码/视图偏移/损坏与预算。
- `tests/youtube-onesie-analysis.test.js`：合成Header/Data、密文信封、放行、控制消息脱敏、HAR隐私及percent→base64url关联测试。真实HAR始终在仓库外，无完整真实binary fixture。

```bash
npm run youtube:analyze-onesie -- /本地/17-57-55.har
# 可同时提供四份实际完整文件路径，输出按capture索引区分，不输出文件路径
npx vitest run tests/youtube-ump.test.js tests/youtube-onesie-analysis.test.js
```

本工具不属于手机运行时，不增加App脚本依赖，不改变媒体网络流量。代码审查发现任意pathname可能携带隐私，已改固定枚举并补canary测试。生成脚本仍只处理原有业务接口与实验ad_break，用户私人`.claude/settings.local.json`不修改。
