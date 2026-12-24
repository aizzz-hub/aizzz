import { createHash } from 'node:crypto'
import { z } from 'astro/zod'
import { normalizeHomepage } from '../src/lib/directory.ts'
import {
  homepageSchema,
  platformSchema,
  validateDirectory,
  type RecordEntry,
} from '../src/lib/platform.ts'

const issueRef = z.strictObject({
  number: z.int().positive(),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
})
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
  approveHomepage: z.literal(true),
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
    approveHomepage: false,
  }
}

export function draftFromIssue(number: number, input: unknown) {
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
  const links = (block: string) => block.match(/https:\/\/[^\s<>()[\]，。；）]+/gi) ?? []
  const url = links(text.match(/^官网网址\s*—\s*(.*)$/m)?.[1] ?? intro)[0]
  if (!url) throw Error('无法识别官网，请手工核对后使用 --homepage')
  const sources =
    text.split(/^(?:##\s*公开依据\s*\n|公开依据\s*—\s*)/m)[1]?.split(/^##|^\S+\s*—/m)[0] ?? ''
  const source = links(sources).find((link) => !/[?#@]/.test(link)) ?? ''
  return {
    ...draftFromUrl(url),
    name: text.match(/^平台名称\s*—\s*(.+)$/m)?.[1]?.trim() ?? title.slice(4).trim(),
    source,
    issue: {
      number,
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
        monitor: { homepage },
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
