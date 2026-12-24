import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { platformSchema } from '../src/lib/platform.ts'
import { draftFromIssue, draftFromUrl, reviewBatch, addChanges } from '../scripts/listing.ts'

const original = {
  number: 8,
  title: '[收录] Example',
  state: 'open',
  body: '## 平台名称和官网\n\n官网：https://one.example.org/\n\n## 服务简介\n\n宣传词\n\n## 公开依据\n\n- https://one.example.org/docs',
}
const date = '2026-12-24'
const item = {
  ...draftFromUrl('https://one.example.org/'),
  id: 'example',
  name: '示例',
  description: '公开接口',
  source: 'https://one.example.org/docs',
  reviewed: true,
  approveHomepage: 'https://one.example.org/',
}

test('两版 Issue 都只能生成未审核草稿，草稿不复制外部宣传词或授权字段', () => {
  for (const body of [
    original.body,
    '提交收录\n\n平台名称 — 示例\n\n官网网址 — https://one.example.org/\n\n公开依据 — https://one.example.org/docs\n\n服务简介 — 宣传词\n\n同意未来检测此地址 — https://one.example.org/api',
  ]) {
    const draft = draftFromIssue(8, { ...original, body })
    assert.equal(draft.homepage, item.homepage)
    assert.equal(draft.source, item.source)
    assert.equal(draft.description, '')
    assert.equal(draft.reviewed, false)
    assert.equal(draft.approveHomepage, '')
    assert.equal(draft.issue.number, 8)
    assert.equal(JSON.stringify(draft).includes('/api'), false)
    assert.notEqual(
      draft.issue.digest,
      draftFromIssue(8, { ...original, body: body + '!' }).issue.digest,
    )
  }
  for (const v of [{ state: 'closed' }, { pull_request: {} }, { number: 9 }, { title: '纠错' }])
    assert.throws(() => draftFromIssue(8, { ...original, ...v }))
})

test('手动输入和 Issue 官网规则一致，规范化主机名及默认端口，不能忽略路径或特殊端口', () => {
  for (const url of ['https://One.Example.org', 'https://one.example.org:443/']) {
    assert.equal(draftFromUrl(url).homepage, item.homepage)
    assert.equal(
      draftFromIssue(8, { ...original, body: '官网网址 — ' + url }).homepage,
      item.homepage,
    )
  }
  assert.equal(draftFromUrl('https://例子.org').homepage, new URL('https://例子.org').href)
  for (const url of [
    'https://one.example.org:9000/',
    'https://one.example.org/path/..',
    'https://one.example.org/?token=abc',
  ])
    assert.throws(() => draftFromUrl(url))
})

test('Issue 与自主发现合批，只生成审核过的官网，日志不暴露内部信息', () => {
  const draft = draftFromIssue(8, original)
  const other = {
    ...item,
    id: 'second',
    name: '另一个',
    homepage: 'https://two.example.org/',
    approveHomepage: 'https://two.example.org/',
  }
  const batch = reviewBatch([{ ...item, issue: draft.issue }, other], [], date)
  assert.equal(batch.length, 2)
  assert.deepEqual(batch[0]?.data.monitor, { homepage: item.homepage })
  assert.equal(batch[1]?.data.listed, date)
  assert.equal(JSON.stringify(batch[0]?.data).includes('issue'), false)
  const changelog = addChanges('# 更新日志\n\n## v1.0.0\n', batch)
  assert.match(changelog, /## 未发布/)
  assert.match(changelog, /\/platform\/second\//)
  assert.equal(addChanges(changelog, batch), changelog)
})

test('拒绝未审核、跨目录写入、夹带检测地址、隐私参数、重复 ID 和历史域名', () => {
  const past = {
    id: 'past',
    data: platformSchema.parse({
      name: '旧站',
      description: '已迁移',
      homepage: 'https://past.example.org/',
      source: item.source,
      tags: [],
      resources: [],
      listed: date,
      verified: date,
      former: [{ host: 'one.example.org', date, reason: '迁址' }],
    }),
  }
  assert.throws(() => reviewBatch([item], [past], date))
  assert.throws(() => reviewBatch([item, item], [], date))
  for (const change of [
    { id: '../x' },
    { id: 'past' },
    { id: 'con' },
    { reviewed: false },
    { approveHomepage: false },
    { monitor: { api: 'https://one.example.org/api' } },
    { source: item.source + '?token=x' },
    { resources: [{ label: '注册', url: 'https://two.example.org/?ref=test' }] },
    { homepage: 'https://two.example.org/foo' },
    { name: 'X](https://invalid/)' },
  ]) {
    assert.throws(() =>
      reviewBatch(
        [
          item,
          {
            ...item,
            id: 'second',
            name: '另一个',
            homepage: 'https://two.example.org/',
            approveHomepage: 'https://two.example.org/',
            ...change,
          },
        ],
        [{ ...past, data: { ...past.data, former: [] } }],
        date,
      ),
    )
  }
  for (const link of [
    'http://one.example.org',
    'https://one.example.org/?ref=1',
    'https://user@one.example.org',
    'https://127.0.0.1/',
  ])
    assert.throws(() => draftFromUrl(link))
})

test('主动发现需要单独填写批准的根地址，换站或旧布尔确认不能沿用', () => {
  assert.throws(() => reviewBatch([{ ...item, homepage: 'https://two.example.org/' }], [], date))
  assert.throws(() => reviewBatch([{ ...item, approveHomepage: true }], [], date))
  assert.equal(draftFromUrl(item.homepage).approveHomepage, '')
})

test('导入保留合法括号，截断、含参数或锚点的公开依据均须手动核对', () => {
  const link = 'https://one.example.org/docs/getting_started_(part1)'
  const extract = (text: string) =>
    draftFromIssue(8, { ...original, body: '官网网址 — ' + item.homepage + '\n' + text }).source
  for (const format of [
    link,
    '[官方文档](' + link + ')',
    '<' + link + '>',
    '[https://other.example.org/](' + link + ')',
  ]) {
    assert.equal(extract('公开依据 — ' + format), link)
    assert.equal(extract('## 公开依据\n- ' + format + ' ：文档'), link)
  }
  for (const raw of [
    link + '?token=secret',
    link + '#part1',
    link.slice(0, -1),
    '[文档](' + link,
    link + ' extra',
    'https://u:p@one.example.org/docs',
  ]) {
    assert.equal(extract('公开依据 — ' + raw), '')
  }
  assert.equal(
    extract('## 公开依据\n- ' + link + '?secret=1\n- https://other.example.org/docs'),
    '',
  )
})
