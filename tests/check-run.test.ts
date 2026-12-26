import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { checkManual, checkNode, fingerprint, verifyBackup } from '../scripts/check-run.ts'
import { publish, r2Uploader } from '../scripts/publish.ts'
import { parseHistory, mergeHistory, type Target } from '../src/lib/history.ts'
import { parseDetail, parseFeed, stateAt } from '../src/lib/feed.ts'
import { hour } from '../src/lib/availability.ts'

const now = Date.now() - 1000
const target: Target = { id: 'sample', kind: 'homepage', url: 'https://example.org/' }
const api: Target = { id: target.id, kind: 'api', url: target.url + 'status' }
const approved = [target, api]
const source = { node: 'test-1', label: '测试节点' }
const saved = mergeHistory(
  [],
  approved.map((target) => ({ target, sample: { at: now, result: 'ok', code: 200 } })),
  now,
  source.node,
)

test('GitHub 仅保留主分支手动入口，定时、PR 和空清单均中止', () => {
  const env = {
    GITHUB_ACTIONS: 'true',
    GITHUB_REF: 'refs/heads/main',
    GITHUB_EVENT_NAME: 'workflow_dispatch',
  }
  checkManual(env, approved)
  for (const event of ['schedule', 'push', 'pull_request'])
    assert.throws(() => checkManual({ ...env, GITHUB_EVENT_NAME: event }, approved))
  assert.throws(() => checkManual({ ...env, GITHUB_REF: 'refs/heads/other' }, approved))
  assert.throws(() => checkManual(env, []))
})

test('节点执行需要独立批准，增减、换址、替换类型和目录穿越均拒绝', () => {
  const env = {
    MONITOR_NODE: source.node,
    MONITOR_LABEL: source.label,
    MONITOR_TARGETS_SHA256: fingerprint(approved),
  }
  assert.deepEqual(checkNode(env, [api, target]), source)
  for (const list of [
    [],
    [target],
    [target, { ...api, url: target.url + 'other' }],
    [target, { ...api, kind: 'homepage' as const }],
    [target, api, api],
  ])
    assert.throws(() => checkNode(env, list))
  for (const override of [
    { GITHUB_ACTIONS: 'true' },
    { MONITOR_NODE: '../other' },
    { MONITOR_TARGETS_SHA256: '' },
    { MONITOR_LABEL: '' },
  ])
    assert.throws(() => checkNode({ ...env, ...override }, approved))
  assert.throws(() => parseHistory(saved, now, 'test-2'))
  assert.throws(() => parseHistory(saved, now))
  assert.throws(() =>
    parseHistory({ version: 1, source: 'GitHub Actions', series: saved.series }, now, source.node),
  )
})

test('恢复前校验原始字节、节点和每个批准入口，停测记录不计入批次', () => {
  const bytes = Buffer.from(JSON.stringify(saved))
  const digest = createHash('sha256').update(bytes).digest('hex')
  assert.deepEqual(verifyBackup(bytes, digest, source.node, [target]), { batch: now, samples: 1 })
  assert.throws(
    () => verifyBackup(Buffer.concat([bytes, Buffer.from(' ')]), digest, source.node, approved),
    /SHA-256/,
  )
  assert.throws(() => verifyBackup(bytes, digest, 'test-2', approved))
  assert.throws(
    () => verifyBackup(bytes, digest, source.node, [target, { ...api, url: target.url }]),
    /缺少批准入口/,
  )
})

test('历史按节点和批次写入，摘要最后切换，旧地址和停测入口不对外发布', async () => {
  const output = new Map<string, string>()
  await publish(source, saved.series, [target], async (key, value) => {
    output.set(key, value)
  })
  const root = 'nodes/test-1/'
  const path = root + 'history/' + now + '/sample-homepage.json'
  assert.deepEqual([...output.keys()], [path, root + 'status.json'])
  const feed = parseFeed(JSON.parse(output.get(root + 'status.json')!), source.node, now)
  const item = feed.entries[0]!
  assert.equal(stateAt(item, now), 'available')
  assert.equal(stateAt(item, now + 12 * hour), 'stale')
  const detail = JSON.parse(output.get(path)!)
  assert.deepEqual(parseDetail(detail, feed, item), saved.series[0])
  for (const change of [
    { node: 'test-2' },
    { batch: now - 1 },
    { entry: { ...detail.entry, url: 'https://old.example.org/' } },
    { entry: { ...detail.entry, samples: [...detail.entry.samples, ...detail.entry.samples] } },
  ])
    assert.throws(() => parseDetail({ ...detail, ...change }, feed, item))
  for (const change of [
    { node: 'test-2' },
    { batch: now + 1 },
    { entries: [item, item] },
    { entries: [{ ...item, state: 'persistent' }] },
  ])
    assert.throws(() => parseFeed({ ...feed, ...change }, source.node, now))
  await assert.rejects(
    publish(source, saved.series, [{ ...target, url: 'https://new.example.org/' }], async () => {}),
  )
})

