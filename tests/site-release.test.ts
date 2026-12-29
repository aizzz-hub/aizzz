import { test, type TestContext } from 'node:test'
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { directoryChanges, tagPublishesSite } from '../scripts/site-changes.ts'

async function releaseRepo(t: TestContext) {
  const original = process.cwd()
  const dir = await mkdtemp(join(tmpdir(), 'aizzz-release-'))
  process.chdir(dir)
  t.after(async () => {
    process.chdir(original)
    await rm(dir, { recursive: true, force: true })
  })
  function git(...args: string[]) {
    return execFileSync('git', args, { encoding: 'utf8' }).trim()
  }
  function commit() {
    git('add', '.')
    git('commit', '--no-gpg-sign', '-qm', 'test')
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.org')
  await mkdir('data/platforms', { recursive: true })
  await mkdir('scripts')
  await mkdir('.github/workflows', { recursive: true })
  await writeFile('package.json', '{"version":"1.0.0"}')
  await writeFile('package-lock.json', '{"version":"1.0.0","packages":{"":{"version":"1.0.0"}}}')
  return { git, commit }
}

test('目录发布支持随平台新增、独立更换或移除 Logo，只允许对应平台的普通图片文件', async (t) => {
  const { git, commit } = await releaseRepo(t)
  await mkdir('public/logos', { recursive: true })
  const record = 'data/platforms/first.json'
  const logo = 'public/logos/first.png'
  const svg = 'public/logos/first.svg'
  const notices = 'public/third-party-notices.txt'
  await writeFile('scripts/site-changes.ts', 'baseline')
  await writeFile('scripts/site-release.ts', 'baseline')
  await writeFile(notices, 'licenses')
  const live = commit()
  await writeFile(notices, 'unrelated')
  assert.throws(() => directoryChanges(live, commit()), /请先发布软件版本/)
  git('checkout', '-q', '--detach', live)
  await writeFile(record, '{}')
  await writeFile(logo, 'original')
  const added = commit()
  assert.deepEqual(directoryChanges(live, added), [record, logo])
  await writeFile(logo, 'replacement')
  const replaced = commit()
  assert.deepEqual(directoryChanges(added, replaced), [logo])
  await rename(logo, svg)
  await writeFile(notices, 'updated')
  const converted = commit()
  assert.deepEqual(directoryChanges(replaced, converted), [logo, svg, notices])
  await rm(svg)
  const removed = commit()
  assert.deepEqual(directoryChanges(converted, removed), [svg])
  await writeFile(logo, 'restored')
  const restored = commit()
  assert.deepEqual(directoryChanges(removed, restored), [logo])
  await rename(record, 'data/platforms/local-only.json')
  assert.deepEqual(directoryChanges(added, replaced), [logo])
  await rename('data/platforms/local-only.json', record)
  const link = git('hash-object', '-w', logo)
  git('update-index', '--cacheinfo', '120000,' + link + ',' + logo)
  const linked = git('commit-tree', git('write-tree'), '-p', restored, '-m', 'link')
  git('restore', '--staged', '--', logo)
  assert.throws(() => directoryChanges(removed, linked), /Logo/)
  for (const file of [
    'public/logos/unknown.png',
    'public/logos/first.js',
    'public/favicon.svg',
    'public/_headers',
    'scripts/site-changes.ts',
    'scripts/site-release.ts',
  ]) {
    await writeFile(file, 'unrelated')
    assert.throws(() => directoryChanges(removed, commit()), /Logo|请先发布软件版本/)
    git('checkout', '-q', '--detach', restored)
  }
})

test('目录发布对照线上提交，允许合批和节点升级，拦截未发布代码、依赖和工作流', async (t) => {
  const { git, commit } = await releaseRepo(t)
  const live = commit()
  assert.deepEqual(directoryChanges(live, live), [])
  assert.throws(() => directoryChanges('main', live), /提交号/)
  await writeFile('scripts/monitor.ts', 'updated')
  await writeFile('package.json', '{"version":"1.0.1"}')
  await writeFile('package-lock.json', '{"version":"1.0.1","packages":{"":{"version":"1.0.1"}}}')
  const first = 'data/platforms/first.json'
  const second = 'data/platforms/second.json'
  await writeFile(first, '{}')
  const batch = commit()
  await writeFile(second, '{}')
  await writeFile('CHANGELOG.md', 'directory')
  const next = commit()
  assert.deepEqual(directoryChanges(live, next), [first, second])
  assert.deepEqual(directoryChanges(batch, next), [second])
  assert.throws(() => directoryChanges(next, batch))
  await rename(first, 'data/platforms/renamed.json')
  assert.throws(() => directoryChanges(next, commit()), /保留平台 ID/)
  git('checkout', '-q', '--detach', next)
  // 用临时提交表示符号链接，不检出到工作区，避免不同系统对文件类型的处理差异。
  const link = git('hash-object', '-w', second)
  git('update-index', '--cacheinfo', '120000,' + link + ',' + first)
  const linked = git('commit-tree', git('write-tree'), '-p', next, '-m', 'link')
  git('restore', '--staged', '--', first)
  assert.throws(() => directoryChanges(next, linked), /保留平台 ID/)
  assert.equal(git('status', '--porcelain'), '')
  for (const file of [
    'astro.config.mjs',
    'package.json',
    'package-lock.json',
    '.github/workflows/check.yml',
  ]) {
    await writeFile(file, '{"packages":{"":{}},"dependencies":{"new":"1"}}')
    const mixed = commit()
    await writeFile(first, mixed)
    assert.throws(() => directoryChanges(next, commit()), /请先发布软件版本/)
    git('checkout', '-q', '--detach', next)
  }
  git('tag', '-a', 'v1.0.0', '-m', 'v1.0.0\n主站发布')
  git('tag', '-a', 'v1.0.1', '-m', 'v1.0.1 [no-site]\n仅升级节点')
  git('tag', 'v1.0.2')
  git('tag', '-a', 'v1.0.4', '-m', 'v1.0.4 [no site]')
  assert.equal(tagPublishesSite('refs/tags/v1.0.0'), true)
  assert.equal(tagPublishesSite('refs/tags/v1.0.1'), false)
  assert.throws(() => tagPublishesSite('refs/tags/v1.0.2'), /附注/)
  assert.throws(() => tagPublishesSite('refs/tags/v1.0.3'), /附注/)
  assert.throws(() => tagPublishesSite('refs/tags/v1.0.4'), /部署范围/)
})
