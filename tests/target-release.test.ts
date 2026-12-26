import { test } from 'node:test'
import { execFileSync, spawnSync } from 'node:child_process'
import { strict as assert } from 'node:assert'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  activeTargets,
  fetchRelease,
  signedMessage,
  verifyRelease,
} from '../scripts/target-release.ts'
import { workerConfig } from '../scripts/cloudflare.ts'
import worker from '../deploy/cloudflare.ts'
import type { Target } from '../src/lib/history.ts'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const env = {
  MONITOR_NODE: 'test-1',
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

test('定时同步仅重试瞬时连接错误，共用时限，当批和离线重读都拿到新目标', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'aizzz-retry-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'targets.json')
  await writeFile(file, JSON.stringify(snapshot([alpha], 1).release))
  const logs: string[] = []
  for (const level of ['log', 'warn'] as const)
    t.mock.method(console, level, (line: string) => logs.push(line))
  const signals: AbortSignal[] = []
  const http = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, env.MONITOR_TARGETS_URL)
    assert.ok(init.signal)
    signals.push(init.signal)
    if (signals.length === 1)
      throw new TypeError('private', {
        cause: new AggregateError(
          ['ETIMEDOUT', 'ENETUNREACH'].map((code) => Object.assign(Error('sensitive'), { code })),
        ),
      })
    return Response.json(snapshot([alpha, beta], 2).release)
  })
  assert.deepEqual(await activeTargets(env, file, true), [alpha, beta])
  assert.deepEqual(await activeTargets(env, file, false), [alpha, beta])
  assert.equal(http.mock.callCount(), 2)
  assert.equal(signals[0], signals[1])
  const output = logs.join(' ')
  for (const pattern of [
    /test-1/,
    /ETIMEDOUT/,
    /ENETUNREACH/,
    /重试恢复/,
    /版本 2/,
    /目标 2/,
    /ms/,
  ])
    assert.match(output, pattern)
  assert.doesNotMatch(output, /private|sensitive/)
})

test('连续连接失败最多读两次，超时、HTTP、解析、验签、版本错误均不重试', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'aizzz-failed-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'targets.json')
  const baseline = JSON.stringify(snapshot([alpha], 2).release)
  await writeFile(file, baseline)
  const failed = async (): Promise<Response> => {
    throw new TypeError('private', { cause: Object.assign(Error(), { code: 'ECONNRESET' }) })
  }
  const logs: string[] = []
  t.mock.method(console, 'warn', (line: string) => logs.push(line))
  const http = t.mock.method(globalThis, 'fetch', failed)
  await assert.rejects(fetchRelease(env.MONITOR_TARGETS_URL, publicKey))
  assert.equal(http.mock.callCount(), 1)
  const cases: [() => Promise<Response>, number, RegExp][] = [
    [failed, 2, /ECONNRESET/],
    [
      async () => {
        throw new DOMException('private', 'TimeoutError')
      },
      1,
      /超时/,
    ],
    [async () => new Response('private', { status: 503 }), 1, /HTTP 503/],
    [async () => new Response('private'), 1, /解析/],
    [async () => Response.json({ ...snapshot([alpha], 3).release, revision: 4 }), 1, /验签/],
    [async () => Response.json(snapshot([alpha], 1).release), 1, /倒退/],
    [async () => Response.json(snapshot([beta], 2).release), 1, /冲突/],
  ]
  for (const [request, calls, reason] of cases) {
    http.mock.mockImplementation(request)
    http.mock.resetCalls()
    logs.length = 0
    assert.deepEqual(await activeTargets(env, file, true), [alpha])
    assert.equal(http.mock.callCount(), calls)
    assert.equal(await readFile(file, 'utf8'), baseline)
    assert.match(logs.join(' '), reason)
    assert.match(logs.at(-1)!, /缓存.*版本 2.*目标 1/)
    assert.doesNotMatch(logs.join(' '), /private/)
  }
  http.mock.mockImplementation(async () => Response.json(snapshot([beta], 3).release))
  assert.deepEqual(await activeTargets(env, file, true), [beta])
})

