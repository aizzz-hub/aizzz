# 更新日志

这里按软件版本和目录更新批次记录变化。各平台最近 30 天的观测记录可在[官网](https://aizzz.dev/)的详情页查看。

## [v1.0.7](https://github.com/aizzz-hub/aizzz/tree/v1.0.7) · 2026-12-29

- 新增 [小蓝助手 BlueDoAI](https://aizzz.dev/platform/bluedoai/) 和 [老马API](https://aizzz.dev/platform/laomaai/)，收录平台增至 50 家。两家均提供接入文档和平台标识。
- 平台 Logo 可随收录资料一起发布，也可以单独补充、更换或移除，无需升级软件版本。

## [v1.0.6](https://github.com/aizzz-hub/aizzz/tree/v1.0.6) · 2026-12-27

- 48 家平台中，44 家展示图形标识。AnyAIGC、CloseAI、I Code Easy 和硅基流动使用文字头像。标识来源见[许可说明](docs/licensing.md#平台-logo)。
- 卡片、表格、速览和详情统一使用方形标识。横版 Logo 在方框内等比缩放，平台名称保持对齐。图片按需加载，窄屏上的长名称与域名可以换行显示。

## [v1.0.5](https://github.com/aizzz-hub/aizzz/tree/v1.0.5) · 2026-12-27

- 卡片、表格、速览和详情新增 AI/ML API、NanoGPT 和硅基流动的 Logo。没有图片或加载失败时保留文字图标，中文和数字开头的平台更容易区分。
- 页脚新增[禾维 AI · 中转站实测](https://www.hvoyai.com/sites/)，补充第三方测试、广告、费用及密钥风险说明。
- 修复近 30 天历史把开始观测前的空白日期计为缺测的问题。无记录的日期显示“无样本”，缺测按实际记录的次数统计。

## 目录更新 · 2026-12-26

- 新增 [OpenGate](https://aizzz.dev/platform/opengate/)、[词元之河 TokenRiver](https://aizzz.dev/platform/tokenriver/) 和[常在AI](https://aizzz.dev/platform/changzai-ai/)。
- [即刻AI](https://aizzz.dev/platform/magic666/)的官网和模型广场改用 `magic666.top`，仍可搜索原域名 `api.magic666.top` 找到详情。

## [v1.0.4](https://github.com/aizzz-hub/aizzz/tree/v1.0.4) · 2026-12-26

- 维护者可从主分支手动演练或发布目录，日常收录和纠错无需升级软件版本。发布前比对线上提交，避免同时发布未上线的网站改动。
- 检测程序可以单独升级。仅更新检测 Worker 代码时可沿用已验签的清单和原修订号。
- 节点读取清单或上传同一份观测数据遇到瞬时连接错误时，在原时限内最多重试一次。官网和对照检测请求不会重发。
- 对照线路识别多地址连接超时，保留本轮缺测。验收工具列出两线缺少、地址不符和多出的目标。

## [v1.0.3](https://github.com/aizzz-hub/aizzz/tree/v1.0.3) · 2026-12-25

- 新增 [I Code Easy](https://aizzz.dev/platform/icodeeasy/) 和 [Kunavo](https://aizzz.dev/platform/kunavo/)。
- 明确收录范围。提供通用语言模型 API 的第三方平台可兼有多模态能力，纯媒体 API 和没有独立模型 API 的应用暂不收录。
- 首页统计、筛选和异常提示标明官网检测范围。速览与详情区分官网可达性、API 健康检查和实际模型调用。目前只检测官网首页。
- 速览和详情优先显示常用入口与线路状态，首次收录和来源核对日期移至底部。
- 收录和纠错草稿可一键复制正文，仍需在 GitHub 确认发布。
- 收录模板增加申请标签，补充审核、上线及关单说明，方便在 GitHub 查看申请进度。

## [v1.0.2](https://github.com/aizzz-hub/aizzz/tree/v1.0.2) · 2026-12-24

- 新增[北洛API](https://aizzz.dev/platform/beiluo-api/)。
- 提交收录时可区分普通推荐、运营方自荐和授权代表代投。后两者可单独说明未来公开健康检查的范围，留空不影响收录。当前仍只检测官网。
- 新增[批量收录工具](docs/listing.md)，支持从 Issue 或官网生成待审记录、检查重复域名、整理更新日志、预览 PR 和核对上线结果。
- 官网检测批准与具体地址绑定。上线验收核对完整目录和两条线路的检测目标。申请讨论有变化或曾重新打开时，暂停自动处理并交给维护者复核。

## [v1.0.1](https://github.com/aizzz-hub/aizzz/tree/v1.0.1) · 2026-12-24

### 平台目录

- 新增[伍六七API](https://aizzz.dev/platform/vooqi/)和[水果 AI 中转站](https://aizzz.dev/platform/fruit-api/)，收录平台从 40 家增至 42 家。
- 提供[公开目录 JSON](https://aizzz.dev/platforms.json) 和[阅读指引](https://aizzz.dev/llms.txt)，方便按稳定 ID 查找平台详情、资料来源和核对日期。详情页补充结构化数据。

### 官网检测

- 两条检测线路支持[签名清单同步](docs/target-releases.md)。维护者审核并发布新清单后，节点在下一轮检测前拉取并验签。
- 修正新收录平台在首批观测到达前的状态显示。已加载的摘要中没有对应记录时，首页和详情页显示“暂未检测”。

### 收录与隐私

- 在申请页、收录草稿和 GitHub Issue 模板中说明检测线路、频率、公开范围及调整或停止检测的方式。
- 更新[隐私说明](https://aizzz.dev/about/)，说明访问统计覆盖的页面、采集的字段及错误网址可能包含个人信息的风险。

[查看与 v1.0.0 的差异](https://github.com/aizzz-hub/aizzz/compare/v1.0.0...v1.0.1)

## [v1.0.0](https://github.com/aizzz-hub/aizzz/tree/v1.0.0) · 2026-12-21

- 首次开源发布，收录 40 家第三方 AI API 平台。支持按名称、域名和标签搜索，在卡片与表格间切换，并追踪历史域名和迁址记录。
- 提供北京直连和 Cloudflare 两条线路的官网可达性记录。每条线路每 4 小时访问一次官网，详情页展示近 30 天的历史。
- 支持在站内生成收录和纠错草稿，由提交者确认后在 GitHub 发布。
