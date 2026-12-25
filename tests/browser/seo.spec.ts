import { readdir } from 'node:fs/promises'
import { test, expect } from './local'

const origin = 'https://aizzz.dev'

test('无脚本时可发现公开资料、核对日期、观测入口及状态限制', async ({
  browser,
  request,
  baseURL,
}) => {
  const response = await request.get('/platforms.json')
  expect(response.headers()['content-type']).toContain('application/json')
  const directory = await response.json()
  expect(directory.platforms.map((entry: { id: string }) => entry.id).sort()).toEqual(
    (await readdir('data/platforms'))
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.slice(0, -5))
      .sort(),
  )
  const item = directory.platforms.find((entry: { id: string }) => entry.id === 'nexotoken')
  expect(item.detail).toBe(origin + '/platform/nexotoken/')
  expect(item.verified).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  expect(item).not.toHaveProperty('state')
  const guide = await request.get('/llms.txt')
  expect(await guide.text()).toContain(origin + '/platforms.json')
  const page = await browser.newPage({ javaScriptEnabled: false, baseURL: baseURL! })
  try {
    await page.goto('/platform/nexotoken/')
    await expect(page.locator('link[rel="describedby"]')).toHaveAttribute('href', '/platforms.json')
    const metadata = JSON.parse(
      await page.locator('script[type="application/ld+json"]').innerText(),
    )
    expect(metadata).toMatchObject({
      '@type': 'WebPage',
      url: item.detail,
      about: { name: item.name, url: item.homepage },
      citation: item.source,
    })
    await expect(page.locator('.facts')).toContainText(item.verified)
    if (directory.observations.primary) {
      await expect(page.locator('.platform-info')).toContainText('仅检测官网首页')
      await expect(page.locator('.platform-info .status').first()).toHaveText('状态未加载')
      await expect(page.locator('.platform-info')).not.toContainText('暂未检测')
      await expect(page.getByText('主线路数据')).toHaveAttribute(
        'href',
        directory.observations.primary,
      )
      if (directory.observations.comparison)
        await expect(page.getByText('对照线路数据')).toHaveAttribute(
          'href',
          directory.observations.comparison,
        )
    }
    await page.goto('/rules/#data')
    await expect(page.locator('#data a[href="/platforms.json"]')).toBeVisible()
    await page.goto('/about/#license')
    await expect(page.locator('#license')).toBeVisible()
  } finally {
    await page.close()
  }
})

test('站点地图只列规范地址，首页与详情分享不带查询参数和搜索词', async ({ page, request }) => {
  const robots = await request.get('/robots.txt')
  expect(robots.ok()).toBe(true)
  expect(await robots.text()).toContain(`Sitemap: ${origin}/sitemap.xml`)
  const sitemap = await request.get('/sitemap.xml')
  expect(sitemap.ok()).toBe(true)
  const locations = await page.evaluate(
    (xml) => {
      const doc = new DOMParser().parseFromString(xml, 'application/xml')
      return Array.from(doc.querySelectorAll('urlset > url > loc'), (loc) => loc.textContent)
    },
    await sitemap.text(),
  )
  const details = (await readdir('data/platforms'))
    .filter((file) => file.endsWith('.json'))
    .map((file) => '/platform/' + file.slice(0, -5) + '/')
  const paths = ['/', '/archive/', '/about/', '/faq/', '/rules/', '/disclaimer/', ...details]
  expect(locations.sort()).toEqual(paths.map((path) => origin + path).sort())
  for (const url of locations) expect(url).toMatch(/^https:\/\/aizzz\.dev\/(?:[a-z0-9-]+\/)*$/)

  await page.goto('/?from=sample#q=private-search')
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', origin + '/')
  const website = await page.locator('script[type="application/ld+json"]').innerText()
  expect(JSON.parse(website)).toMatchObject({
    '@type': 'WebSite',
    name: 'AIZZZ',
    url: origin + '/',
  })
  await page.goto('/platform/nexotoken/?from=sample#section')
  const detail = origin + '/platform/nexotoken/'
  expect(locations).toContain(detail)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', detail)
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', detail)
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
    'content',
    await page.title(),
  )
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute(
    'content',
    /nexotoken\.net/,
  )
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    'content',
    origin + '/social-preview.png',
  )
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
    'content',
    'summary_large_image',
  )

  for (const path of ['/submit/', '/correct/', '/404.html']) {
    expect(locations).not.toContain(origin + path)
    await page.goto(path)
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex')
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0)
  }
})
