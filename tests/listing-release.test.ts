import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { draftFromIssue, reviewBatch } from '../scripts/listing.ts'
import { verifyPublished, finishIssue, type Github } from '../scripts/listing-release.ts'
import { publicPlatform } from '../src/lib/public-directory.ts'

const issue = {
  number: 7,
  state: 'open',
  title: '[收录] 示例',
  body: '官网：https://one.example.org/',
}
const item = reviewBatch(
  [
    {
      ...draftFromIssue(7, issue),
      id: 'one',
      source: 'https://one.example.org/intro',
      description: '示例',
      reviewed: true,
      approveHomepage: true,
    },
  ],
  [],
  '2026-12-24',
)[0]!
const at = Date.UTC(2026, 11, 24, 10)
const platform = JSON.parse(JSON.stringify(publicPlatform(item, new URL('https://aizzz.dev'))))
const current = { at, result: 'ok', code: 200 }
const target = { id: item.id, kind: 'homepage', url: item.data.homepage }
const nodes = ['primary', 'comparison']
function read(
  options: {
    missing?: boolean
    old?: boolean
    other?: boolean
    broken?: boolean
    metadata?: boolean
    outdatedDetail?: boolean
  } = {},
) {
  return async (url: string) => {
    if (url.endsWith('platforms.json'))
      return {
        version: 1,
        platforms: [{ ...platform, name: options.metadata ? '错站' : platform.name }],
        observations: {
          primary: 'https://data.aizzz.dev/nodes/primary/status.json',
          comparison: 'https://data.aizzz.dev/nodes/comparison/status.json',
        },
      }
    if (url === platform.detail) {
      const page = {
        '@type': 'WebPage',
        url: platform.detail,
        about: {
          name: platform.name,
          url: options.outdatedDetail ? 'https://old.example.org/' : platform.homepage,
        },
      }
      return (
        '<link rel="canonical" href="' +
        platform.detail +
        '">' +
        '<script type="application/ld+json">' +
        JSON.stringify(page) +
        '</script>'
      )
    }
    const node = nodes.find((n) => url.includes('/nodes/' + n + '/'))
    assert.ok(node)
    const header = { version: 1, node, batch: at }
    if (url.endsWith('/status.json')) {
      if (node === 'comparison' && options.missing) throw Error('缺一个节点')
      return {
        ...header,
        label: node,
        entries: [
          {
            ...target,
            url: options.other ? 'https://new.example.org/' : target.url,
            state: 'available',
            last: current,
            success: at,
          },
        ],
      }
    }
    return { ...header, entry: { ...target, samples: options.broken ? [] : [current] } }
  }
}
test('按公开资料、详情页和双线路同批历史验收，不接受单侧缺测、过期或错误网址', async () => {
  await verifyPublished([item], read(), at)
  for (const invalid of [{ missing: true }, { other: true }, { broken: true }, { metadata: true }])
    await assert.rejects(verifyPublished([item], read(invalid), at))
  await assert.rejects(verifyPublished([item], read(), at + 12 * 3600000))
})
test('详情页沿用相同规范地址但仍指向旧官网时不能通过验收', async () => {
  await assert.rejects(verifyPublished([item], read({ outdatedDetail: true }), at))
})

test('读取申请评论期间改动正文或关闭申请，不发送完成通知', async () => {
  for (const changed of [
    { ...issue, body: issue.body + ' 有新限制' },
    { ...issue, state: 'closed' },
  ]) {
    let source = issue
    const writes: string[] = []
    const github: Github = async (path, method = 'GET') => {
      if (method !== 'GET') writes.push(method)
      if (!path.includes('/comments')) return source
      source = changed
      return []
    }
    if (changed.state === 'closed') await finishIssue(item, 'owner', github)
    else await assert.rejects(finishIssue(item, 'owner', github))
    assert.deepEqual(writes, [])
  }
})
test('收尾检查 Issue 更新，回复成功但关闭失败时可以重试，外部用户不能伪造已回复', async () => {
  const comments: { body: string; user: { login: string } }[] = []
  let source = { ...issue }
  let writes = 0
  const github: Github = async (path, method = 'GET', body) => {
    if (method === 'GET') return path.includes('/comments') ? comments : source
    writes++
    if (method === 'POST') {
      comments.push({ body: String(body?.body), user: { login: 'owner' } })
      return {}
    }
    if (writes === 2) throw Error('关闭中断')
    assert.equal(body?.state, 'closed')
    assert.equal(body?.state_reason, 'completed')
    source = { ...source, state: 'closed' }
    return {}
  }
  source.body = '申请已变更'
  await assert.rejects(finishIssue(item, 'owner', github))
  assert.equal(writes, 0)
  source = { ...issue }
  await assert.rejects(finishIssue(item, 'owner', github), /关闭中断/)
  assert.equal(comments.length, 1)
  await finishIssue(item, 'owner', github)
  await finishIssue(item, 'owner', github)
  assert.equal(writes, 3)
  assert.match(comments[0]!.body, /platform\/one\//)
  source = { ...issue }
  comments[0]!.user.login = 'outsider'
  await finishIssue(item, 'owner', github)
  assert.equal(comments.length, 2)
})
