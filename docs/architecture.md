# AIZZZ 技术架构

[产品范围](product.md) · [交互规范](design.md) · [路线图](roadmap.md)

首版在构建时生成目录、详情和归档 HTML。浏览器直接读取静态文件，访客不用等待平台探测或访问 GitHub 才能看到内容。

## 技术选择

| 部分 | 选择 | 解决的问题 |
| --- | --- | --- |
| 页面 | Astro 7，静态输出 | 共享布局、按稳定标识生成详情路由。首页和详情的主要链接无需浏览器脚本即可使用 |
| 交互 | TypeScript，原生表单、DOM 和 URL API | 搜索、筛选、排序和视图切换共用一份状态。首次打开、后退和分享链接恢复相同条件 |
| 样式 | Astro 组件样式、CSS 自定义属性、Grid 与 Flexbox | 统一间距、色彩和焦点样式，复用深浅色主题变量。首版不引入整套 UI 组件库 |
| 平台资料 | 每个平台一个 JSON 文件，Astro 内容集合及 Zod 校验 | 提交资料只需编辑一份文件。错误应在合并前指向具体文件和字段 |
| 构建与检测 | Node.js 24 LTS、npm、systemd | 网站构建与定时检测独立运行。常规校验不访问平台官网。单独启动[手动检测工作流](../.github/workflows/monitor.yml)会访问清单内的官网，并把更新后的历史保存为工作流产物 |
| 发布 | Cloudflare Workers Static Assets | [按需启用自动发布](deployment.md)。GitHub Actions 验证后向独立部署任务传递同一份 `dist/`，Wrangler 只发布静态文件，无需请求处理脚本 |

## 资料怎样到达用户

[批量收录工具](listing.md)将 GitHub 申请或主动发现的官网转为本地待审记录。申请内容只作为线索，工具不请求外部平台链接。资料与官网检测条件分别审核，只有审核过的官网可进入新记录。未来接口的意愿留在申请中，不写入当前检测配置。签名清单仍只支持官网。

管理工具默认不向 GitHub 写入。官网批准绑定到完整根地址。待审草稿保留标题、正文及评论的摘要，私有审核证据由维护者按平台 ID 单独留档。申请或评论发生变化、存在重开记录时，暂停自动处理并人工复核。

合并和部署分离。验收工具以本地发布版本为准，对照全量公开目录，检查固定的北京直连与 Cloudflare 两条线路是否都覆盖完整批准清单。仅对本批追加核对详情页、观测时效及各线路对应批次的历史。已关闭申请不会重新打开，缺测时等待正常排期。

1. 在 `data/platforms/<id>.json` 维护平台资料。文件名作为稳定标识，详情地址为 `/platform/<id>/`，迁址或归档均保留。归档详情继续生成静态页面，保留在站点地图中，允许索引。对外链接只接受明确允许的网页协议。合并前检查重复域名、历史别名冲突和来源。已核实仍由平台使用的跳转域名记入 `redirectHosts`，只供搜索和查重，不生成访问链接。已经停用或易主的域名归入 `former`。提供无需本地构建的 Issue 入口。
2. 独立节点只对批准清单运行。程序对照清单摘要、节点 ID 和入口地址，按北京时间保留近 30 天的记录和最后成功时间。每轮先上传各入口的版本化历史，再更新 R2 的公开摘要。可用另一份任务调用 Cloudflare Worker 观测同一组官网，两条线路各用独立路径与历史。Worker 不接触 R2 密钥。共用调度机停机时，两条线路都将停更。详见[监控说明](monitoring.md)。
3. Astro 构建目录、详情和归档时只读取公开资料，忽略本地检测历史。发布网站与更新观测分开进行。构建、PR 和访客浏览均不会访问平台。
4. HTML 提供完整资料和官网入口。脚本按构建时配置读取摘要，核对节点、入口和时间，按需读取对应批次的历史。人工提示优先，缺测不推断故障。禁用脚本时不加载自动检测数据。

### 发布边界

