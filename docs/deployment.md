# 主站部署

[项目首页](../README.md) · [发布工作流](../.github/workflows/check.yml) · [静态资源配置](../deploy/site/wrangler.jsonc) · [检测节点](monitoring.md)

Astro 输出到 `dist/`。网站不需要服务端脚本、数据库、R2 绑定或检测凭据。监测节点另行部署，浏览器按需读取公开摘要和历史。更新监测数据无须重建网站。

## 自行构建

运行 `npm run build` 即可生成静态目录。**本地预览和自行托管都可以不接入检测。** 如需接入，请在构建前设置以下公开变量，修改配置后重新构建。

| 构建变量 | 用途 |
| --- | --- |
| `PUBLIC_MONITOR_URL` | 主线路的 HTTPS 摘要地址，路径为 `/nodes/<节点 ID>/status.json`。首页统计、筛选和排序使用这条线路 |
| `PUBLIC_MONITOR_COMPARE_URL` | 可选对照线路，仅用于速览和详情。须同时配置主线路，两个节点 ID 必须不同 |
| `PUBLIC_GITHUB_REPOSITORY` | 公开 GitHub 仓库主页地址，用于显示仓库及新建 Issue 的链接。未设置时，表单仍可生成本地草稿 |

跨域读取摘要和历史时，数据源需要允许你的站点来源。详见[检测节点与网站](monitoring.md#独立节点与网站)。下文介绍本仓库的双线路发布工作流，**发布时两个摘要地址都必填**。

## 发布条件

分支推送和 PR 只运行验证，包括向 `main` 合并 PR。开发新功能或修复问题时，从 `main` 创建功能分支或修复分支，通过 PR 审核后合并回 `main`。

在 `aizzz-hub/aizzz` 启用仓库变量 `DEPLOY_SITE=true` 后，主站共用一套构建和生产部署流程。新建并推送以小写 `v` 开头且消息首行与标签名完全一致的附注标签会发布软件及主站，**包括预发布标签**。移动或删除标签不会启动新部署。目录更新由维护者从受保护的 `main` 手动发起。合并资料、发布主站、批准检测目标和节点取得新样本各自核对。

独立部署请先修改品牌、规范域名、Worker 名称和工作流仓库条件，遵守[品牌与许可约定](licensing.md)。

1. 验证任务按锁文件安装依赖，执行 `npm run verify` 和 `npm run test:e2e`。发布时额外验证 GitHub 收录及纠错入口、两份摘要请求和数据离线时的官网入口。
2. 通过后上传本次 `dist/`，保留一天。部署任务按产物 ID 下载，校验失败即停止。部署工具使用独立锁文件，不重建项目。
3. 生产任务共用 `production-site` 队列。Wrangler 先执行 `--dry-run`。上传前再次核对产物中的 `site-revision.txt` 和远端 `main`，按标签发布时还会核对远端标签。各项都须指向本次验证的提交。Cloudflare 部署消息也记录该提交 SHA。

## 首次配置

1. 在 Cloudflare 准备独立的主站 Worker。配置中的名称为 `aizzz`。首次创建、域名绑定和证书设置由有权限的维护者单独处理，不交给日常流水线。不要给该 Worker 同时启用 Workers Builds 自动部署。仓库配置关闭 `workers.dev` 和版本预览地址，不声明路由。首次部署可以先上传静态文件，之后再单独绑定自定义域名。未绑定域名时，即使工作流成功，也不能通过正式网址访问站点。
2. 在 Settings → Environments 创建 `production`，部署来源选 Selected branches and tags。添加 **Tag** 类型的 `v*`。启用目录发布时仅放行 **Branch** 类型的 `main`，先确认其分支保护与工作流审核。勿放行全部分支。详见 [GitHub 环境规则](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments#deployment-branches-and-tags)。
3. 为 `main` 设置合并前必须通过 `verify` 的保护规则。用标签规则集限制发布标签的创建、更新和删除，只允许受信任的发布者操作。标签指向的提交决定工作流内容，重点审核工作流、发布配置和锁文件的改动。
4. 填好下表的两份公开摘要地址和两项环境机密。使用[仅限目标 Worker 的 Editor 权限](https://developers.cloudflare.com/workers/authorization/workers/)，无需 DNS、路由管理或 R2 写权限。只在部署步骤注入 Cloudflare 凭据，勿写入源码、公开变量、构建产物或日志。
5. 先按下文在本地演练。确认发布目标和反馈入口后，再把 `DEPLOY_SITE` 设为 `true`。修改变量本身不会触发部署。

| 配置位置 | 名称 | 用途 |
| --- | --- | --- |
| 仓库 Actions 变量 | `DEPLOY_SITE` | 默认关闭。准备好后填写 `true` |
| 仓库 Actions 变量 | `PUBLIC_MONITOR_URL` | 主节点摘要，如 `https://data.example.org/nodes/primary/status.json` |
| 仓库 Actions 变量 | `PUBLIC_MONITOR_COMPARE_URL` | 对照摘要，使用另一节点 ID，如 `https://data.example.org/nodes/secondary/status.json` |
| 仓库 Actions 变量 | `PUBLIC_WEB_ANALYTICS_TOKEN` | 可选。留空仅关闭项目手动脚本。只填 Web Analytics 公开站点标识，不得填 API 令牌 |
| production 环境机密 | `CLOUDFLARE_ACCOUNT_ID` | 目标账户 ID |
| production 环境机密 | `CLOUDFLARE_API_TOKEN` | 专用部署令牌 |

双节点发布要求两个 HTTPS 摘要地址都已配置。静态页面中的 `PUBLIC_GITHUB_REPOSITORY` 由工作流根据当前仓库生成。所有 `PUBLIC_` 值对访客可见。上表示例域名仅用于离线演练。

## 发布新版本

准备发布 PR 时，按本批次汇总[更新日志](../CHANGELOG.md)，核对 `package.json`、`package-lock.json` 和计划使用的版本号。多家平台可以随同一版本发布。仅记录已核实的公开变更，日常检测结果留在平台详情页。

1. 确认 `main` 的验证已通过，核对要发布的提交。在本地执行 `git fetch origin main --tags`，用 `git log -1 origin/main` 确认版本。
2. 选用未使用过的标签名。例如，执行 `git tag -a v1.0.0 origin/main -m "v1.0.0"`，再执行 `git push origin refs/tags/v1.0.0`。每次只推送一个发布标签，无需创建 GitHub Release。
3. 在 Actions 中打开该标签的运行。确认 `verify`、`deploy` 和实际上传步骤均成功，再对照 Cloudflare 当前版本的提交 SHA。若发布过程中 `main` 已前进，先审查新提交，再用新标签发布。保留旧标签。

发布使用附注标签。部署主站时消息首行须与标签名完全一致。只改检测程序、明确无需部署主站时，消息首行须为标签名加空格和 `[no-site]`，例如 `git tag -a v1.2.3 origin/main -m 'v1.2.3 [no-site]'`。此模式保留验证，不上传主站，也不会自动更新[节点程序](monitoring.md#节点程序升级)或[检测 Worker](target-releases.md#只升级检测-worker)。轻量标签或首行不符合上述格式时停止发布。

## 独立发布目录

1. 首次使用前先按软件版本发布一次带有 `/site-revision.txt` 的主站。该文件记录实际部署的 Git 提交，随静态产物一起回滚。自行部署时同步修改 [基线检查](../scripts/site-release.ts)中的正式站点地址。
2. 审核并合并平台 JSON 或[平台 Logo](../CONTRIBUTING.md#补充平台-logo)及对应的目录变更记录。等待 `main` 校验通过，打开 Actions → **Verify and publish directory** → **Run workflow**，选择 `main`。默认仅演练，核对从线上提交至当前提交的目录差异，执行正式配置的构建和测试。勾选发布选项再运行即可上线。
3. 允许合并多批资料。说明文档、测试、独立检测及维护脚本、仅修改版本号的包文件可与目录变更共存。涉及页面、依赖、工作流等变动时先走软件发版。基线未知、提交不在当前历史中或没有目录差异时不能发布。进入生产队列后会再查一次基线。
4. 对照线上提交、`platforms.json`、详情和站点地图。有 Logo 变化时核对实际图片、缓存更新和文字回退。需要纠错时提交修正 PR，再次发布目录。新增、迁址、撤回和停测还要[单独批准清单](target-releases.md)，核实两线已移除旧地址。

平台 Logo 可以与资料合批，也可以单独新增、更换、转换格式或移除。检查以候选提交中的平台 ID 为准，只接受 `public/logos/` 下按 ID 命名的普通图片文件。仅在 Logo 有变化时可一并修改 `public/third-party-notices.txt`。演练会列出发生变化的平台 JSON、Logo 和随图修改的第三方声明。转换图片格式时会同时列出旧文件和新文件。合并前仍须人工审核图片内容、来源和使用条件。其他静态资源及发布检查脚本的改动仍需软件发版。仅修改 Logo 无需更新检测清单。

## 访问统计

自动注入和手动加载只选一种，避免重复上报。构建变量无法控制托管服务自动注入的统计脚本。请用浏览器检查实际响应和网络请求，并核对[隐私说明](../src/pages/about.astro)。仅查看静态产物无法确认线上状态。

1. **自动注入。** 正式站当前由 Cloudflare 加载脚本，`PUBLIC_WEB_ANALYTICS_TOKEN` 留空。收录、纠错和 404 页面也在覆盖范围内，错误网址的路径可能上报。不要在路径中放入表单值、搜索词或敏感标识。
2. **可选的手动加载。** 如需排除表单和 404 页，在 [Web Analytics 站点设置](https://developers.cloudflare.com/web-analytics/get-started/)关闭自动注入并选择手动安装。将 JS Snippet 的公开站点标识填入上述变量。仅生产构建且 `RELEASE=true` 时输出加载逻辑，浏览器再次检查正式域名和协议。
3. 使用虚构输入验证请求地址、头和载荷，覆盖带片段链接、搜索、切换视图、表单、返回和页面隐藏。核对只加载一次，拦截后功能正常。检查实际请求响应和后台数据，勿将请求次数当成页面浏览量。本站保留 `no-referrer`，[官方 FAQ](https://developers.cloudflare.com/web-analytics/faq/) 提醒缺失来源头可能影响接收。若接收异常或发现敏感信息外传，停用统计并排查，不直接放宽来源策略。
4. 关闭时在控制台停用该站点统计，清空仓库变量并同步修改隐私说明后重新构建发布。旧产物仍可能包含加载代码，回滚前核对所选版本。

## 本地演练

使用 Node.js 24。在项目根目录按 README 安装浏览器后，可在 Bash 中运行以下命令。浏览器测试拦截摘要请求，不访问真实节点。独立安装 Wrangler 仅用于部署演练。

```bash
set -e
npm ci
export RELEASE=true
export PUBLIC_GITHUB_REPOSITORY=https://github.com/aizzz-hub/aizzz
export PUBLIC_MONITOR_URL=https://data.example.org/nodes/primary/status.json
export PUBLIC_MONITOR_COMPARE_URL=https://data.example.org/nodes/secondary/status.json
npm run verify
npm run test:e2e
npm ci --prefix deploy/site --ignore-scripts --no-audit --no-fund
node deploy/site/node_modules/wrangler/bin/wrangler.js deploy --config deploy/site/wrangler.jsonc --dry-run
```

演练不会上传文件。不要发布含示例地址的产物。需要预览 Cloudflare 路由时，使用 `node deploy/site/node_modules/wrangler/bin/wrangler.js dev --local --config deploy/site/wrangler.jsonc`。演练结束后关闭预览和当前终端，清除本次临时变量。

## 验收与回滚

静态站通过 [Cloudflare 自定义响应头](https://developers.cloudflare.com/workers/static-assets/headers/)读取构建产物中的 `_headers`。全站禁止被嵌入、修改基准地址和加载插件对象，限制表单提交到同源，关闭 MIME 猜测和来源传递。此策略未限制脚本来源。仅本次构建中带哈希的 JS、CSS 使用一年不可变缓存，HTML 和不存在的路径不应带有该策略。用 Wrangler 本地预览和正式域名分别检查正常页面、一个真实脚本和一个缺失资源的 HTTP 响应头。

- 核对线上版本的 SHA。检查首页、详情、两条线路的摘要与历史、收录和纠错模板。用不存在的路径确认返回自定义 404 页面和 HTTP 404。检查 HTTPS、规范域名跳转、站点地图、robots.txt 和分享图片。
- 如果发布前验证失败，查看首个失败步骤，修复后重新验证。如果产物已过期，且标签和 main 仍指向同一提交，可重新运行该标签的完整工作流。重跑分支工作流不会发布。
- 若上线后发现异常，先关闭 `DEPLOY_SITE`，检查并停止尚未完成的发布任务。通过 Cloudflare 控制台将流量[回滚到已验证的版本](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)，再次核对站点并修复 main，确认后再恢复发布。关闭开关不会取消已启动的任务。主站回滚不恢复 R2 数据，也不会调整节点定时器。
