# 智行火车票去广告

独立模块：[智行火车票 App 去广告](../modules/zhixing-ad-filter.sgmodule)。分析依据为仓库外的 `192.168.1.100_11-29-2026-14-24-52.har`；HAR、Cookie、身份信息、乘车人及订单数据不进入仓库。

## 已启用规则

模块只对 `https://m.ctrip.com/restapi/soa2/13916/json/tripAds` 的 POST 响应运行脚本，并只将精确主机 `m.ctrip.com` 加入 MITM。脚本检查 `ResponseStatus.Ack === "Success"`、`code === 200`、`message === "SUCCESS"` 和 `seats` 数组类型，然后只将非空 `seats` 清空；其他响应字段原样保留。空 `seats`、异常 JSON、状态或结构不匹配时原样放行。

HAR 的 6 次 `tripAds` 请求都成功解密并返回业务成功：1 次返回空 seats；1 次返回含 `NEWSPLASH_FULL` 素材的开屏广告；另 4 次共返回 24 条 `IMAGE_COMMON` 横幅广告。实际清空整个 `seats` 数组，因此不依赖广告位 ID 或 creative ID，也能处理单条和多条广告。第一次无广告响应证明服务端空数组是已使用的响应结构，因此脚本不构造新响应。

该接口位于携程共享域名 `m.ctrip.com`。HAR 中请求体带有智行 App 标识，但当前 Module 的响应脚本按 URL 匹配；本项目未验证 Shadowrocket 的 HTTP 响应脚本可可靠取得原始请求体并以 `app.bundle` 作为安全隔离条件，因此不使用未经验证的 `$request.body` 等接口。使用同一 URL 的其他 App 可能也会收到空 seats。请将这点纳入真机验证；如其他携程系 App 业务异常，停用本模块。

HAR 中 `ma-adx.ctrip.com`、`a.gdt.qq.com`、`ad.12306.cn`、`analytics.oceanengine.com`、`market.suanya.com`、`dig.bdurl.net` 仅观察到 CONNECT，未得到广告请求路径或响应正文，不能据此判断其为本次广告分发源，所以第一版不添加域名拦截。`GetConfigInfo` 中的抢票文案配置保持原样；UBT、登录、风控、支付及推送接口均不处理。素材 CDN 也不拦截。

## 测试与真机验证

离线测试使用脱敏合成样本，覆盖真实空 seats、开屏广告、6 条横幅、多 seat、业务状态及结构错误、JSON 失败、非目标 URL，以及非目标响应字段保留。通过只代表逻辑与样本结构符合，不代表真机已去除广告。

导入后多次冷启动并测试热启动，观察开屏广告、横幅广告、空白占位和启动等待；同时验证车次搜索、余票查询、预订、订单、12306 登录授权、支付、退改签及图片资源。注意观察其他携程或铁友类 App 是否调用同一路径。若出现购票或证书异常，立即停用模块并移除 `m.ctrip.com` MITM 后复测。
