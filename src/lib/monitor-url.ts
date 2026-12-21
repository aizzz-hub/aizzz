// 只接受公开摘要地址。浏览器不会读取运行节点的上传配置。
export const monitorUrl: string = import.meta.env.PUBLIC_MONITOR_URL?.trim() ?? ''
export const comparisonUrl: string = import.meta.env.PUBLIC_MONITOR_COMPARE_URL?.trim() ?? ''
for (const address of [monitorUrl, comparisonUrl]) {
  if (!address) continue
  const url = new URL(address)
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash ||
    !/^\/nodes\/[a-z0-9]+(?:-[a-z0-9]+)*\/status\.json$/.test(url.pathname)
  )
    throw Error('节点摘要应为 HTTPS 的 /nodes/<节点 ID>/status.json 地址')
}
if (
  comparisonUrl &&
  (!monitorUrl || new URL(comparisonUrl).pathname === new URL(monitorUrl).pathname)
)
  throw Error('对照节点需要配置不同 ID 的主节点')
