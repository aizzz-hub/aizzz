import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { draftFromIssue, reviewBatch } from '../scripts/listing.ts'
import { verifyPublished, finishIssue, reply, type Github } from '../scripts/listing-release.ts'
import { publicPlatform } from '../src/lib/public-directory.ts'

const issue = {
  number: 7,
  state: 'open',
  title: '[收录] 示例',
  body: '官网：https://one.example.org/',
}
const at = Date.UTC(2026, 11, 24, 10)
const date = '2026-12-24'
function reviewed(comments: ReturnType<typeof comment>[] = []) {
  const draft = draftFromIssue(7, issue, comments)
  return reviewBatch(
    [
      {
        ...draft,
        id: 'one',
        source: 'https://one.example.org/intro',
        description: '示例',
        reviewed: true,
        approveHomepage: draft.homepage,
      },
    ],
    [],
    date,
  )[0]!
}
const item = reviewed()
const older = {
  id: 'two',
  data: {
    ...item.data,
    name: '旧站',
    homepage: 'https://two.example.org/',
    monitor: { homepage: 'https://two.example.org/' },
  },
}
const records = [item, older]
const site = new URL('https://aizzz.dev')
const platform = publicPlatform(item, site)
const current = { at, result: 'ok', code: 200 }
const target = { id: item.id, kind: 'homepage', url: item.data.homepage }
const nodes = ['cn-bj-01', 'cf-01']
function read(
  options: {
    missing?: boolean
    other?: boolean
    broken?: boolean
    metadata?: boolean
    outdatedDetail?: boolean
    partialDirectory?: boolean
    partialFeed?: boolean
    extra?: boolean
    duplicate?: boolean
    wrongOld?: boolean
    swapped?: boolean
    wrongNode?: boolean
    testNodes?: boolean
    oldDown?: boolean
  } = {},
) {
  return async (url: string) => {
    if (url.endsWith('platforms.json'))
      return {
        version: 1,
        platforms: [
          ...(options.partialDirectory ? [] : [publicPlatform(older, site)]),
          { ...platform, name: options.metadata ? '错站' : platform.name },
          ...(options.duplicate ? [platform] : []),
        ].map((p) => JSON.parse(JSON.stringify(p))),
        observations: {
          primary:
            'https://data.aizzz.dev/nodes/' +
            (options.swapped ? 'cf-01' : options.testNodes ? 'test-one' : 'cn-bj-01') +
            '/status.json',
          comparison:
            'https://data.aizzz.dev/nodes/' +
            (options.swapped ? 'cn-bj-01' : options.testNodes ? 'test-two' : 'cf-01') +
            '/status.json',
        },
      }
    if (url === platform.detail) {
      const page = {
        '@type': 'WebPage',
        url: platform.detail,
        about: {
          name: platform.name,
          url: options.outdatedDetail ? 'https://old.example.org/' : item.data.homepage,
        },
      }
      return (
        '<link rel="canonical" href="' +
        platform.detail +
        '"><script type="application/ld+json">' +
        JSON.stringify(page) +
        '</script>'
      )
    }
    const node = new URL(url).pathname.split('/')[2]!
    assert.ok(nodes.includes(node), '不能访问目录自行指定的节点')
    const header = { version: 1, node: options.wrongNode ? 'other' : node, batch: at }
    if (url.endsWith('/status.json')) {
      if (node === 'cf-01' && options.missing) throw Error('缺一个节点')
      const row = { ...target, state: 'available', last: current, success: at }
      const oldRow = {
        ...row,
        id: older.id,
        url: options.wrongOld ? 'https://somewhere.example.org/' : older.data.homepage,
      }
      return {
        ...header,
        label: node,
        entries: [
          { ...row, url: options.other ? 'https://new.example.org/' : target.url },
          ...(options.partialFeed && node === 'cf-01'
            ? []
            : [
                options.oldDown
                  ? {
                      ...oldRow,
                      state: 'restricted',
                      last: { at, result: 'restricted', code: 403 },
                      success: undefined,
                    }
                  : oldRow,
              ]),
          ...(options.extra ? [{ ...oldRow, id: 'third' }] : []),
        ],
      }
    }
    assert.ok(url.endsWith('/one-homepage.json'))
    return { ...header, entry: { ...target, samples: options.broken ? [] : [current] } }
  }
}
test('按公开资料、详情页和双线路同批历史验收，不接受单侧缺测、过期或错误网址', async () => {
  await verifyPublished([item], records, read(), at)
  for (const invalid of [{ missing: true }, { other: true }, { broken: true }, { metadata: true }])
    await assert.rejects(verifyPublished([item], records, read(invalid), at))
  await assert.rejects(verifyPublished([item], records, read(), at + 12 * 3600000))
})
test('一次列出两条线路缺少和多出的目标，便于复核停测及迁址', async () => {
  await assert.rejects(
    verifyPublished([item], records, read({ other: true, wrongOld: true, extra: true }), at),
    /cn-bj-01 .*one, two.*third\/homepage.*\ncf-01 .*one, two.*third\/homepage/,
  )
})
test('主线历史损坏时仍先报告对照线漏测的目标', async () => {
  await assert.rejects(
    verifyPublished([item], records, read({ broken: true, partialFeed: true }), at),
    /cf-01 .*two/,
  )
})
test('详情页沿用相同规范地址但仍指向旧官网时不能通过验收', async () => {
  await assert.rejects(verifyPublished([item], records, read({ outdatedDetail: true }), at))
})
test('校验本版本全量资料、双线目标与固定节点，老站访问受限不等于漏测', async () => {
  await verifyPublished([item], records, read({ oldDown: true }), at)
  for (const invalid of [
    { partialDirectory: true },
    { partialFeed: true },
    { extra: true },
    { duplicate: true },
    { wrongOld: true },
    { swapped: true },
    { wrongNode: true },
    { testNodes: true },
  ]) {
    await assert.rejects(
      verifyPublished([item], records, read(invalid), at),
      (e) => !(e instanceof assert.AssertionError),
    )
  }
})

