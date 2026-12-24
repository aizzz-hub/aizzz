import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { strict as assert } from 'node:assert'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { activeTargets, signedMessage, verifyRelease } from '../scripts/target-release.ts'
import { workerConfig } from '../scripts/cloudflare.ts'
import worker from '../deploy/cloudflare.ts'
import type { Target } from '../src/lib/history.ts'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const env = {
  MONITOR_TARGETS_URL: 'https://worker.example.org/targets',
  MONITOR_TARGETS_KEY: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
}
const alpha: Target = { id: 'alpha', kind: 'homepage', url: 'https://alpha.example.org/' }
const beta: Target = { id: 'beta', kind: 'homepage', url: 'https://beta.example.org/' }
function snapshot(list: Target[], revision: number) {
  const { vars } = workerConfig(list)
  const signature = sign(null, signedMessage(revision, vars.TARGETS_SHA256), privateKey).toString(
    'base64',
  )
  const proof = { version: 1 as const, revision, signature }
  return {
    release: { ...proof, sha256: vars.TARGETS_SHA256, homepages: vars.HOMEPAGES },
    bindings: { ...vars, PROBE_TOKEN: 'z'.repeat(48), TARGETS_PROOF: proof },
  }
}
test('签名绑定版本、完整清单及官网根路径，拒绝伪造、错误密钥及非法目标', () => {
  const { release } = snapshot([alpha], 1)
  assert.deepEqual(verifyRelease(release, publicKey).approved, [alpha])
  for (const changed of [
    { ...release, revision: 2 },
    { ...release, signature: 'a'.repeat(88) },
    { ...release, homepages: { alpha: beta.url } },
    {
      ...release,
      ...{ sha256: snapshot([beta], 1).release.sha256, homepages: { beta: beta.url } },
    },
    snapshot([{ ...alpha, url: alpha.url + 'private' }], 2).release,
    snapshot([{ ...alpha, url: 'https://127.0.0.1/' }], 2).release,
  ])
    assert.throws(() => verifyRelease(changed, publicKey))
  assert.throws(() => verifyRelease(release, generateKeyPairSync('ed25519').publicKey))
})

test('两条线路读取 Worker 同一签名版本，拒绝倒退和同版篡改，允许再次批准的停测', async (t) => {
  const temp = await mkdtemp(join(tmpdir(), 'aizzz-scope-'))
  t.after(() => rm(temp, { recursive: true, force: true }))
  const files = [join(temp, 'one.json'), join(temp, 'two.json')]
  for (const file of files) await writeFile(file, JSON.stringify(snapshot([alpha], 1).release))
  let active = snapshot([beta, alpha], 2)
  const http = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, env.MONITOR_TARGETS_URL)
    assert.equal(init.redirect, 'error')
    assert.equal(new Headers(init.headers).has('authorization'), false)
    const response = await worker.fetch(new Request(url, init), active.bindings)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await response.clone().json(), active.release)
    return response
  })
  for (const file of files) {
    assert.deepEqual(await activeTargets(env, file, false), [alpha])
    assert.deepEqual(await activeTargets(env, file, true), [alpha, beta])
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), active.release)
  }
  assert.equal(http.mock.callCount(), 2)
  const warn = t.mock.method(console, 'warn', () => {})
  const file = files[0]!
  for (const candidate of [snapshot([alpha], 1), snapshot([beta], 2)]) {
    active = candidate
    assert.deepEqual(await activeTargets(env, file, true), [alpha, beta])
  }
  active = snapshot([beta], 3)
  assert.deepEqual(await activeTargets(env, file, true), [beta])
  http.mock.mockImplementation(async () => {
    throw Error('offline')
  })
  assert.deepEqual(await activeTargets(env, file, true), [beta])
  assert.equal(warn.mock.callCount(), 3)
  await assert.rejects(activeTargets({ ...env, MONITOR_TARGETS_SHA256: 'old' }, file, true))
  await assert.rejects(
    activeTargets({ ...env, PROBE_URL: 'https://other.example.org' }, file, true),
  )
  await writeFile(file, '{}')
  await assert.rejects(activeTargets(env, file, true))
  assert.equal(http.mock.callCount(), 6)
})
test('升级验收只依赖本地签名和原有历史，不需平台目录或上传凭据', async (t) => {
  const temp = await mkdtemp(join(tmpdir(), 'aizzz-install-'))
  t.after(() => rm(temp, { recursive: true, force: true }))
  const history = JSON.stringify({ version: 2, node: 'test-1', series: [] })
  const folder = join(temp, '.monitor', 'test-1')
  await mkdir(folder, { recursive: true })
  const { release } = snapshot([alpha], 1)
  await writeFile(join(folder, 'targets.json'), JSON.stringify(release))
  await writeFile(join(folder, 'history.json'), history)
  const output = execFileSync(
    process.execPath,
    [resolve('scripts/monitor.ts'), '--check-targets'],
    {
      cwd: temp,
      encoding: 'utf8',
      env: { ...env, MONITOR_NODE: 'test-1', MONITOR_LABEL: '测试节点' },
    },
  )
  assert.ok(output.includes(release.sha256))
  assert.equal(await readFile(join(folder, 'history.json'), 'utf8'), history)
})
