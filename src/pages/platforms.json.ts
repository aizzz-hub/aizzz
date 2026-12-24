import type { APIRoute } from 'astro'
import { getCollection } from 'astro:content'
import { comparisonUrl, monitorUrl } from '../lib/monitor-url'
import { publicPlatform } from '../lib/public-directory'

export const GET: APIRoute = async ({ site }) => {
  const entries = await getCollection('platforms')
  return Response.json({
    version: 1,
    rules: new URL('/rules/#data', site).href,
    license: new URL('/about/#license', site).href,
    observations: {
      primary: monitorUrl || null,
      comparison: comparisonUrl || null,
      match: '按 entries 中的 id、kind=homepage 和 url=当前 homepage 匹配。节点独立，不能合并。',
      freshness:
        'last.at 为 Unix 毫秒时间戳，满 12 小时过期。缺少记录时状态未知。官网可达不代表 API 可用。',
    },
    platforms: entries
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((entry) => publicPlatform(entry, site!)),
  })
}