function comment(id: number, body: string, author = 91) {
  return { id, body, user: { id: author }, updated_at: '2026-12-24T07:00:00Z' }
}
function fixture(comments: ReturnType<typeof comment>[] = []) {
  const source = { ...issue }
  const events: { event: string }[] = []
  const writes: string[] = []
  let interrupt = false
  let afterRead = () => {}
  let afterPost = () => {}
  const github: Github = async (path, method = 'GET', body) => {
    if (method === 'GET') {
      if (path.includes('/comments?')) {
        const page = Number(new URL(path, site).searchParams.get('page'))
        const rows = comments.slice((page - 1) * 100, page * 100)
        afterRead()
        return rows
      }
      if (path.includes('/events?')) {
        const page = Number(new URL(path, site).searchParams.get('page'))
        return events.slice((page - 1) * 100, page * 100)
      }
      assert.equal(path, '/issues/7')
      return { ...source, comments: comments.length }
    }
    writes.push(method)
    if (method === 'POST') {
      const posted = comment(300, String(body?.body), 11)
      comments.push(posted)
      afterPost()
      return posted
    }
    if (interrupt) throw Error('关闭中断')
    assert.equal(body?.state, 'closed')
    assert.equal(body?.state_reason, 'completed')
    source.state = 'closed'
    return {}
  }
  return {
    source,
    comments,
    events,
    writes,
    github,
    interrupt: (yes: boolean) => {
      interrupt = yes
    },
    onRead: (fn: () => void) => {
      afterRead = fn
    },
    onPost: (fn: () => void) => {
      afterPost = fn
    },
  }
}
test('读取评论时正文变化或关闭均阻止发送，回复后出现撤回阻止关单', async () => {
  for (const change of [{ body: issue.body + ' 有新限制' }, { state: 'closed' }]) {
    const f = fixture()
    f.onRead(() => Object.assign(f.source, change))
    if (change.state) await finishIssue(item, 11, f.github)
    else await assert.rejects(finishIssue(item, 11, f.github))
    assert.deepEqual(f.writes, [])
  }
  const f = fixture()
  f.onPost(() => f.comments.push(comment(301, '撤回申请')))
  await assert.rejects(finishIssue(item, 11, f.github))
  assert.deepEqual(f.writes, ['POST'])
})
test('回复成功、关闭中断仅本人可补关，异账号、冒名和重开均留待人工处理', async () => {
  const f = fixture()
  f.source.body = '申请已变更'
  await assert.rejects(finishIssue(item, 11, f.github))
  assert.equal(f.writes.length, 0)
  f.source.body = issue.body
  f.interrupt(true)
  await assert.rejects(finishIssue(item, 11, f.github), /关闭中断/)
  f.interrupt(false)
  await assert.rejects(finishIssue(item, 12, f.github))
  await finishIssue(item, 11, f.github)
  await finishIssue(item, 11, f.github)
  assert.equal(f.comments.length, 1)
  assert.match(f.comments[0]!.body, /platform\/one\//)
  f.source.state = 'open'
  f.events.push(...Array.from({ length: 100 }, () => ({ event: 'labeled' })), { event: 'reopened' })
  await assert.rejects(finishIssue(item, 11, f.github))
  assert.deepEqual(f.writes, ['POST', 'PATCH', 'PATCH'])
  const spoof = fixture([comment(1, reply(item))])
  await assert.rejects(finishIssue(item, 11, spoof.github))
  assert.deepEqual(spoof.writes, [])
})
test('只有审核过的评论可以保留，新增、编辑、删除、第二页异议均暂停操作', async () => {
  const history = Array.from({ length: 101 }, (_, i) => comment(i + 1, '补充说明'))
  const approved = reviewed(history)
  const ok = fixture([...history])
  await finishIssue(approved, 11, ok.github)
  assert.deepEqual(ok.writes, ['POST', 'PATCH'])
  for (const comments of [
    [...history, comment(102, '申请停测')],
    history.slice(1),
    [...history.slice(0, 100), comment(101, '撤回')],
  ]) {
    const f = fixture(comments)
    await assert.rejects(finishIssue(approved, 11, f.github))
    assert.deepEqual(f.writes, [])
  }
})
