import { expect, test } from '@playwright/test'

test('仅正式站的公开内容加载一次统计，拦截脚本不影响搜索', async ({ page, request, baseURL }) => {
  const origin = 'https://aizzz.dev'
  const token = process.env.RELEASE === 'true' && process.env.PUBLIC_WEB_ANALYTICS_TOKEN?.trim()
  const scripts: string[] = []
  // 用本地构建模拟正式域名，所有站外请求都在浏览器内拦截。
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === 'static.cloudflareinsights.com') scripts.push(url.href)
    if (url.origin !== origin && url.origin !== baseURL) return route.abort()
    const local = new URL(baseURL!)
    local.pathname = url.pathname
    await route.fulfill({ response: await request.get(local.href) })
  })

  await page.goto('/')
  for (const path of ['/submit/', '/correct/', '/404.html']) {
    await page.goto(origin + path)
    await expect(page.locator('script[data-cf-beacon]')).toHaveCount(0)
  }
  expect(scripts).toHaveLength(0)
  await page.goto(origin + '/#q=sample')
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer')
  await page.getByRole('searchbox').fill('nexotoken.net')
  await expect(page.locator('article:visible')).toHaveCount(1)
  expect(scripts).toEqual(token ? ['https://static.cloudflareinsights.com/beacon.min.js'] : [])
  if (token) {
    await expect(page.locator('script[data-cf-beacon]')).toHaveAttribute(
      'data-cf-beacon',
      JSON.stringify({ token, spa: false }),
    )
  }
  await page.goto(origin + '/about/')
  await expect(page.locator('#privacy')).toContainText(
    token ? 'Cloudflare Web Analytics' : '目前未启用访问统计',
  )
  expect(scripts).toHaveLength(token ? 2 : 0)
})
