import { isDeepStrictEqual } from 'node:util'
import { z } from 'astro/zod'
import { parseFeed, parseDetail, stateAt, historyKey } from '../src/lib/feed.ts'
import { publicPlatform } from '../src/lib/public-directory.ts'
import { draftFromIssue, type Listing } from './listing.ts'

const site = new URL('https://aizzz.dev/')
const status = z.string().regex(/^https:\/\/data\.aizzz\.dev\/nodes\/[a-z0-9-]+\/status\.json$/)
const directory = z.object({
  version: z.literal(1),
  observations: z.object({ primary: status, comparison: status }),
  platforms: z.array(z.looseObject({ id: z.string() })),
})

export async function verifyPublished(
  batch: Listing[],
  read: (url: string) => Promise<unknown>,
  now = Date.now(),
) {
  const live = directory.parse(await read(new URL('platforms.json', site).href))
  const { primary, comparison } = live.observations
  if (primary === comparison) throw Error('两条线路不能共用同一个摘要')
  for (const item of batch) {
    const expected = publicPlatform(item, site)
    const entries = live.platforms.filter((p) => p.id === item.id)
    if (
      entries.length !== 1 ||
      !isDeepStrictEqual(entries[0], JSON.parse(JSON.stringify(expected)))
    )
      throw Error('线上目录与审核资料不一致 ' + item.id)
    const html = await read(expected.detail)
    if (
      typeof html !== 'string' ||
      !html.includes('<link rel="canonical" href="' + expected.detail + '"')
    )
      throw Error('详情页地址不匹配 ' + item.id)
    const metadata = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1]
    const page = z.object({
      '@type': z.literal('WebPage'),
      url: z.literal(expected.detail),
      about: z.object({ name: z.literal(item.data.name), url: z.literal(item.data.homepage) }),
    })
    if (!metadata || !page.safeParse(JSON.parse(metadata)).success)
      throw Error('详情页平台或官网不匹配 ' + item.id)
  }
  for (const url of [primary, comparison]) {
    const node = new URL(url).pathname.split('/')[2]!
    const feed = parseFeed(await read(url), node, now)
    for (const { id, data } of batch) {
      const entry = feed.entries.find(
        (row) => row.id === id && row.kind === 'homepage' && row.url === data.homepage,
      )
      if (
        !entry ||
        ['missing', 'stale'].includes(stateAt(entry, now)) ||
        entry.last.at < Date.parse(data.listed + 'T00:00:00+08:00')
      )
        throw Error(node + ' 尚无有效的新观测 ' + id)
      parseDetail(await read(new URL(historyKey(feed.batch, entry), url).href), feed, entry)
    }
  }
}

export type Github = (
  path: string,
  method?: 'GET' | 'POST' | 'PATCH',
  body?: Record<string, unknown>,
) => Promise<unknown>
export function reply(item: Listing) {
  const detail = new URL('platform/' + item.id + '/', site)
  return (
    '感谢提交！平台已收录，详情页可查看北京直连和 Cloudflare 两条线路的官网检测记录。\n\n' +
    detail.href +
    '\n\n如需更正资料或调整检测，请通过[信息纠错](https://aizzz.dev/correct/)反馈。'
  )
}
export function checkIssue(item: Listing, input: unknown) {
  if (!item.issue) throw Error('缺少申请编号')
  const draft = draftFromIssue(item.issue.number, input)
  if (item.issue.digest !== draft.issue.digest || item.data.homepage !== draft.homepage)
    throw Error('申请或官网有变动，需重新核对 #' + item.issue.number)
}

export async function finishIssue(item: Listing, login: string, github: Github) {
  if (!item.issue) return
  const path = '/issues/' + item.issue.number
  async function stillOpen() {
    const current = await github(path)
    if (z.object({ state: z.string() }).parse(current).state === 'closed') return false
    checkIssue(item, current)
    return true
  }
  if (!(await stillOpen())) return
  const body = reply(item)
  // 上次已回复但关闭请求中断时，只补做关闭。不能让其他账号冒充维护者。
  for (let page = 1; ; page++) {
    const comments = z
      .array(z.object({ user: z.object({ login: z.string() }).nullable(), body: z.string() }))
      .parse(await github(path + '/comments?per_page=100&page=' + page))
    if (comments.some((c) => c.user?.login === login && c.body.replaceAll('\r\n', '\n') === body))
      break
    if (comments.length < 100) {
      if (!(await stillOpen())) return
      await github(path + '/comments', 'POST', { body })
      break
    }
  }
  if (!(await stillOpen())) return
  await github(path, 'PATCH', { state: 'closed', state_reason: 'completed' })
}
