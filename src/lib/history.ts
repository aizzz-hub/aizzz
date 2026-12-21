import { z } from 'astro/zod'
import { results, validFrom, type Observation } from './availability.ts'
import type { RecordEntry } from './platform.ts'

export const nodeId = z
  .string()
  .max(48)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)

export const targetSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  kind: z.enum(['homepage', 'api']),
  url: z.url({ protocol: /^https$/, hostname: z.regexes.domain }),
})
export const sampleSchema = z
  .strictObject({
    at: z.int().positive(),
    result: z.enum(results),
    code: z.int().min(100).max(599).optional(),
  })
  .refine(
    (sample) => sample.result !== 'missing' || sample.code === undefined,
    '缺测不能带 HTTP 状态码',
  )
export const series = targetSchema.extend({
  previousSuccess: z.int().positive().optional(),
  samples: z.array(sampleSchema).min(1),
})
export type Series = z.infer<typeof series>
export type Target = Pick<Series, 'id' | 'kind' | 'url'>
export function lastSuccess(item: Series) {
  return item.samples.findLast((sample) => sample.result === 'ok')?.at ?? item.previousSuccess
}
const legacy = z.strictObject({
  version: z.literal(1),
  source: z.literal('GitHub Actions'),
  series: z.array(series),
})

const snapshot = z.strictObject({ version: z.literal(2), node: nodeId, series: z.array(series) })
export function parseHistory(input: unknown, now: number, node?: string) {
  const data =
    node === undefined
      ? legacy.parse(input)
      : snapshot.extend({ node: z.literal(nodeId.parse(node)) }).parse(input)
  const seen = new Set<string>()
  for (const item of data.series) {
    const key = item.id + '/' + item.kind
    if (seen.has(key)) throw Error('检测记录重复 ' + key)
    seen.add(key)
    let previous = item.previousSuccess ?? 0
    for (const { at } of item.samples) {
      if (at <= previous || at > now) throw Error('检测时间无效或未按时间递增 ' + key)
      previous = at
    }
  }
  return data.series
}

export function targets(entries: readonly RecordEntry[]) {
  const list: Target[] = []
  for (const { id, data } of entries) {
    if (!data.monitor || data.archive) continue
    for (const kind of ['homepage', 'api'] as const) {
      const url = data.monitor[kind]
      if (url) list.push({ id, kind, url })
    }
  }
  return list
}

export function findSeries(history: Series[], target: Target) {
  return history.find(
    (item) => item.id === target.id && item.kind === target.kind && item.url === target.url,
  )
}

export function mergeHistory(
  history: Series[],
  readings: { target: Target; sample: Observation }[],
  now: number,
  node?: string,
) {
  const start = validFrom(now)
  // 明细按天滚动，保留窗口外最后一次成功的时间，避免长期异常后丢失复核依据。
  const next: Series[] = history.map((item) => ({
    ...item,
    previousSuccess:
      item.samples.findLast((sample) => sample.at < start && sample.result === 'ok')?.at ??
      item.previousSuccess,
    samples: item.samples.filter((s) => s.at >= start),
  }))
  for (const { target, sample } of readings) {
    const match = findSeries(next, target)
    if (match) match.samples.push(sample)
    else {
      const old = next.findIndex((item) => item.id === target.id && item.kind === target.kind)
      if (old !== -1) next.splice(old, 1)
      next.push({ ...target, samples: [sample] })
    }
  }
  const output = {
    ...(node === undefined ? { version: 1, source: 'GitHub Actions' } : { version: 2, node }),
    series: next.filter((item) => item.samples.length),
  }
  parseHistory(output, now, node)
  return output
}
