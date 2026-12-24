import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { mkdtemp, readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

test('本地批次默认预览，全批验证后只新增文件，重复运行不覆盖，也不联网发 PR', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'aizzz-listing-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const app = resolve('scripts/listings.ts')
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [app, ...args], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, GITHUB_ACTIONS: '', GH_TOKEN: '' },
    })
  await mkdir(join(cwd, 'data/platforms'), { recursive: true })
  const changelog = join(cwd, 'CHANGELOG.md')
  await writeFile(changelog, '# 更新日志\n\n## v1.0.0\n')
  const draft = run(
    'draft',
    '--homepage',
    'https://one.example.org/',
    '--homepage',
    'https://two.example.org/',
  )
  assert.equal(draft.status, 0, draft.stderr)
  const file = join(cwd, '.monitor/listings/default.json')
  const items = JSON.parse(await readFile(file, 'utf8'))
  assert.equal(items.length, 2)
  for (const [i, row] of items.entries())
    Object.assign(row, {
      id: 'item-' + i,
      name: '示例' + i,
      source: row.homepage,
      description: '示例说明',
      reviewed: true,
      approveHomepage: i === 0 ? row.homepage : '',
    })
  await writeFile(file, JSON.stringify(items))
  assert.notEqual(run('prepare', '--write').status, 0)
  assert.deepEqual(await readdir(join(cwd, 'data/platforms')), [])
  items[1].approveHomepage = items[1].homepage
  await writeFile(file, JSON.stringify(items))
  const preview = run('prepare')
  assert.equal(preview.status, 0, preview.stderr)
  assert.deepEqual(await readdir(join(cwd, 'data/platforms')), [])
  const result = run('prepare', '--write')
  assert.equal(result.status, 0, result.stderr)
  const saved = await readFile(join(cwd, 'data/platforms/item-0.json'), 'utf8')
  assert.equal(JSON.parse(saved).monitor.homepage, items[0].homepage)
  assert.equal(saved.includes('reviewed'), false)
  const log = await readFile(changelog, 'utf8')
  assert.match(log, /item-1/)
  assert.notEqual(run('prepare', '--write').status, 0)
  assert.equal(await readFile(changelog, 'utf8'), log)
  const pr = run('pr')
  assert.equal(pr.status, 0, pr.stderr)
  assert.match(pr.stdout, /item-0/)
  assert.notEqual(run('pr', '--send').status, 0)
})
