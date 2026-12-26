import { test } from 'node:test'
import assert from 'node:assert/strict'
import worker from '../deploy/cloudflare.ts'
import { cloudflareProbe, workerConfig } from '../scripts/cloudflare.ts'
import { mergeHistory, parseHistory, type Target } from '../src/lib/history.ts'
import { publish } from '../scripts/publish.ts'
import { parseFeed, parseDetail, historyKey } from '../src/lib/feed.ts'
import { dailyHistory, observationState, coverage } from '../src/lib/availability.ts'

const target: Target = { id: 'alpha', kind: 'homepage', url: 'https://alpha.example.org/' }
const config = workerConfig([target])
const env = { PROBE_URL: 'https://check.example.org', PROBE_TOKEN: 'x'.repeat(48) }
const bindings = { ...config.vars, PROBE_TOKEN: env.PROBE_TOKEN }

test('Worker 拒绝未认证、非清单、清单不匹配和外部指定地址，均不访问官网', async (t) => {
  const http = t.mock.method(globalThis, 'fetch', () => {
    throw Error('不应访问网络')
  })
  const headers = {
    authorization: 'Bearer ' + env.PROBE_TOKEN,
    'x-targets-sha256': bindings.TARGETS_SHA256,
  }
  const send = (path: string, custom: Record<string, string> = headers, method = 'POST') =>
    worker.fetch(
      new Request(env.PROBE_URL + '/check/' + path, { method, headers: custom }),
      bindings,
    )
  assert.equal((await send('alpha', {})).status, 404)
  assert.equal((await send('alpha', headers, 'GET')).status, 404)
  assert.equal((await send('alpha?url=https://other.example.org/')).status, 404)
  assert.equal((await send('beta')).status, 404)
  assert.equal((await send('constructor')).status, 404)
  assert.equal((await send('alpha', { ...headers, 'x-targets-sha256': 'old' })).status, 409)
  assert.throws(() => workerConfig([{ ...target, kind: 'api' }]))
  assert.throws(() => cloudflareProbe({ ...env, PROBE_URL: 'http://example.org' }, [target]))
  assert.equal(http.mock.callCount(), 0)
})

test('调度端到 Worker 的凭据不传到官网，按相同规则识别挑战页和跨站跳转', async (t) => {
  const seen: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init: RequestInit) => {
    const request = new Request(url, init)
    if (request.url.startsWith(env.PROBE_URL + '/')) {
      assert.equal(request.redirect, 'error')
      return worker.fetch(request, bindings)
    }
    seen.push(request.url)
    assert.equal(request.headers.has('authorization'), false)
    assert.equal(request.headers.has('x-targets-sha256'), false)
    assert.equal(request.redirect, 'manual')
    assert.equal(request.method, 'GET')
    if (seen.length === 1) return Response.redirect(target.url + 'welcome')
    if (seen.length === 2) return new Response('html', { headers: { 'cf-mitigated': 'challenge' } })
    return Response.redirect('https://other.example.org')
  })
  const observe = cloudflareProbe(env, [target])
  const first = await observe(target)
  assert.equal(first.code, 200)
  assert.equal(first.result, 'restricted')
  assert.equal((await observe(target)).result, 'redirect')
  assert.deepEqual(seen, [target.url, target.url + 'welcome', target.url])
})

test('只有 Worker 到官网的网络失败才记为官网无响应', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init: RequestInit) => {
    if (String(url).startsWith(env.PROBE_URL + '/'))
      return worker.fetch(new Request(url, init), bindings)
    throw new TypeError('fetch failed')
  })
  const sample = await cloudflareProbe(env, [target])(target)
  assert.equal(sample.result, 'failed')
  assert.equal(sample.code, undefined)
})

test('Worker 链路错误、错误入口和损坏的结果不产生平台失败样本', async (t) => {
  const observe = cloudflareProbe(env, [target])
  const responses = [
    new Response(null, { status: 403 }),
    new Response(null, { status: 409 }),
    Response.json({ ...target, sample: { at: 1, result: 'missing' } }),
    Response.json({
      ...target,
      url: 'https://other.example.org/',
      sample: { at: 1, result: 'ok', code: 200 },
    }),
    Response.json({ ...target, sample: { at: 1, result: 'garbage' } }),
    Response.json({ ...target, sample: { at: 1, result: 'ok', code: 503 } }),
  ]
  t.mock.method(globalThis, 'fetch', async () => {
    const response = responses.shift()
    if (!response) throw Error('worker unavailable')
    return response
  })
  const attempts = responses.length + 1
  for (let i = 0; i < attempts; i++) await assert.rejects(observe(target))
})

