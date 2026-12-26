import { AwsClient } from 'aws4fetch'
import { requestWithRetry } from './network-error.ts'
import { historyKey, parseFeed, summarize } from '../src/lib/feed.ts'
import { findSeries, type Series, type Target } from '../src/lib/history.ts'

export function r2Uploader(env: NodeJS.ProcessEnv, request = fetch) {
  const {
    CLOUDFLARE_ACCOUNT_ID: account,
    R2_BUCKET: bucket,
    R2_ACCESS_KEY_ID: accessKeyId,
    R2_SECRET_ACCESS_KEY: secretAccessKey,
  } = env
  if (
    !account ||
    !/^[a-f0-9]{32}$/.test(account) ||
    !bucket ||
    !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) ||
    !accessKeyId?.trim() ||
    !secretAccessKey?.trim()
  )
    throw Error('缺少有效的 R2 账户、存储桶或 S3 访问密钥')
  // 只用客户端签名，避免其内置重试与节点策略叠加。
  const client = new AwsClient({ accessKeyId, secretAccessKey, region: 'auto', service: 's3' })
  const base = 'https://' + account + '.r2.cloudflarestorage.com/' + bucket + '/'
  return async (key: string, body: string) => {
    const { attempt } = await requestWithRetry('R2 上传失败 ' + key, 30000, async (signal) => {
      const signed = await client.sign(base + key, {
        method: 'PUT',
        redirect: 'error',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body,
      })
      return request(signed)
    })
    if (attempt === 2) console.log('R2 上传重试恢复 ' + key)
  }
}

export async function publish(
  source: { node: string; label: string },
  history: Series[],
  approved: Target[],
  put: (key: string, body: string) => Promise<void>,
) {
  const active = approved.map((target) => {
    const item = findSeries(history, target)
    if (!item) throw Error('缺少批准入口的历史 ' + target.id)
    return item
  })
  // 使用采样时间标识同一批次。上传重试不改变时间，不延长有效期。
  const batch = Math.max(...active.map((item) => item.samples.at(-1)!.at))
  const feed = parseFeed(
    { version: 1, ...source, batch, entries: active.map((item) => summarize(item, batch)) },
    source.node,
    Date.now(),
  )
  const prefix = 'nodes/' + feed.node + '/'
  // 旧摘要引用的历史在整批上传期间仍然可读。
  for (const entry of active) {
    await put(
      prefix + historyKey(batch, entry),
      JSON.stringify({ version: 1, node: feed.node, batch, entry }),
    )
  }
  await put(prefix + 'status.json', JSON.stringify(feed))
}
