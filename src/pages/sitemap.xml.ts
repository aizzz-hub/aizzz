import type { APIRoute } from 'astro'
import { getCollection } from 'astro:content'
import { directoryPages } from '../lib/site'

export const GET: APIRoute = async ({ site }) => {
  // 迁址或归档后仍保留原详情地址。来源核对日期不能代替页面修改日期。
  const platforms = await getCollection('platforms')
  const paths = [...directoryPages, ...platforms.map(({ id }) => `/platform/${id}/`).sort()]
  const urls = paths.map((path) => `  <url><loc>${new URL(path, site).href}</loc></url>`)
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`,
    { headers: { 'Content-Type': 'application/xml; charset=utf-8' } },
  )
}
