import { execFileSync } from 'node:child_process'
import { readFile, readdir, writeFile, mkdir, rename, unlink } from 'node:fs/promises'
import { parseArgs, isDeepStrictEqual } from 'node:util'
import { format } from 'prettier'
import { z } from 'astro/zod'
import { beijingDate } from '../src/lib/directory.ts'
import { platformSchema } from '../src/lib/platform.ts'
import { addChanges, draftFromUrl, reviewBatch, type Listing } from './listing.ts'
import {
  captureIssue,
  checkIssue,
  finishIssue,
  reply,
  verifyPublished,
  type Github,
} from './listing-release.ts'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    batch: { type: 'string', default: 'default' },
    issue: { type: 'string', multiple: true },
    homepage: { type: 'string', multiple: true },
    write: { type: 'boolean' },
    send: { type: 'boolean' },
  },
})
const [command] = positionals
const repo = 'aizzz-hub/aizzz'
const directory = 'data/platforms'
const file = '.monitor/listings/' + values.batch + '.json'
const today = beijingDate(new Date())
const json = async (path: string): Promise<unknown> => JSON.parse(await readFile(path, 'utf8'))
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim()

async function request(url: string, init: RequestInit = {}): Promise<unknown> {
  const res = await fetch(url, {
    ...init,
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw Error('HTTP ' + res.status + ' ' + url)
  return res.headers.get('content-type')?.includes('json') ? res.json() : res.text()
}

// 只有维护者显式发送时才使用凭据，且只交给固定的 GitHub API。
const github: Github = async (path, method = 'GET', body) => {
  if (method !== 'GET' && !values.send) throw Error('未授权发送')
  const headers = new Headers({ Accept: 'application/vnd.github+json' })
  if (values.send) {
    if (!process.env.GH_TOKEN) throw Error('发送需要维护者的 GH_TOKEN，去掉 --send 可预览')
    headers.set('Authorization', 'Bearer ' + process.env.GH_TOKEN)
  }
  if (body) headers.set('Content-Type', 'application/json')
  return request('https://api.github.com' + (path === '/user' ? '' : '/repos/' + repo) + path, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
}

async function draft() {
  const entries = (values.homepage ?? []).map(draftFromUrl)
  for (const raw of values.issue ?? []) {
    if (!/^[1-9]\d{0,8}$/.test(raw)) throw Error('请提供数字 Issue 编号')
    const candidate = await captureIssue(Number(raw), github)
    if (!candidate.source)
      console.warn('#' + raw + ' 无法安全提取公开依据，请手动核对并填写干净的 HTTPS 链接。')
    entries.push(candidate)
  }
  if (!entries.length) throw Error('请提供 --issue 编号或 --homepage 官网，支持重复使用')
  await mkdir('.monitor/listings', { recursive: true })
  await writeFile(file, JSON.stringify(entries, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  console.log(
    '已生成 ' +
      entries.length +
      ' 家待审草稿 ' +
      file +
      '。请核实公开资料、申请评论及检测条件，在 approveHomepage 填写批准的官网根地址。',
  )
}

async function prepare(batch: Listing[]) {
  const log = 'CHANGELOG.md'
  const before = await readFile(log, 'utf8')
  const after = addChanges(before, batch)
  const outputs = []
  for (const { id, data } of batch) {
    const entry = {
      name: data.name,
      description: data.description,
      tags: data.tags,
      homepage: data.homepage,
      resources: data.resources.map((r) => (r.login ? r : { label: r.label, url: r.url })),
      source: data.source,
      listed: data.listed,
      verified: data.verified,
      monitor: data.monitor,
    }
    const text = await format(JSON.stringify(entry), { parser: 'json', printWidth: 100 })
    outputs.push({ path: directory + '/' + id + '.json', text })
    console.log(id, text)
  }
  console.log(after.slice(0, after.indexOf('\n## ', after.indexOf('## 未发布') + 1)))
  if (!values.write) {
    console.log('仅预览。确认后追加 --write 写入本地文件。')
    return
  }
  const created: string[] = []
  const temp = log + '.' + process.pid + '.tmp'
  try {
    await writeFile(temp, after, { flag: 'wx' })
    created.push(temp)
    for (const output of outputs) {
      await writeFile(output.path, output.text, { flag: 'wx' })
      created.push(output.path)
    }
    if ((await readFile(log, 'utf8')) !== before) throw Error('更新日志已变动，请重新核对')
    await rename(temp, log)
  } catch (error) {
    await Promise.all(created.map((path) => unlink(path)))
    throw error
  }
  console.log('已生成本地变更。请核对 git diff 和新增文件，合批发布前整理未发布条目。')
}

async function submitPr(batch: Listing[]) {
  const title = '收录 ' + batch.map((item) => item.id).join('、')
  const body = [
    '## 平台与公开依据',
    ...batch.map(
      ({ id, issue, data }) =>
        '- ' + id + ' · <' + data.source + '>' + (issue ? ' · Refs #' + issue.number : ''),
    ),
    '',
    '已核对公开资料及官网检测条件。请检查目录差异、更新日志和自动校验。上线验收后再处理关联申请。',
  ].join('\n')
  console.log(title + '\n' + body)
  if (!values.send) return
  const head = git('branch', '--show-current')
  if (!head || head === 'main' || git('status', '--porcelain'))
    throw Error('需要干净的已提交功能分支')
  const remote = z
    .object({ sha: z.string() })
    .parse(await github('/commits/' + encodeURIComponent(head)))
  if (remote.sha !== git('rev-parse', 'HEAD')) throw Error('远端分支与本地提交不一致')
  const open = await github(
    '/pulls?state=open&base=main&head=' + encodeURIComponent(repo.split('/')[0] + ':' + head),
  )
  const pull = z.object({ html_url: z.url() })
  const existing = z.array(pull).parse(open)[0]
  console.log(
    (existing ?? pull.parse(await github('/pulls', 'POST', { head, base: 'main', title, body })))
      .html_url,
  )
}

async function main() {
  if (
    process.env.GITHUB_ACTIONS ||
    positionals.length !== 1 ||
    !command ||
    !['draft', 'prepare', 'pr', 'finish'].includes(command) ||
    !/^(?!con$|prn$|aux$|nul$|com\d$|lpt\d$)[a-z0-9]+(?:-[a-z0-9]+)*$/.test(values.batch) ||
    (command !== 'draft' && (values.issue || values.homepage)) ||
    (values.write && command !== 'prepare') ||
    (values.send && command !== 'pr' && command !== 'finish')
  )
    throw Error('仅供本地维护。用法见 docs/listing.md')
  if (command === 'draft') return draft()
  const existing = await Promise.all(
    (await readdir(directory))
      .filter((f) => f.endsWith('.json'))
      .map(async (f) => ({
        id: f.slice(0, -5),
        data: platformSchema.parse(await json(directory + '/' + f)),
      })),
  )
  const batch = reviewBatch(await json(file), command === 'prepare' ? existing : [], today)
  for (const item of batch) {
    if (command !== 'prepare') {
      const record = existing.find((e) => e.id === item.id)
      if (
        !record ||
        !isDeepStrictEqual(
          { ...item.data, listed: record.data.listed, verified: record.data.verified },
          record.data,
        )
      )
        throw Error('审核批次与本地目录不匹配 ' + item.id)
      item.data = record.data
    }
    if (
      item.issue &&
      command !== 'finish' &&
      (values.write || values.send) &&
      (await checkIssue(item, github)) === 'closed'
    )
      throw Error('申请已关闭，请重新核对 #' + item.issue.number)
  }
  if (command === 'prepare') return prepare(batch)
  if (command === 'pr') return submitPr(batch)
  await verifyPublished(batch, existing, request)
  console.log('完整目录和双线目标集合一致，本批详情、最新观测及历史已通过验收')
  if (!values.send) {
    for (const item of batch)
      if (item.issue && (await checkIssue(item, github)) === 'pending')
        console.log('回复草稿 #' + item.issue.number + '\n' + reply(item))
    console.log('仅预览，未发送或关闭申请。')
    return
  }
  if (!batch.some((item) => item.issue)) return
  const { id } = z.object({ id: z.int().positive() }).parse(await github('/user'))
  for (const item of batch) await finishIssue(item, id, github)
  console.log('关联申请已处理')
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : '处理失败')
  process.exitCode = 1
})
