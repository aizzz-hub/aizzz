import type { RecordEntry } from './platform.ts'

export function publicPlatform({ id, data }: RecordEntry, site: URL) {
  const { name, homepage, listed, verified, former, archive } = data
  const record = {
    id,
    name,
    listed,
    verified,
    former,
    detail: new URL('/platform/' + id + '/', site).href,
    domain: new URL(homepage).hostname,
  }
  // 下载目录不能绕过归档页的访问确认，也不能给已转售的域名恢复链接。
  if (archive) return { ...record, archive: { date: archive.date, reason: archive.reason } }
  const { description, tags, resources, source, notice, backups, redirectHosts } = data
  return {
    ...record,
    description,
    tags,
    homepage,
    backups,
    redirectHosts,
    resources,
    source,
    notice,
  }
}
