import { beijingTime, outcomes } from '../src/lib/availability.ts'
import { findSeries, type Series, type Target } from '../src/lib/history.ts'

// 只报告当前批次的目标，避免将停测或已迁址的历史序列计入试跑结果。
export function trialReport(history: Series[], approved: Target[]) {
  const rows = approved.map((target) => {
    const series = findSeries(history, target)
    const latest = series?.samples.at(-1)
    if (!series || !latest) throw Error('缺少本轮检测结果 ' + target.id)
    const endpoint = target.kind === 'homepage' ? '官网' : 'API 入口'
    const columns = [
      target.id,
      endpoint,
      beijingTime(latest.at),
      latest.code ?? '无响应',
      outcomes[latest.result],
      series.samples.length - 1,
      series.samples.length,
    ]
    return '| ' + columns.join(' | ') + ' |'
  })
  return [
    '## 可达性试跑 · ' + rows.length + ' 个入口',
    '',
    '| 平台 ID | 入口 | 北京时间 | HTTP | 本次结果 | 保留的旧样本 | 本轮合计 |',
    '| --- | --- | --- | --- | --- | ---: | ---: |',
    ...rows,
    '',
    '仅统计近 30 个自然日的样本。入口可达不代表模型可用。请确认工作流成功并保存了 reachability 产物。',
    '',
  ].join('\n')
}
