import { createHash } from 'node:crypto'
import { z } from 'astro/zod'
import { normalizeHomepage } from '../src/lib/directory.ts'
import {
  homepageSchema,
  platformSchema,
  validateDirectory,
  type RecordEntry,
} from '../src/lib/platform.ts'

const digest = z.string().regex(/^[a-f0-9]{64}$/)
const issueRef = z.strictObject({
  number: z.int().positive(),
  digest,
  commentsDigest: digest,
})
export const commentSchema = z.object({
  id: z.int().positive(),
  user: z.object({ id: z.int().positive() }).nullable(),
  updated_at: z.string(),
  body: z.string(),
})
export type IssueComment = z.infer<typeof commentSchema>

export function commentsDigest(comments: IssueComment[]) {
  const rows = comments.map((c) => [c.id, c.user?.id, c.updated_at, c.body])
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex')
}
const submission = z.strictObject({
  id: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(80)
    .refine((id) => !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(id), '请更换保留文件名'),
  issue: issueRef.optional(),
  name: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[^\r\n[\]<>@\\]+$/),
  description: z.string().trim().min(1).max(120),
  homepage: homepageSchema,
  source: z.string(),
  tags: z.array(z.string()),
  resources: z.array(
    z.strictObject({ label: z.string(), url: z.string(), login: z.boolean().optional() }),
  ),
  reviewed: z.literal(true),
  approveHomepage: homepageSchema,
})
export type Listing = RecordEntry & { issue?: z.infer<typeof issueRef> | undefined }

export function draftFromUrl(value: string) {
  const homepage = homepageSchema.parse(normalizeHomepage(value))
  return {
    id: '',
    name: '',
    homepage,
    source: '',
    description: '',
    tags: [],
    resources: [],
    reviewed: false,
    approveHomepage: '',
  }
}

// 仅识别独立网址、尖括号与简单 Markdown 链接。无法确定边界时交回人工核对。
function candidateLink(block: string, exact: boolean) {
  const match = block.match(/(?:\[[^\]\r\n]*\]\(\s*)?<?https:\/\/[^\s<>]+>?\)?/i)
  if (!match || (exact && block.trim() !== match[0])) return ''
  let token = match[0]
  if (token.startsWith('[')) {
    if (!token.endsWith(')')) return ''
    token = token.slice(token.indexOf('](') + 2, -1).trim()
  }
  if (token.startsWith('<') && token.endsWith('>')) token = token.slice(1, -1)
  if (/[?#@<>\\[\]]/.test(token) || /[，。；）]$/.test(token) || !URL.canParse(token)) return ''
  let depth = 0
  for (const char of token) {
    if (char === '(') depth++
    if (char === ')' && --depth < 0) return ''
  }
  const url = new URL(token)
  return !depth && !url.port && z.regexes.domain.test(url.hostname) ? token : ''
}

export function draftFromIssue(number: number, input: unknown, comments: IssueComment[] = []) {
  const { title, body } = z
    .object({
      number: z.literal(number),
      state: z.literal('open'),
      pull_request: z.never().optional(),
      title: z.string().regex(/^\[收录\]/),
      body: z.string(),
    })
    .parse(input)
  // 兼容网站草稿和旧 Markdown。只提取候选链接，不请求申请人提交的地址。
  const text = body.replace(/<!--[\s\S]*?-->/g, '').replaceAll('\r', '')
  const intro = text.split(/^##\s+(?:提交身份|服务简介|公开依据)/m)[0]!
  const website = text.match(/^官网网址[ \t]*—[ \t]*(.*)$/m)?.[1]
  const url = candidateLink(website ?? intro, website !== undefined)
  if (!url) throw Error('无法识别官网，请手工核对后使用 --homepage')
  const field = text.match(/^公开依据[ \t]*—[ \t]*(.*)$/m)?.[1]
  const sources = text.split(/^##[ \t]+公开依据[ \t]*\n/m)[1]?.split(/^##/m)[0] ?? ''
  const source = candidateLink(field ?? sources, field !== undefined)
  return {
    ...draftFromUrl(url),
    name: text.match(/^平台名称\s*—\s*(.+)$/m)?.[1]?.trim() ?? title.slice(4).trim(),
    source,
    issue: {
      number,
      commentsDigest: commentsDigest(comments),
      digest: createHash('sha256')
        .update(JSON.stringify([number, title, body]))
        .digest('hex'),
    },
  }
}

export function reviewBatch(input: unknown, existing: RecordEntry[], date: string): Listing[] {
  const ids = new Set(existing.map((row) => row.id))
  const issues = new Set<number>()
  const entries = z
    .array(submission)
    .min(1)
    .parse(input)
    .map((row) => {
      const { id, issue, name, homepage, source, description, tags, resources } = row
      if (row.approveHomepage !== homepage)
        throw Error('官网已变化，请重新审核并填写批准地址 ' + id)
      if (ids.has(id)) throw Error('已有或重复的平台 ID ' + id)
      ids.add(id)
      if (issue) {
        if (issues.has(issue.number)) throw Error('重复的申请编号 ' + issue.number)
        issues.add(issue.number)
      }
      for (const url of [source, ...resources.map((r) => r.url)]) {
        if (/[?#]/.test(url)) throw Error('请移除来源或资源链接中的查询参数与片段')
      }
      const data = platformSchema.parse({
        name,
        description,
        tags,
        homepage,
        resources,
        source,
        listed: date,
        verified: date,
        monitor: { homepage: row.approveHomepage },
      })
      return { id, issue, data }
    })
  validateDirectory([...existing, ...entries])
  return entries
}

export function addChanges(markdown: string, batch: Listing[]) {
  const title = '## 未发布'
  const additions = batch.filter(
    ({ id }) => !markdown.includes('](https://aizzz.dev/platform/' + id + '/)'),
  )
  if (!additions.length) return markdown
  const lines = additions
    .map(({ id, data }) => '- 新增[' + data.name + '](https://aizzz.dev/platform/' + id + '/)。')
    .join('\n')
  const first = markdown.search(/^## /m)
  if (first < 0) throw Error('更新日志缺少版本标题')
  const rest = markdown.slice(first).replace(/^## 未发布\r?\n\s*/, '')
  return markdown.slice(0, first) + title + '\n\n' + lines + '\n\n' + rest
}
