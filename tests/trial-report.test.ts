import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { trialReport } from '../scripts/trial-report.ts'
import { mergeHistory, parseHistory, type Target } from '../src/lib/history.ts'

test('手动试跑摘要按当前入口展示两轮样本，不把其他平台的历史算入', () => {
  const target: Target = { id: 'sample', kind: 'homepage', url: 'https://sample.example.org/' }
  const other: Target = { id: 'retired', kind: 'homepage', url: 'https://retired.example.org/' }
  const at = Date.parse('2026-12-15T00:00:00Z')
  const previous = mergeHistory(
    [],
    [target, other].map((target) => ({ target, sample: { at, result: 'ok', code: 200 } })),
    at,
  )
  assert.match(trialReport(previous.series, [target]), /200 \| 可达 \| 0 \| 1/)
  const now = at + 60000
  const restored = parseHistory(JSON.parse(JSON.stringify(previous)), now)
  const next = mergeHistory(
    restored,
    [{ target, sample: { at: now, result: 'restricted', code: 403 } }],
    now,
  )
  const report = trialReport(next.series, [target])
  assert.match(report, /sample \| 官网 \| 2026-12-15 08:01 \| 403 \| 访问受限 \| 1 \| 2/)
  assert.doesNotMatch(report, /retired/)
})
