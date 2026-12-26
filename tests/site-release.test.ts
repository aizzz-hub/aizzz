import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { directoryChanges, tagPublishesSite } from '../scripts/site-changes.ts'

test('目录发布对照线上提交，允许合批和节点升级，拦截未发布代码、依赖和工作流', async (t) => {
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