test('调度端超时只记缺测，后续目标仍可发布，重传保留缺测时间和上次成功', async (t) => {
  const next = { ...target, id: 'beta', url: 'https://beta.example.org/' }
  const approved = [target, next]
  const source = { node: 'cf-test', label: '对照' }
  const observe = cloudflareProbe(env, approved)
  const log = t.mock.method(console, 'warn', () => {})
  const http = t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('/alpha')) throw new DOMException('timeout', 'TimeoutError')
    return Response.json({ ...next, sample: { at: 1, result: 'ok', code: 200 } })
  })
  const gap = await observe(target)
  const ok = await observe(next)
  assert.equal(http.mock.callCount(), 2)
  assert.equal(gap.result, 'missing')
  assert.equal(gap.code, undefined)
  assert.match(log.mock.calls[0]!.arguments.join(' '), /alpha.*Worker.*\d+ms/)
  const now = Date.now()
  const readings = [
    { target, sample: gap },
    { target: next, sample: ok },
  ]
  const prior = { ...target, samples: [{ ...ok, at: gap.at - 1000 }] }
  for (const history of [[], [prior]]) {
    const snapshot = mergeHistory(history, readings, now, source.node)
    const saved = parseHistory(JSON.parse(JSON.stringify(snapshot)), now, source.node)
    const files = new Map<string, string>()
    await publish(source, saved, approved, async (key, body) => {
      files.set(key, body)
    })
    const base = 'nodes/cf-test/'
    const feed = parseFeed(JSON.parse(files.get(base + 'status.json')!), source.node, now)
    assert.deepEqual(
      feed.entries.map((e) => e.state),
      ['missing', 'available'],
    )
    assert.deepEqual(coverage(feed.entries), { checked: 1, available: 1 })
    const first = feed.entries[0]!
    assert.equal(first.last.at, gap.at)
    assert.equal(first.success, history[0]?.samples[0]?.at)
    const detail = JSON.parse(files.get(base + historyKey(feed.batch, first))!)
    const { samples } = parseDetail(detail, feed, first)
    const day = dailyHistory(samples, gap.at).at(-1)!
    assert.equal(day.failed + day.excluded, 0)
    assert.equal(day.missing, 1)
  }
  assert.throws(() =>
    mergeHistory([], [{ target, sample: { ...gap, code: 200 } }], now, source.node),
  )
  assert.equal(
    observationState(
      [{ at: gap.at - 1, result: 'failed' }, gap, { at: gap.at + 1, result: 'failed' }],
      gap.at + 1,
    ),
    'observing',
  )
})

test('Worker 多地址连接超时只记一次缺测，其他复合错误仍中止', async (t) => {
  const observe = cloudflareProbe(env, [target])
  const codes = ['ETIMEDOUT', 'ENETUNREACH']
  t.mock.method(console, 'warn', () => {})
  const http = t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('fetch failed', {
      cause: new AggregateError(codes.map((code) => Object.assign(Error(), { code }))),
    })
  })
  assert.equal((await observe(target)).result, 'missing')
  assert.equal(http.mock.callCount(), 1)
  codes.push('CERT_HAS_EXPIRED')
  await assert.rejects(observe(target))
  assert.equal(http.mock.callCount(), 2)
})

test('连接超时和读取响应超时可继续，非法 JSON 和其他错误仍中止', async (t) => {
  const observe = cloudflareProbe(env, [target])
  const log = t.mock.method(console, 'warn', () => {})
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    if (++calls === 1)
      throw new TypeError('fetch failed', { cause: Object.assign(Error(), { code: 'ETIMEDOUT' }) })
    if (calls === 2)
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new DOMException('timeout', 'TimeoutError'))
          },
        }),
      )
    return new Response('not JSON')
  })
  assert.equal((await observe(target)).result, 'missing')
  assert.equal((await observe(target)).result, 'missing')
  assert.match(log.mock.calls[1]!.arguments.join(' '), /读取/)
  await assert.rejects(observe(target))
})