主站支持软件标签发布和手动[目录发布](deployment.md#独立发布目录)。两者都从同一份提交构建、测试、部署静态文件。目录发布前以实际在线的主站提交核对累积差异，日常资料更新无需升级包版本。页面可见的资料以已部署产物为准。

检测 Worker 用自身配置提供签名清单，R2 保存公开观测。主站提交、检测 Worker 部署、[节点程序](monitoring.md#节点程序升级)、清单修订号和观测批次分别追溯。新增或迁址要核对线上资料和批准清单，随后检查两条线路各自采用的目标。

## 搜索与分享

[`astro.config.mjs`](../astro.config.mjs) 的 `site` 指定正式站点 `https://aizzz.dev`。本地构建同样生成指向正式站的绝对地址，不会向搜索引擎提交网址。独立部署前需改为自己的主域名并替换品牌资源。

- [页面布局](../src/layouts/Site.astro)在静态 HTML 中写入标题、描述、规范链接、Open Graph 和大图分享卡片。首页另有 `WebSite` 结构化数据。分享图使用 1200 × 630 的 [PNG 文件](../public/social-preview.png)。规范地址只使用页面路径，不包含搜索词、分页、表单参数或片段。
- [站点地图](../src/pages/sitemap.xml.ts)合并[可索引的固定页面](../src/lib/site.ts)与全部平台的永久详情地址。新增固定页面时需决定是否列入。归档详情保留原路径，说明归档日期和原因。检测时间和来源核对日期均不作为 `lastmod`。
- [robots.txt](../src/pages/robots.txt.ts) 指明站点地图位置。提交、纠错和 404 页面通过 `noindex` 排除，不在 robots.txt 中禁止抓取，以便爬虫读取指令。部署时另行检查未知路径确实返回 HTTP 404。
- 详情页的 `WebPage` 标记使用公开名称、简介、官网和来源。归档只保留文字信息和本站链接。JSON-LD 序列化时转义小于号，防止平台文案提前结束脚本。
- [平台目录](../src/pages/platforms.json.ts)与 [llms.txt](../src/pages/llms.txt.ts) 由同一次静态构建生成。前者按稳定标识排序，顺序没有推荐含义。两者只提供已配置的公开观测地址，不读取节点历史、生成时效性结论或触发检测。

### 读取公开目录

`/platforms.json` 版本为 1。按 `platforms[].id` 关联永久链接 `detail`。`listed` 为首次收录日，`verified` 为人工核对日，`former` 保留历史域名、日期和原因。已归档记录保留 `domain` 和 `archive`，不输出官网、来源或资源网址。引用时遵守[数据许可](licensing.md)。

分别读取 `observations.primary`、`observations.comparison` 指向的摘要，值为 `null` 时该线路未配置。按 `entries[].id`、`kind=homepage` 和 `url=homepage` 同时匹配。查看 `last.at`（Unix 毫秒）、`state` 和可选的 `success`。来源或时间不符、结果缺失时保留未知，满 12 小时按过期处理。按[读取器](../src/lib/feed.ts)核对同批历史，不能把旧域名的样本套到新地址上。

## 站点访问统计与隐私

正式站由 Cloudflare 自动加载 [Web Analytics](deployment.md#访问统计)，覆盖收录、纠错和 404 页。仓库保留手动加载方式，启用前应关闭自动注入。手动模式只在正式域名的可索引页加载脚本，关闭 [SPA 跟踪](https://developers.cloudflare.com/web-analytics/get-started/web-analytics-spa/)。统计不可用时目录、搜索和详情照常工作。

- 统计范围见[产品需求](product.md)。Cloudflare 提供[来源与设备等维度](https://developers.cloudflare.com/web-analytics/data-metrics/dimensions/)，[页面性能数据](https://developers.cloudflare.com/web-analytics/data-metrics/core-web-vitals/)可能包含页面路径、元素选择器和资源 URL。
- [官方 FAQ](https://developers.cloudflare.com/web-analytics/faq/)说明目前不记录查询字符串。搜索词保存在 URL 片段中，不能拼进路径、页面标题、元素标识或统计事件。不要在分享链接里带入表单内容。该说明只适用于 Web Analytics，不能据此断言其他日志的行为。
- 接入前用测试词检查统计请求的地址、请求头和载荷。覆盖直接访问、搜索、切换视图、打开详情、返回及表单输入。发现搜索词或表单内容外传时暂不启用并排查。网站的访问统计不得进入平台状态、排序与推荐逻辑。

## 贡献与维护

- 数据贡献者只需要提供名称、官网、事实描述和公开来源。由维护者分配 ID、审核域名并确认收录时间。平台状态不由提交者填写。
- 页面和自动化使用同一套状态判定规则，避免列表、详情和归档分别推断状态。测试覆盖受限访问、缺测、连续异常、恢复和人工归档。
- 样式与页面组件分开验证。移动端、键盘、深浅色和弱网都走一遍查找与返回流程。
- 首版无需 Vue、React、客户端路由器或数据库。如果后续出现跨组件复杂状态，可只给对应区域接入交互框架。只有需要按用户读写的功能才引入服务端接口。

## 构建依赖维护

当前 SVGO 4.1.0 依赖的 css-what 7 命中 npm 审计告警。通过 package.json 的 overrides 将该构建链限定到 css-what 8.1.0。升级 Astro 或 SVGO 后复查上游声明并尽早移除覆盖。调整后重新执行 npm ci、npm audit、静态构建和浏览器测试，并确认 SVG 样式处理结果。

## 参考

[Astro 内容集合](https://docs.astro.build/en/guides/content-collections/) · [页面脚本](https://docs.astro.build/en/guides/client-side-scripts/) · [Node.js 支持周期](https://nodejs.org/en/about/previous-releases) · [Cloudflare 静态 Astro 部署](https://developers.cloudflare.com/workers/framework-guides/web-apps/astro/#if-you-have-a-static-site)
