![AIZZZ · AI 中转站导航 · 何须踏破铁鞋，选择就在眼前](docs/brand/github-cover.png)

# AIZZZ · AI 中转站导航

[![主分支源码版本](https://img.shields.io/github/package-json/v/aizzz-hub/aizzz/main?label=version&color=4f46e5)](package.json)
[![主分支校验状态](https://github.com/aizzz-hub/aizzz/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/aizzz-hub/aizzz/actions/workflows/check.yml)
[![代码许可 AGPL-3.0-only](https://img.shields.io/badge/code-AGPL--3.0--only-2563eb)](LICENSE)
[![数据许可 CC BY 4.0](https://img.shields.io/badge/data-CC%20BY%204.0-0f766e)](docs/licensing.md#平台目录与公开监测历史)
[![Astro 7](https://img.shields.io/badge/Astro-7-bc52ee?logo=astro&logoColor=white)](https://astro.build/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

AIZZZ 是面向中文开发者的**开源 AI 中转站导航**。我们整理第三方 API 中转站和模型聚合平台的公开资料，方便你查找服务、核对官网和了解近期访问情况。

**免费收录，不做付费排名。** 浏览目录无需登录，官网链接不带邀请码。

[**访问官网 ↗**](https://aizzz.dev/) · [平台数据（JSON）](data/platforms/) · [更新日志](CHANGELOG.md) · [快速开始](#快速开始) · [参与贡献](#参与贡献) · [问题反馈](https://github.com/aizzz-hub/aizzz/issues/new/choose) · [收录规则](docs/product.md#收录与信息维护) · [开源许可](#开源许可与品牌)

## 项目预览

![桌面端首页，按名称、域名或标签搜索，按官网访问状态筛选](docs/preview/directory.png)

<details>
<summary>查看平台详情、双线路检测历史和移动端深色主题</summary>

<p align="center">
  <img src="docs/preview/details.png" width="62%" alt="平台详情页，分别展示两条线路的检测时间和近 30 天记录" />
  <img src="docs/preview/mobile.png" width="30%" alt="移动端深色主题下的搜索、筛选和平台卡片" />
</p>

</details>

截图展示的是当时的目录和检测记录，最新结果请查看[官网](https://aizzz.dev/)。

## 主要功能

- **查找平台**　按名称、域名或标签搜索，在卡片和表格之间切换。打开速览可以连续浏览平台简介，查看已收录的接入文档，也可以分享独立详情页。
- **追踪平台迁址**　收藏的网址打不开时，试试搜索旧域名。我们核实并记录迁址信息后，你就能在原详情页找到新入口。
- **查看访问状态**　在速览中对照两条线路的最新结果，或在详情页按天查看近 30 天的官网检测记录。
- **引用公开资料**　[下载平台目录](https://aizzz.dev/platforms.json)，按永久标识查找详情、资料来源和核对日期。最新观测请按[数据说明](https://aizzz.dev/rules/#data)查询，引用时注明线路和时间。

## 收录与检测

**我们逐家核对公开资料。** 收录前，我们会查阅官网、开发文档或官方公告，核实平台名称、网址和服务内容，并检查公开收录和定期访问的条件。详情页列出资料来源和最近核对日期。

**排序不代表推荐。** 默认按官网检测状态分组，同组顺序按北京时间每天更新。付费、点击量和平台自荐都不影响排序。详见[默认排序规则](docs/product.md#默认排序)。

**官网可达不代表 API 可用。** 我们每 4 小时检测一次审核通过的官网，两条线路分别记录，结果满 12 小时后标为过期。浏览目录不会触发检测，检测异常也不会自动关闭官网入口。我们不调用模型，不为平台信誉、模型质量或交易安全作担保。

## 快速开始

安装 **Git、Node.js 24 和 npm**，然后运行以下命令。

```sh
git clone https://github.com/aizzz-hub/aizzz.git
cd aizzz
npm ci
npm run dev
```

打开终端显示的本地地址。**无需配置 GitHub 或 Cloudflare 凭据。** 默认可以浏览目录、详情和归档。未配置检测数据源时，页面只显示人工整理的资料和提示。

### 技术栈与常用命令

网站使用 Astro、TypeScript 和原生 CSS，构建为静态 HTML。关闭 JavaScript 后仍可浏览目录、详情和归档。

| 命令 | 用途 |
| --- | --- |
| `npm run build` | 生成静态网站到 `dist/` |
| `npm run preview` | 在本地预览已构建的网站 |
| `npm run monitor` | 离线校验目录和检测清单，不访问平台官网 |
| `npm run listing` | [批量收录](docs/listing.md)，从申请或官网生成待审资料，预览 PR 并核对上线结果 |
| `npm run targets` | 对照[签名清单](docs/target-releases.md)列出检测范围变化，默认不发布 |
| `npm run verify` | 检查格式、代码规范和类型，运行单元测试并构建 |
| `npm run test:e2e` | 在构建后运行浏览器测试，首次使用见[测试说明](CONTRIBUTING.md#修改代码和文档) |

## 自行部署

将 `dist/` 发布到静态托管服务即可。独立运营前，请调整站点域名和品牌，并阅读[许可与品牌说明](docs/licensing.md)。

- **检测数据可选。** 自行构建可以不接入检测、只接入主线路，或同时接入两条线路。浏览器按需读取公开数据，更新检测结果无需重新构建网站。
- **发布主站需要两条线路。** 分支推送和 PR 只做校验。启用 [Cloudflare 发布工作流](docs/deployment.md#发布条件)后，推送指向 `main` 最新提交、消息首行为标签名的 `v*` 附注标签会部署主站，**包括预发布标签**。维护者也可从 `main` 手动[发布目录](docs/deployment.md#独立发布目录)，无需升级软件版本。检测目标仍需单独批准。
- **搜索和表单草稿在浏览器本地处理。** 正式站的访问统计范围见[隐私说明](https://aizzz.dev/about/#privacy)。自行部署时请同时核对[构建配置和托管服务的自动注入](docs/deployment.md#访问统计)。

## 参与贡献

发现新平台、失效链接或迁址公告？欢迎[提交 Issue](https://github.com/aizzz-hub/aizzz/issues/new/choose)，附上可公开核对的来源即可。站内表单只生成草稿，请检查并删除敏感信息后在 GitHub 发布。

也欢迎直接提交 PR 改进代码、文档或平台资料。新增平台请使用[最小 JSON 示例](CONTRIBUTING.md#补充平台资料)，**不要复制检测配置**。已启用检测的平台迁址，请先[提交纠错](https://github.com/aizzz-hub/aizzz/issues/new?template=correction.md)，由我们复核新地址。

## 相关文档

| 你想了解什么 | 文档 |
| --- | --- |
| 功能范围、收录标准与后续计划 | [产品需求](docs/product.md) · [路线图](docs/roadmap.md) |
| 页面设计、交互和技术实现 | [设计规范](docs/design.md) · [技术架构](docs/architecture.md) |
| 本地配置、发布与检测记录 | [部署指南](docs/deployment.md) · [检测说明](docs/monitoring.md) |
| 提交资料、修改代码与测试 | [贡献指南](CONTRIBUTING.md) · [开发约定](AGENTS.md) |

## 开源许可与品牌

| 内容 | 使用条件 |
| --- | --- |
| 网站代码、排序逻辑和检测程序 | **[AGPL-3.0-only](LICENSE)**，仅适用第 3 版 |
| 平台目录和公开监测历史中受保护且有权授权的内容 | **[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.zh-hans)**，允许署名复用、修改和商用 |
| AIZZZ 名称和标识 | 允许介绍项目、导航收录及本地开发时使用。**以该品牌独立运营须另获授权** |

详见[许可范围、署名示例与品牌使用规则](docs/licensing.md)及[第三方许可声明](public/third-party-notices.txt)。第三方平台名称与商标归各自权利人所有。
