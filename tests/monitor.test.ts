import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  dailyHistory,
  hour,
  observationState,
  validFrom,
  type Observation,
} from '../src/lib/availability.ts'
import {
  mergeHistory,
  parseHistory,
  findSeries,
  targets,
  lastSuccess,
  type Target,
} from '../src/lib/history.ts'
import { platformSchema, validateDirectory } from '../src/lib/platform.ts'
import { probe, publicAddress } from '../src/lib/probe.ts'

const now = Date.parse('2026-12-15T16:00:00Z')
const target: Target = { id: 'example', kind: 'homepage', url: 'https://service.example.org/' }
const record = {
  name: '示例',
  homepage: target.url,
  description: '测试',
  source: target.url,
  tags: [],
  resources: [],
  listed: '2026-12-01',
  verified: '2026-12-12',
}
function sample(hours: number, result: Observation['result'] = 'failed'): Observation {
  return { at: now - hours * hour, result }
}

test('没有观测不推断可达，单次失败、连续异常与恢复分别判定', () => {
  assert.equal(observationState([], now), 'unknown')
  assert.equal(observationState([sample(0)], now), 'observing')
  assert.equal(observationState([sample(6), sample(0)], now), 'temporary')
  const failures = Array.from({ length: 30 }, (_, i) => sample(6 * (29 - i)))
  assert.equal(observationState(failures.slice(-5), now), 'persistent')
  assert.equal(observationState(failures.slice(1), now), 'persistent')
  assert.equal(observationState(failures, now), 'review')
  assert.equal(observationState([...failures, sample(-1, 'ok')], now + hour), 'available')
})
test('停跑、访问受限和跳转不能填补连续失败的时间', () => {
  assert.equal(observationState([sample(24, 'ok')], now), 'stale')
  assert.equal(observationState([sample(30), sample(24), sample(0)], now), 'observing')
  for (const result of ['restricted', 'redirect'] as const) {
    const rows = [sample(12), sample(6, result)]
    assert.equal(observationState(rows, now), result)
    assert.equal(observationState([...rows, sample(0)], now), 'observing')
  }
})
test('按北京时间分日，受限样本不计入成功率分母，缺测留空', () => {
  const days = dailyHistory([sample(2, 'restricted'), sample(1, 'ok'), sample(0)], now)
  assert.equal(days.length, 30)
  assert.equal(days[27]?.events.length, 0)
  assert.equal(days[28]?.success, 1)
  assert.equal(days[28]?.excluded, 1)
  assert.equal(days[29]?.failed, 1)
  assert.equal(days[29]?.date, '2026-12-16')
})
test('只选择明确批准的官网和独立 API 入口，归档即停测，迁址需复核', () => {
  const monitor = { homepage: target.url, api: 'https://api.example.org/status' }
  const approved = platformSchema.parse({ ...record, monitor })
  assert.deepEqual(targets([{ id: 'example', data: platformSchema.parse(record) }]), [])
  assert.deepEqual(
    targets([{ id: 'example', data: approved }]).map((t) => t.url),
    [target.url, monitor.api],
  )
  const archived = platformSchema.parse({
    ...approved,
    archive: { date: '2026-12-15', reason: '转售', access: 'disabled' },
  })
  assert.equal(targets([{ id: 'example', data: archived }]).length, 0)
  assert.throws(() => platformSchema.parse({ ...approved, homepage: 'https://new.example.org/' }))
  assert.throws(() =>
    platformSchema.parse({ ...record, monitor: { ...monitor, api: monitor.api + '?token=demo' } }),
  )
  assert.throws(() =>
    validateDirectory([
      {
        id: 'example',
        data: {
          ...approved,
          former: [{ host: 'api.example.org', date: '2026-12-12', reason: '更换' }],
        },
      },
    ]),
  )
})
test('快照只保留 30 个自然日，按地址和用途隔离，拒绝损坏或乱序的历史', () => {
  const prior = {
    ...target,
    samples: [{ at: validFrom(now) - 1, result: 'ok' as const }, sample(6)],
  }
  const api = { ...target, kind: 'api' as const, url: 'https://api.example.org/status' }
  const output = mergeHistory(
    [prior],
    [
      { target, sample: sample(0, 'ok') },
      { target: api, sample: sample(0) },
    ],
    now,
  )
  const history = parseHistory(output, now)
  assert.equal(findSeries(history, target)?.samples.length, 2)
  assert.equal(findSeries(history, target)?.previousSuccess, validFrom(now) - 1)
  assert.equal(lastSuccess(findSeries(history, target)!), now)
  assert.equal(findSeries(history, api)?.samples.length, 1)
  assert.equal(findSeries(history, { ...target, url: 'https://new.example.org/' }), undefined)
  assert.throws(() => parseHistory({ ...output, series: [prior, prior] }, now))
  for (const samples of [[sample(0), sample(1)], [sample(-1)], [sample(1), sample(1)]]) {
    assert.throws(() => parseHistory({ ...output, series: [{ ...target, samples }] }, now))
  }
})
test('跳转链共用超时预算，解析迟迟未返回也要结束等待', async (t) => {
  const controller = new AbortController()
  t.mock.method(AbortSignal, 'timeout', () => controller.signal)
  const result = await probe(target, async (url) => {
    if (url.pathname === '/') return { code: 302, location: '/home' }
    controller.abort()
    return new Promise<never>(() => {})
  })
  assert.equal(result.result, 'failed')
  assert.equal(result.code, undefined)
})

