![AIZZZ · AI 中转站导航 · 何须踏破铁鞋，选择就在眼前](docs/brand/github-cover.png)

# AIZZZ · AI 中转站导航

AIZZZ 是面向中文开发者的开源 AI 中转站导航。你可以找一家备用的 API 服务，核对官网和接入文档，或用旧域名查找平台的新地址。无需登录，官网直达，不做付费排名。

[浏览平台资料](data/platforms/) · [本地运行](#本地开发) · [提交反馈](https://github.com/aizzz-hub/aizzz/issues/new/choose) · [贡献指南](CONTRIBUTING.md) · [收录与排序](docs/product.md) · [检测说明](docs/monitoring.md) · [许可与品牌](docs/licensing.md)

## 可以用它做什么

首批收录 40 家平台。维护者逐一核对了公开来源、收录条件和官网访问规则。收录不代表对平台信誉、模型质量或交易安全的认可。

- **查找平台**　按名称、域名或标签搜索，在卡片和表格之间切换。可连续速览，也可分享独立详情页。
- **核对入口**　查看官方资源、资料来源和核对日期。迁址沿用原详情地址，确认失效或转售的域名不再提供跳转。
- **查看检测记录**　北京直连和 Cloudflare 两条线路每 4 小时各检测一次官网。首页以北京直连为准，速览和详情可对照两条线路。结果满 12 小时标为过期。官网可达不代表 API 可用。

页面由 Astro、TypeScript 和原生 CSS 静态生成。禁用 JavaScript 后仍可阅读目录、详情和归档。

## 本地开发

使用 Node.js 24 和 npm，在项目根目录执行以下命令。

```sh
npm ci
npm run dev
```

打开终端所示的本地网址。切换到静态产物时，先运行 `npm run build`，再运行 `npm run preview`。构建目录为 `dist/`。

| 命令 | 用途 |
| --- | --- |
| `npm run monitor` | 离线校验目录和检测清单，输出目标数与清单摘要，不访问外部站点 |
| `npm run format` | 使用 Prettier 格式化项目 |
| `npm run verify` | 检查格式、ESLint、Astro 类型、单元测试并构建 |
| `npm run test:e2e` | 在已构建的产物上运行桌面、手机和无脚本浏览测试 |

第一次运行浏览器测试前执行 `npx playwright install chromium`。如使用本机安装的 Chrome，可在 PowerShell 通过 `$env:PLAYWRIGHT_CHANNEL = 'chrome'` 选择。浏览器测试使用本机 4321 端口，确保该端口未被其他项目占用。

## 部署网站

静态站点的发布目录为 `dist/`。主仓库启用[自动部署](docs/deployment.md)后，推送到 `main` 会触发 GitHub Actions。验证通过后，流水线将浏览器测试使用的同一份文件发布到 Cloudflare Workers Static Assets。PR 只运行验证。

## 检测数据

网站与检测任务分开运行。构建时使用 `PUBLIC_MONITOR_URL` 指向主节点公开摘要，未配置时只展示目录和人工资料。可另设 `PUBLIC_MONITOR_COMPARE_URL` 在速览和详情对照第二条线路。首版仅检测审核过的官网。节点向 R2 上传 JSON，更新无需重建网站。执行权限、Cloudflare Worker、systemd 示例与恢复方式见[检测说明](docs/monitoring.md)。

## 参与维护

- 想推荐平台、纠正资料、报告缺陷或建议功能，请查看[贡献指南](CONTRIBUTING.md)。可直接提交 PR，重大功能建议先用 Issue 讨论。维护者审核后合并。
- 新增平台时按 `data/platforms/` 内现有 JSON 填写。文件名是永久 ID，链接需使用完整 HTTPS 地址。附公开来源，首次收录与人工核实时间分开记录。用 `npm run verify` 检查数据约束与目录冲突。
- 平台迁址保留原文件名。仍由原平台用于跳转的域名记入 `redirectHosts`，已停用的域名记入 `former` 并注明日期和原因。停运归档需人工审核。请先阅读[收录与归档规则](docs/product.md)。
- 站内表单只在本机生成可复制的文本。发布者可将公开仓库主页设置为构建环境变量 `PUBLIC_GITHUB_REPOSITORY`，启用仓库与新建 Issue 链接。未配置时仍可复制草稿。
- 代码与测试约定见 [AGENTS.md](AGENTS.md)。

## 许可与品牌

| 内容 | 使用条件 |
| --- | --- |
| 网站代码、排序逻辑和检测程序 | [AGPL-3.0-only](LICENSE)，仅适用第 3 版 |
| 平台目录和公开监测历史中受保护且有权授权的内容 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.zh-hans)，允许署名复用、修改和商用 |
| AIZZZ 名称和标识 | 允许介绍项目、导航收录及本地开发时使用。以该品牌独立运营须另获授权 |

详见[许可范围、署名示例与品牌使用规则](docs/licensing.md)及[第三方许可声明](public/third-party-notices.txt)。第三方平台名称与商标归各自权利人所有。

## 展示与隐私

自动检测异常只作提示，不会禁用官网入口。本站不接入广告或返佣链接，平台访问量不影响排序。访问统计默认关闭，可在[正式发布时选配](docs/deployment.md#访问统计)。只看站点汇总与性能，不统计独立访客人数。站内搜索和表单草稿在本地处理，请勿提交 API Key、账户凭据、个人聊天记录或其他私人信息。

## 文档

| 文档 | 阅读重点 |
| --- | --- |
| [产品需求](docs/product.md) | 服务对象、功能边界、状态规则与验收场景 |
| [设计规范](docs/design.md) | 页面结构、交互、移动端、可访问性与性能 |
| [技术架构](docs/architecture.md) | 技术选择、平台资料、监控数据与页面发布流程 |
| [路线图](docs/roadmap.md) | 首版能力、公测验收与后续方向 |
