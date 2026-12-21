import { readdir } from 'node:fs/promises'
import { test, expect } from './local'

const origin = 'https://aizzz.dev'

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
