# AIZZZ 许可与品牌使用

[项目首页](../README.md) · [贡献指南](../CONTRIBUTING.md)

## 网站代码与检测程序

Copyright © 2026 AIZZZ-HUB 及项目贡献者。

AIZZZ 的网站代码、排序逻辑、检测程序、测试和自动化脚本采用 [GNU Affero General Public License v3.0](../LICENSE)，仅适用第 3 版（SPDX 标识 `AGPL-3.0-only`）。软件按原样提供，不作担保。分发副本时请保留相关声明，随附许可证，并遵守对应源码的提供要求。

如修改后的程序支持用户通过网络与其远程交互，请按第 13 条在显著位置向这些用户免费提供取得该版本对应源码的途径。部署修改版时，请让站点源码入口指向实际部署版本的源码。只有上游原版的链接无法说明你改动了什么。

## 平台目录与公开监测历史

[`data/platforms/`](../data/platforms/) 和公开监测历史中受保护且 AIZZZ 有权授权的内容，包括具有独创性的文字、选择与编排，采用 [CC BY 4.0（署名 4.0 国际）](https://creativecommons.org/licenses/by/4.0/deed.zh-hans)。可以复制、修改、再发布和商用，无需对改编成果使用相同许可。详见[许可全文](https://creativecommons.org/licenses/by/4.0/legalcode.zh-hans)。

公开分享这些内容时，请合理署名 AIZZZ，保留随附的版权、许可和免责声明，附上原始资料及许可链接，并说明所作修改。不得暗示本站为你的使用背书。下面以一条记录为例，转载时请链接到你实际使用的页面或版本，并按实际改动调整说明。

> 数据来自 [AIZZZ 平台目录中的 NexoToken 记录](../data/platforms/nexotoken.json)，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用。已调整字段顺序。

AIZZZ 不独占平台名称、官网地址等公开事实。自行核对并收录同一平台，无需因此向 AIZZZ 署名。平台商标、官方文档和其他第三方内容的权利归原权利人所有。

转用观测记录时，建议同时展示检测来源、观测时间和检测对象，方便读者判断时效。官网可达不能证明 API 可用。这是使用建议，不附加许可条件。

## 品牌使用

AIZZZ 保留名称、图形标识、字标和相关视觉资产的品牌权益。代码和数据许可不授予以 AIZZZ 品牌运营其他产品的权利。标识包括 [Brand.astro](../src/components/Brand.astro) 中的内嵌图形与字标、站点图标、[仓库封面](brand/github-cover.png)和[分享图](../public/social-preview.png)。

- 介绍本项目或在导航站收录 AIZZZ 时，可以展示名称和 Logo。为本地开发、测试和贡献而 Fork 时也可以保留标识。
- 独立运营网站请换用自己的品牌。继续以 AIZZZ 名义运营，或把 AIZZZ 标识用作其他产品的品牌，须另获授权。
- 不得冒充官方站点或暗示不存在的合作、授权或背书。按许可保留项目署名与版权声明不等于以 AIZZZ 名义运营。

## 平台 Logo

以下图标取自 [models.dev 的固定版本](https://github.com/anomalyco/models.dev/tree/52a1fc719525b3fc9a9355c622e6ff684f1cee5e)，按其 [MIT 许可](https://github.com/anomalyco/models.dev/blob/52a1fc719525b3fc9a9355c622e6ff684f1cee5e/LICENSE)保留[版权和许可声明](../public/third-party-notices.txt)。图标仅用于指认平台，商标归各自权利人所有，不代表合作、认证或推荐。目录的 CC BY 4.0 许可不涵盖这些标志。

| 平台官网 | 素材出处 |
| --- | --- |
| [AI/ML API](https://aimlapi.com/) | [aimlapi/logo.svg](https://github.com/anomalyco/models.dev/blob/52a1fc719525b3fc9a9355c622e6ff684f1cee5e/providers/aimlapi/logo.svg) |
| [NanoGPT](https://nano-gpt.com/) | [nano-gpt/logo.svg](https://github.com/anomalyco/models.dev/blob/52a1fc719525b3fc9a9355c622e6ff684f1cee5e/providers/nano-gpt/logo.svg) |
| [硅基流动](https://www.siliconflow.cn/) | [siliconflow/logo.svg](https://github.com/anomalyco/models.dev/blob/52a1fc719525b3fc9a9355c622e6ff684f1cee5e/providers/siliconflow/logo.svg) |

## 第三方组件

依赖项按各自的许可证提供。界面图标来自 [Lucide](https://lucide.dev/)，其中部分源自 Feather。静态站随附[第三方许可声明](../public/third-party-notices.txt)，包括图标、Astro 和浏览器端用于校验检测数据的 Zod。单独打包检测程序时，请随包保留 Zod 和用于上传签名的 aws4fetch 等依赖的许可声明。GitHub 标识用于指向项目协作入口，适用 [GitHub 标识使用政策](https://docs.github.com/en/site-policy/other-site-policies/github-logo-policy)。
