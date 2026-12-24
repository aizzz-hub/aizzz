import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { beijingDate, isRecent, rotation, searchKey, searchTerm } from '../src/lib/directory.ts'
import { platformSchema, validateDirectory, domains } from '../src/lib/platform.ts'
import { publicPlatform } from '../src/lib/public-directory.ts'

const base = {
  name: '示例',
  description: '仅供测试',
  tags: [],
  homepage: 'https://one.example.org/',
  source: 'https://one.example.org/info',
  resources: [],
  listed: '2026-12-01',
  verified: '2026-12-14',
}
test('下载目录不会绕过归档确认或让资源链接重新指向旧域名', () => {
  for (const access of ['confirm', 'disabled']) {
    const data = platformSchema.parse({
      ...base,
      resources: [{ label: '文档', url: base.source }],
      archive: { date: '2026-12-20', reason: '停运', access },
    })
    const result = publicPlatform({ id: 'alpha', data }, new URL('https://example.org'))
    assert.equal(result.detail, 'https://example.org/platform/alpha/')
    assert.equal(result.domain, 'one.example.org')
    assert.equal(JSON.stringify(result).includes(base.homepage), false)
    assert.equal('homepage' in result, false)
  }
})
test('北京时间跨日后，最近收录只保留当天及前六天', () => {
  const today = beijingDate(new Date('2026-12-14T16:00:00Z'))
  assert.equal(today, '2026-12-15')
  assert.equal(isRecent('2026-12-08', today), false)
  assert.equal(isRecent('2026-12-09', today), true)
  assert.equal(isRecent('2026-12-16', today), false)
  assert.notEqual(rotation(today, 'a'), rotation('2026-12-14', 'a'))
})
test('完整链接与域名产生相同搜索词', () => {
  assert.equal(
    searchKey(' https://www.EXAMPLE.org/pricing?lang=en#info '),
    searchKey('example.org'),
  )
  assert.equal(searchKey('ＡＩ Test-Box'), 'aitestbox')
})
test('拒绝不安全的链接、错误日期与未经定义的字段', () => {
  for (const homepage of [
    'javascript:alert(1)',
    'http://one.example.org/',
    'https://name:secret@example.org/',
    'https://one.example.org/?invite=me',
  ])
    assert.equal(platformSchema.safeParse({ ...base, homepage }).success, false)
  assert.equal(platformSchema.safeParse({ ...base, listed: '2026-02-30' }).success, false)
  assert.equal(platformSchema.safeParse({ ...base, status: '正常' }).success, false)
})
test('主站、备用、跳转和历史域名不能重复归属，也不能重新引流至失效入口', () => {
  const data = platformSchema.parse({
    ...base,
    backups: ['https://alt.example.org/'],
    redirectHosts: ['alias.example.org'],
    former: [{ host: 'old.example.org', reason: '迁址', date: '2026-12-10' }],
  })
  assert.deepEqual(domains(platformSchema.parse(base)), ['one.example.org'])
  assert.deepEqual(domains(data), [
    'one.example.org',
    'alt.example.org',
    'alias.example.org',
    'old.example.org',
  ])
  for (const host of domains(data))
    assert.throws(
      () =>
        validateDirectory([
          { id: 'first', data },
          { id: 'second', data: { ...data, homepage: 'https://www.' + host + '/' } },
        ]),
      /重复使用/,
    )
  assert.throws(
    () =>
      validateDirectory([
        { id: 'first', data: { ...data, source: 'https://old.example.org/notices' } },
      ]),
    /已归档/,
  )
})

test('其他平台不能把已停运平台作为可直达资源', () => {
  const archived = platformSchema.parse({
    ...base,
    archive: { date: '2026-12-15', reason: '停运', access: 'confirm' },
  })
  const active = platformSchema.parse({ ...base, homepage: 'https://new.example.org/' })
  assert.throws(
    () =>
      validateDirectory([
        { id: 'old', data: archived },
        { id: 'new', data: active },
      ]),
    /已归档域名/,
  )
})

test('分享目录地址只保留域名，不能解析的网址不写入历史', () => {
  for (const input of [
    'https://name:secret@www.example.org:8443/secret?token=value#x',
    'example.org/private path?token=a b',
    '//www.example.org?key=abc',
    'https://example.org#secret',
  ])
    assert.equal(searchTerm(input), 'example.org')
  assert.equal(searchTerm('https://bad hostname/path?token=a'), '')
  assert.equal(searchTerm('AI/ML API'), 'AI/ML API')
})

test('迁址和归档后，原域名的子域名不能继续用于任何访问入口', () => {
  const url = 'https://api.docs.old.example.org/'
  const active = platformSchema.parse(base)
  const past = platformSchema.parse({
    ...base,
    homepage: 'https://old.example.org/',
    archive: { date: '2026-12-15', reason: '域名已变更', access: 'disabled' },
  })
  for (const change of [
    { homepage: url },
    { backups: [url] },
    { source: url },
    { resources: [{ label: '文档', url }] },
  ]) {
    assert.throws(
      () =>
        validateDirectory([
          { id: 'active', data: platformSchema.parse({ ...active, ...change }) },
          { id: 'past', data: past },
        ]),
      /已归档域名/,
    )
  }
  const migrated = {
    ...active,
    former: [{ host: 'www.OLD.example.org', date: '2026-12-15', reason: '迁址' }],
  }
  assert.throws(
    () => validateDirectory([{ id: 'active', data: { ...migrated, source: url } }]),
    /已归档域名/,
  )
  assert.doesNotThrow(() =>
    validateDirectory([
      { id: 'active', data: { ...migrated, source: 'https://notold.example.org/' } },
    ]),
  )
})