test('上传中断不发布新摘要，重传不会重新计算观测时间', async () => {
  const written: string[] = []
  await assert.rejects(
    publish(source, saved.series, approved, async (key) => {
      written.push(key)
      if (key.endsWith('-api.json')) throw Error('模拟失败')
    }),
    /模拟失败/,
  )
  assert.equal(written.length, 2)
  assert.ok(written.every((key) => key.includes('/history/' + now + '/')))
})

test('R2 上传拒绝旧管理令牌、缺失的密钥或无效的桶名', () => {
  const base = {
    CLOUDFLARE_ACCOUNT_ID: '1'.repeat(32),
    R2_BUCKET: 'test-bucket',
    CLOUDFLARE_API_TOKEN: 'unused',
  }
  assert.throws(() => r2Uploader(base))
  assert.throws(() => r2Uploader({ ...base, R2_ACCESS_KEY_ID: 'test' }))
  assert.throws(() =>
    r2Uploader({
      ...base,
      R2_ACCESS_KEY_ID: 'test',
      R2_SECRET_ACCESS_KEY: 'test',
      R2_BUCKET: '../test',
    }),
  )
})

test('R2 只重试同一对象，先完整上传历史再切换摘要，连续失败则保留原摘要', async (t) => {
  const env = {
    CLOUDFLARE_ACCOUNT_ID: '1'.repeat(32),
    R2_BUCKET: 'test-bucket',
    R2_ACCESS_KEY_ID: 'test-access',
    R2_SECRET_ACCESS_KEY: 'example-secret',
  }
  const sent: { path: string; body: string }[] = []
  const warn = t.mock.method(console, 'warn', () => {})
  let fail = true
  const put = r2Uploader(env, async (input) => {
    const req = new Request(input)
    sent.push({ path: new URL(req.url).pathname, body: await req.text() })
    if (fail || sent.length === 1)
      throw new TypeError('private', { cause: Object.assign(Error(), { code: 'ETIMEDOUT' }) })
    return new Response()
  })
  await assert.rejects(publish(source, saved.series, [target], put), /ETIMEDOUT/)
  assert.equal(sent.length, 2)
  assert.deepEqual(sent[0], sent[1])
  assert.match(sent[0]!.path, /history\//)
  fail = false
  sent.length = 0
  await publish(source, saved.series, [target], put)
  assert.equal(sent.length, 3)
  assert.deepEqual(sent[0], sent[1])
  assert.match(sent[2]!.path, /status.json$/)
  assert.equal(parseFeed(JSON.parse(sent[2]!.body), source.node, now).batch, now)
  assert.equal(warn.mock.callCount(), 2)
  const http = t.mock.fn(async () => new Response(null, { status: 503 }))
  await assert.rejects(r2Uploader(env, http)('some-key', '{}'), /HTTP 503/)
  assert.equal(http.mock.callCount(), 1)
  const deadline = new AbortController()
  const timeout = t.mock.method(AbortSignal, 'timeout', () => deadline.signal)
  const timedOut = t.mock.fn(async () => {
    deadline.abort()
    throw Object.assign(Error(), { code: 'ETIMEDOUT' })
  })
  await assert.rejects(r2Uploader(env, timedOut)('history', '{}'), /超时/)
  assert.equal(timedOut.mock.callCount(), 1)
  assert.deepEqual(timeout.mock.calls[0]!.arguments, [30000])
})

test('R2 用 S3 签名上传 JSON，接受空响应，拒绝重定向和权限错误', async () => {
  const env = {
    CLOUDFLARE_ACCOUNT_ID: '1'.repeat(32),
    R2_BUCKET: 'test-bucket',
    R2_ACCESS_KEY_ID: 'test-access',
    R2_SECRET_ACCESS_KEY: 'example-secret',
  }
  const key = 'nodes/test-1/status.json'
  const body = JSON.stringify({ label: '公开节点' })
  const put = r2Uploader(env, async (input, init) => {
    const req = new Request(input, init)
    assert.equal(
      req.url,
      'https://' + env.CLOUDFLARE_ACCOUNT_ID + '.r2.cloudflarestorage.com/test-bucket/' + key,
    )
    assert.equal(req.method, 'PUT')
    assert.equal(req.redirect, 'error')
    assert.match(
      req.headers.get('authorization') ?? '',
      /^AWS4-HMAC-SHA256 Credential=test-access\/\d{8}\/auto\/s3\/aws4_request, .*Signature=[a-f0-9]{64}$/,
    )
    assert.equal(req.headers.get('content-type'), 'application/json')
    assert.equal(await req.text(), body)
    return new Response(null, { status: 200 })
  })
  await put(key, body)
  const denied = r2Uploader(env, async () => new Response(null, { status: 403 }))
  await assert.rejects(denied(key, body), /上传失败 .* HTTP 403/)
  const offline = r2Uploader(env, async () => {
    throw new TypeError('secret', {
      cause: new AggregateError(
        ['ETIMEDOUT', 'ENETUNREACH'].map((code) => Object.assign(Error('private'), { code })),
      ),
    })
  })
  await assert.rejects(
    offline(key, body),
    /R2 上传失败 nodes\/test-1\/status.json .*ETIMEDOUT,ENETUNREACH/,
  )
})
