import { isDeepStrictEqual } from 'node:util'
import { z } from 'astro/zod'
import { parseFeed, parseDetail, stateAt, historyKey } from '../src/lib/feed.ts'
import { targets } from '../src/lib/history.ts'
import { validateDirectory, type RecordEntry } from '../src/lib/platform.ts'
import { publicPlatform } from '../src/lib/public-directory.ts'
import { commentSchema, commentsDigest, draftFromIssue, type Listing } from './listing.ts'

const site = new URL('https://aizzz.dev/')
const directory = z.object({
  version: z.literal(1),
  observations: z.object({
    primary: z.literal('https://data.aizzz.dev/nodes/cn-bj-01/status.json'),
    comparison: z.literal('https://data.aizzz.dev/nodes/cf-01/status.json'),
  }),
  platforms: z.array(z.looseObject({ id: z.string() })),
})

export async function verifyPublished(
  batch: Listing[],
  records: RecordEntry[],
  read: (url: string) => Promise<unknown>,
  now = Date.now(),
) {
  validateDirectory(records)
  const live = directory.parse(await read(new URL('platforms.json', site).href))
  const { primary, comparison } = live.observations
  const published = new Map(live.platforms.map((row) => [row.id, row]))
  if (published.size !== records.length || published.size !== live.platforms.length)
    throw Error('线上目录数量或唯一性与本次发布不一致')
  for (const record of records) {
    const expected = JSON.parse(JSON.stringify(publicPlatform(record, site)))
    if (!isDeepStrictEqual(published.get(record.id), expected))
      throw Error('线上目录与发布版本不一致 ' + record.id)
  }
  for (const item of batch) {
    const expected = publicPlatform(item, site)
    if (!isDeepStrictEqual(published.get(item.id), JSON.parse(JSON.stringify(expected))))
      throw Error('本批资料与发布版本不一致 ' + item.id)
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
  const approved = targets(records)
  const differences: string[] = []
  const summaries = []
  for (const url of [primary, comparison]) {
    const node = new URL(url).pathname.split('/')[2]!
    const feed = parseFeed(await read(url), node, now)
    const entries = new Map(feed.entries.map((row) => [row.id + '/' + row.kind, row]))
    const unexpected = new Set(entries.keys())
    const missing = []
    for (const target of approved) {
      const key = target.id + '/' + target.kind
      if (entries.get(key)?.url !== target.url) missing.push(target.id)
      else unexpected.delete(key)
    }
    if (missing.length || unexpected.size) {
      differences.push(
        `${node} 批次 ${feed.batch} 缺少或地址不符 [${missing.join(', ')}]，多余或旧地址 [${[...unexpected].join(', ')}]`,
      )
    }
    summaries.push({ url, feed, entries })
  }
  if (differences.length) throw Error(differences.join('\n'))
  for (const { url, feed, entries } of summaries) {
    for (const { id, data } of batch) {
      const entry = entries.get(id + '/homepage')
      if (
        !entry ||
        entry.url !== data.homepage ||
        ['missing', 'stale'].includes(stateAt(entry, now)) ||
        entry.last.at < Date.parse(data.listed + 'T00:00:00+08:00')
      )
        throw Error(feed.node + ' 尚无有效的新观测 ' + id)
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

async function allPages<T>(github: Github, path: string, schema: z.ZodType<T>) {
  const rows: T[] = []
  for (let page = 1; ; page++) {
    const part = z.array(schema).parse(await github(path + '?per_page=100&page=' + page))
    rows.push(...part)
    if (part.length < 100) return rows
  }
}

const issueState = z.object({
  state: z.enum(['open', 'closed']),
  comments: z.int().nonnegative(),
  updated_at: z.string().optional(),
  state_reason: z.string().nullish(),
})

export async function captureIssue(number: number, github: Github) {
  const path = '/issues/' + number
  const input = await github(path)
  const state = issueState.parse(input)
  const comments = await allPages(github, path + '/comments', commentSchema)
  if (state.comments !== comments.length)
    throw Error('读取期间评论数量变化，请重新生成草稿 #' + number)
  return draftFromIssue(number, input, comments)
}

// 不能用关键词判断撤回或限制。讨论有变化时由维护者重新核实，唯一例外是本人刚发出的完成回复。
export async function checkIssue(item: Listing, github: Github, authorId?: number) {
  const ref = item.issue
  if (!ref) throw Error('缺少申请编号')
  const path = '/issues/' + ref.number
  const first = issueState.parse(await github(path))
  if (first.state === 'closed') return 'closed'
  const comments = await allPages(github, path + '/comments', commentSchema)
  const events = await allPages(github, path + '/events', z.object({ event: z.string() }))
  const current = await github(path)
  const state = issueState.parse(current)
  if (state.state === 'closed') return 'closed'
  if (
    state.state_reason === 'reopened' ||
    events.some((e) => e.event === 'reopened' || e.event === 'closed')
  )
    throw Error('申请有关闭或重开记录，请人工复核 #' + ref.number)
  const draft = draftFromIssue(ref.number, current, comments)
  if (
    !isDeepStrictEqual(first, state) ||
    comments.length !== state.comments ||
    ref.digest !== draft.issue.digest ||
    item.data.homepage !== draft.homepage
  )
    throw Error('申请或官网有变动，需重新核对 #' + ref.number)
  const body = reply(item)
  const matches = comments.filter((c) => c.body.replaceAll('\r\n', '\n') === body)
  if (!matches.length && ref.commentsDigest === draft.issue.commentsDigest) return 'pending'
  const last = comments.at(-1)
  if (
    authorId !== undefined &&
    last &&
    matches.length === 1 &&
    matches[0] === last &&
    last.user?.id === authorId &&
    commentsDigest(comments.slice(0, -1)) === ref.commentsDigest
  )
    return 'replied'
  throw Error('评论有变化或已有完成回复，请人工复核 #' + ref.number)
}

export async function finishIssue(item: Listing, authorId: number, github: Github) {
  if (!item.issue) return
  const path = '/issues/' + item.issue.number
  const status = await checkIssue(item, github, authorId)
  if (status === 'closed') return
  if (status === 'pending') {
    await github(path + '/comments', 'POST', { body: reply(item) })
    const after = await checkIssue(item, github, authorId)
    if (after === 'closed') return
    if (after !== 'replied') throw Error('无法确认已发回复，请人工复核 #' + item.issue.number)
  }
  await github(path, 'PATCH', { state: 'closed', state_reason: 'completed' })
}
