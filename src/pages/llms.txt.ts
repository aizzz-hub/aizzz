import type { APIRoute } from 'astro'
import { comparisonUrl, monitorUrl } from '../lib/monitor-url'

export const GET: APIRoute = ({ site }) => {
  const url = (path: string) => new URL(path, site).href
  const lines = [
    '# AIZZZ 中转站导航',
    '',
    '> 第三方 AI API 平台公开资料和官网访问记录。收录与排序不代表推荐，官网可达不代表 API 可用。',
    '',
    '## 目录与来源',
    '- [平台目录](' + url('/') + ')',
    '- [结构化目录](' +
      url('/platforms.json') +
      ')：使用 detail 引用永久详情页，verified 为资料核对日期。',
    '- [失效归档](' + url('/archive/') + ')：迁址沿用原标识，旧域名仅供查找。',
    '- [数据说明](' + url('/rules/#data') + ')：引用访问记录需注明线路和检测时间，满 12 小时过期。',
  ]
  if (monitorUrl) lines.push('- [主线路摘要](' + monitorUrl + ')')
  if (comparisonUrl) lines.push('- [对照线路摘要](' + comparisonUrl + ')')
  return new Response(lines.join('\n') + '\n', {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  })
}
