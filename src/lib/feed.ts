import { z } from 'astro/zod'
import { expireAfter, observationState, type State } from './availability.ts'
import {
  lastSuccess,
  nodeId,
  series,
  sampleSchema,
  targetSchema,
  type Series,
  type Target,
} from './history.ts'

const reading = targetSchema.extend({
  last: sampleSchema,
  success: z.int().positive().optional(),
  state: z.enum([
    'available',
    'restricted',
    'redirect',
    'observing',
    'missing',
    'temporary',
    'persistent',
    'review',
    'stale',
  ]),
})
const header = z.strictObject({ version: z.literal(1), node: nodeId, batch: z.int().positive() })
const summary = header.extend({
  label: z.string().trim().min(1).max(40),
  entries: z.array(reading).min(1),
})
const detail = header.extend({ entry: series })
export type Feed = z.infer<typeof summary>
export type Reading = z.infer<typeof reading>

export function summarize(item: Series, batch: number) {
  const last = item.samples.at(-1)!
  return {
    id: item.id,
    kind: item.kind,
    url: item.url,
    last,
    success: lastSuccess(item),
    state: observationState(item.samples, batch),
  }
}

export function parseFeed(value: unknown, node: string, now: number): Feed {
  const data = summary.parse(value)
  if (data.node !== node || data.batch > now) throw Error('节点或批次时间不符')
  const seen = new Set<string>()
  for (const entry of data.entries) {
    const key = entry.id + '/' + entry.kind
    const { last, success, state } = entry
    const single = observationState([last], data.batch)
    if (
      seen.has(key) ||
      last.at > data.batch ||
      (success ?? 0) > last.at ||
      (last.result === 'ok') !== (success === last.at) ||
      (single === 'observing'
        ? !['observing', 'temporary', 'persistent', 'review'].includes(state)
        : single !== state)
    )
      throw Error('摘要记录不一致 ' + key)
    seen.add(key)
  }
  return data
}

export function stateAt(entry: Reading, now: number): State {
  return now - entry.last.at >= expireAfter ? 'stale' : entry.state
}

export function historyKey(batch: number, target: Target) {
  return 'history/' + batch + '/' + target.id + '-' + target.kind + '.json'
}

export function parseDetail(value: unknown, feed: Feed, expected: Reading) {
  const data = detail.parse(value)
  if (data.node !== feed.node || data.batch !== feed.batch) throw Error('历史批次不符')
  const item = data.entry
  let prev = item.previousSuccess ?? 0
  for (const sample of item.samples) {
    if (sample.at <= prev || sample.at > data.batch) throw Error('历史时间无效')
    prev = sample.at
  }
  const actual = summarize(item, data.batch)
  if (
    actual.id !== expected.id ||
    actual.kind !== expected.kind ||
    actual.url !== expected.url ||
    actual.last.at !== expected.last.at ||
    actual.last.result !== expected.last.result ||
    actual.last.code !== expected.last.code ||
    actual.success !== expected.success ||
    actual.state !== expected.state
  )
    throw Error('历史与摘要不一致')
  return item
}