test('超时与访问受限分开记录，未收到 HTTP 响应时不虚构状态码', async () => {
  const timeout = await probe(target, async () => {
    throw Object.assign(new Error('connect timeout'), { code: 'ETIMEDOUT' })
  })
  assert.equal(timeout.result, 'failed')
  assert.equal(timeout.code, undefined)
  const denied = await probe(target, async () => ({ code: 403 }))
  assert.equal(denied.result, 'restricted')
  assert.equal(denied.code, 403)
})

test('同站跳转最多跟随两次，验证码、登录片段和查询参数不会误报可达', async () => {
  for (const [location, expected] of [
    ['/#/login', 'restricted'],
    ['/sign-in?next=/', 'restricted'],
    ['/captcha/', 'restricted'],
    ['/home?ref=example', 'redirect'],
    ['/#/other', 'redirect'],
  ] as const) {
    let requests = 0
    const reading = await probe(target, async () =>
      ++requests === 1 ? { code: 302, location } : { code: 200 },
    )
    assert.equal(reading.result, expected, location)
    assert.equal(requests, 1)
  }
  const paths: string[] = []
  const reading = await probe(target, async (url) => {
    paths.push(url.pathname)
    return { code: 301, location: '/step' + paths.length }
  })
  assert.deepEqual(paths, ['/', '/step1', '/step2'])
  assert.equal(reading.result, 'redirect')
})

test('仅检查公开 HTTPS 页面，不跟随跨站重定向，不把验证页当成故障', async () => {
  for (const address of [
    '127.0.0.1',
    '10.2.1.3',
    '169.254.169.254',
    '172.31.0.1',
    '192.168.0.2',
    '::1',
    '0.0.0.0',
  ])
    assert.equal(publicAddress(address), false)
  assert.equal(publicAddress('1.1.1.1'), true)
  for (const code of [401, 403, 429, 451])
    assert.equal((await probe(target, async () => ({ code }))).result, 'restricted')
  assert.equal(
    (await probe(target, async () => ({ code: 200, challenge: true }))).result,
    'restricted',
  )
  assert.equal((await probe(target, async () => ({ code: 503 }))).result, 'failed')
  assert.equal(
    (await probe(target, async () => ({ code: 302, location: '/login' }))).result,
    'restricted',
  )
  let calls = 0
  const result = await probe(target, async () => {
    calls++
    return { code: 301, location: 'https://other.example.com/' }
  })
  assert.equal(result.result, 'redirect')
  assert.equal(calls, 1)
  assert.equal(
    (
      await probe(target, async (url) =>
        url.pathname === '/' ? { code: 302, location: '/home' } : { code: 200 },
      )
    ).result,
    'ok',
  )
})
