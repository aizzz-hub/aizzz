import { createHash } from 'node:crypto'
import { findSeries, nodeId, parseHistory, type Target } from '../src/lib/history.ts'

export function verifyBackup(bytes: Buffer, digest: string, node: string, approved: Target[]) {
  if (createHash('sha256').update(bytes).digest('hex') !== digest)
    throw Error('备份 SHA-256 不匹配')
  const history = parseHistory(JSON.parse(bytes.toString('utf8')), Date.now(), node)
  const active = approved.map((target) => {
    const item = findSeries(history, target)
    if (!item) throw Error('备份缺少批准入口 ' + target.id + '/' + target.kind)
    return item
  })
  return {
    batch: Math.max(...active.map((item) => item.samples.at(-1)!.at)),
    samples: active.reduce((count, item) => count + item.samples.length, 0),
  }
}

export function checkManual(env: NodeJS.ProcessEnv, approved: Target[]) {
  if (
    env.GITHUB_ACTIONS !== 'true' ||
    env.GITHUB_REF !== 'refs/heads/main' ||
    env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
    !approved.length
  )
    throw Error('只允许主分支手动工作流访问已批准目标')
}

// 同时绑定入口类型、ID 和 URL，替换同等数量的目标也需要重新确认。
export function fingerprint(approved: Target[]) {
  return createHash('sha256')
    .update(JSON.stringify(approved.map((t) => [t.id, t.kind, t.url]).sort()))
    .digest('hex')
}

export function checkNode(env: NodeJS.ProcessEnv, approved: Target[]) {
  if (!approved.length || env.MONITOR_TARGETS_SHA256 !== fingerprint(approved))
    throw Error('请核对独立节点的批准清单与摘要')
  return nodeInfo(env)
}

export function nodeInfo(env: NodeJS.ProcessEnv) {
  if (env.GITHUB_ACTIONS) throw Error('独立节点不能在 GitHub Actions 中执行')
  const node = nodeId.parse(env.MONITOR_NODE)
  const label = env.MONITOR_LABEL?.trim()
  if (!label || label.length > 40) throw Error('请配置公开节点名称')
  return { node, label }
}
