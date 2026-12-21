export const slogan = ['何须踏破铁鞋，', '选择就在眼前'] as const
export const directoryPages = ['/', '/archive/', '/rules/', '/faq/', '/about/', '/disclaimer/']

// 站点标识会出现在 HTML 中。普通构建即使继承了环境变量也不启用统计。
export const analyticsToken =
  import.meta.env.PROD && process.env.RELEASE === 'true'
    ? import.meta.env.PUBLIC_WEB_ANALYTICS_TOKEN?.trim()
    : undefined
if (analyticsToken && !/^[a-f0-9]{32}$/i.test(analyticsToken))
  throw Error('PUBLIC_WEB_ANALYTICS_TOKEN 应为 Web Analytics 的 32 位十六进制站点标识')

// 由部署方指定仓库，避免把其他站点的反馈导向上游项目。
export const repository: string | undefined = import.meta.env.PUBLIC_GITHUB_REPOSITORY
if (repository && !/^https:\/\/github\.com\/[a-z\d-]+\/[a-z\d_.-]+$/i.test(repository))
  throw Error('PUBLIC_GITHUB_REPOSITORY 应为 GitHub 仓库主页地址')