test('重传只上传本地同批历史和摘要，不拉清单、不重测、不写入历史', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'aizzz-republish-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const dir = join(cwd, '.monitor', 'test-1')
  await mkdir(dir, { recursive: true })
  const at = Date.now() - 1000
  const bytes = JSON.stringify({
    version: 2,
    node: 'test-1',
    series: [{ ...alpha, samples: [{ at, result: 'ok', code: 200 }] }],
  })
  await writeFile(join(dir, 'history.json'), bytes)
  await writeFile(join(dir, 'targets.json'), JSON.stringify(snapshot([alpha], 1).release))
  await writeFile(
    join(cwd, 'only-put.mjs'),
    `
    globalThis.fetch = async request => {
      if (!(request instanceof Request) || request.method !== 'PUT') process.exit(2)
      console.log('REQUEST',request.method,new URL(request.url).pathname,JSON.parse(await request.text()).batch)
      return new Response()
    }
  `,
  )
  const output = execFileSync(
    process.execPath,
    ['--import', './only-put.mjs', resolve('scripts/monitor.ts'), '--publish'],
    {
      cwd,
      encoding: 'utf8',
      env: {
        ...env,
        MONITOR_LABEL: '测试',
        CLOUDFLARE_ACCOUNT_ID: '1'.repeat(32),
        R2_BUCKET: 'test-bucket',
        R2_ACCESS_KEY_ID: 'test',
        R2_SECRET_ACCESS_KEY: 'test',
      },
    },
  )
  assert.deepEqual(
    output.split(/\r?\n/).filter((line) => line.startsWith('REQUEST')),
    [
      `REQUEST PUT /test-bucket/nodes/test-1/history/${at}/alpha-homepage.json ${at}`,
      `REQUEST PUT /test-bucket/nodes/test-1/status.json ${at}`,
    ],
  )
  assert.equal(await readFile(join(dir, 'history.json'), 'utf8'), bytes)
})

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
test('仅升级 Worker 沿用线上签名和修订号，无需私钥，目标变化或批准值过期时中止', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'aizzz-worker-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  await mkdir(join(cwd, 'data/platforms'), { recursive: true })
  const record = join(cwd, 'data/platforms/alpha.json')
  const data = {
    name: '示例',
    description: '提供语言模型 API 接入。',
    tags: [],
    resources: [],
    homepage: alpha.url,
    source: alpha.url,
    listed: '2026-01-01',
    verified: '2026-01-01',
    monitor: { homepage: alpha.url },
  }
  await writeFile(record, JSON.stringify(data))
  const { release } = snapshot([alpha], 3)
  await writeFile(
    join(cwd, 'mock.mjs'),
    `globalThis.fetch = async () => Response.json(${JSON.stringify(release)})`,
  )
  const approval = '3:' + release.sha256 + ':' + release.sha256
  const run = (...args: string[]) =>
    spawnSync(
      process.execPath,
      ['--import', './mock.mjs', resolve('scripts/targets.ts'), ...args],
      {
        cwd,
        encoding: 'utf8',
        env: { ...process.env, ...env, GITHUB_ACTIONS: '', TARGETS_SIGNING_KEY: '' },
      },
    )
  assert.match(run().stdout, /无需发布/)
  assert.notEqual(run('--worker-only', '--approve', 'expired').status, 0)
  const result = run('--worker-only', '--approve', approval)
  assert.equal(result.status, 0, result.stderr)
  const config = JSON.parse(await readFile(join(cwd, '.monitor/wrangler.json'), 'utf8'))
  assert.equal(config.vars.TARGETS_PROOF.signature, release.signature)
  assert.equal(config.vars.TARGETS_PROOF.revision, 3)
  assert.deepEqual(config.vars.HOMEPAGES, release.homepages)
  await writeFile(
    record,
    JSON.stringify({ ...data, homepage: beta.url, monitor: { homepage: beta.url } }),
  )
  assert.match(run('--worker-only', '--approve', approval).stderr, /检测范围有变化/)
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
