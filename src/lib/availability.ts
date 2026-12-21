import { beijingDate } from './directory.ts'

export const hour = 3600000
const day = 24 * hour
export const expireAfter = 12 * hour
export const labels = {
  available: '官网可达',
  restricted: '访问受限',
  redirect: '跳转待核',
  observing: '待复测',
  temporary: '暂时异常',
  persistent: '持续异常',
  review: '待核实',
  maintenance: '维护中',
  stale: '数据已过期',
  missing: '本轮缺测',
  unknown: '暂未检测',
  archived: '已归档',
} as const
export type State = keyof typeof labels

export function coverage(entries: readonly { state: State }[]) {
  const current = entries.filter(({ state }) =>
    ['available', 'restricted', 'redirect', 'observing', 'temporary', 'persistent'].includes(state),
  )
  return {
    checked: current.length,
    available: current.filter(({ state }) => state === 'available').length,
  }
}

export const results = ['ok', 'failed', 'restricted', 'redirect', 'missing'] as const
export const outcomes = {
  ok: '可达',
  failed: '失败',
  restricted: '访问受限',
  redirect: '跳转待核',
  missing: '缺测',
} as const satisfies Record<(typeof results)[number], string>
export type Observation = { at: number; result: keyof typeof outcomes; code?: number | undefined }

export function validFrom(now: number) {
  return Date.parse(beijingDate(new Date(now)) + 'T00:00:00+08:00') - 29 * day
}

export function beijingTime(at: number) {
  return new Date(at + 8 * hour).toISOString().slice(0, 16).replace('T', ' ')
}

export function observationState(samples: readonly Observation[], now: number): State {
  const last = samples.at(-1)
  if (!last) return 'unknown'
  if (now - last.at >= expireAfter) return 'stale'
  if (last.result === 'ok') return 'available'
  if (last.result !== 'failed') return last.result

  // 只比较真实失败样本的跨度。缺测、停跑、验证页或跳转会中断连续失败。
  let first = last
  for (let i = samples.length - 2; i >= 0; i--) {
    const item = samples[i]!
    if (item.result !== 'failed' || first.at - item.at >= expireAfter) break
    first = item
  }
  if (first === last) return 'observing'
  const span = last.at - first.at
  if (span > 7 * day) return 'review'
  return span >= day ? 'persistent' : 'temporary'
}

export function tier(state: State) {
  if (state === 'available') return 0
  if (state === 'persistent') return 2
  if (state === 'review' || state === 'archived') return 3
  return 1
}

export function dailyHistory(samples: readonly Observation[], now: number) {
  const start = validFrom(now)
  const days = Array.from({ length: 30 }, (_, i) => ({
    date: beijingDate(new Date(start + i * day)),
    success: 0,
    failed: 0,
    excluded: 0,
    missing: 0,
    events: new Array<Observation>(),
  }))
  for (const sample of samples) {
    const entry = days[Math.floor((sample.at - start) / day)]
    if (!entry || sample.at > now) continue
    if (sample.result === 'ok') entry.success++
    else if (sample.result === 'failed') entry.failed++
    else if (sample.result === 'missing') entry.missing++
    else entry.excluded++
    entry.events.push(sample)
  }
  return days
}
