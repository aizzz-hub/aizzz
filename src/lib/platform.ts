import { z } from 'astro/zod'

const publicUrl = z.url({ protocol: /^https$/, hostname: z.regexes.domain }).refine((value) => {
  const url = new URL(value)
  return !url.username && !url.password && !url.port
}, '链接只能使用不带凭据和自定义端口的 HTTPS 地址')

export const homepageSchema = publicUrl.refine(
  (value) => new URL(value).origin + '/' === value,
  '请填写以 / 结尾的官网根地址',
)
const label = z.string().trim().min(1).max(40)
export const platformSchema = z
  .strictObject({
    name: label,
    description: z.string().trim().min(1).max(120),
    tags: z.array(label).max(6),
    homepage: homepageSchema,
    backups: z.array(homepageSchema).default([]),
    // 仍由平台使用的跳转域名只用于搜索和查重，不作为备用入口。
    redirectHosts: z.array(z.string().regex(z.regexes.domain)).optional(),
    former: z
      .array(
        z.strictObject({
          host: z.string().regex(z.regexes.domain),
          date: z.iso.date(),
          reason: label,
        }),
      )
      .default([]),
    resources: z.array(
      z.strictObject({ label, url: publicUrl, login: z.boolean().default(false) }),
    ),
    source: publicUrl,
    listed: z.iso.date(),
    verified: z.iso.date(),
    // 显式复写已审核的官网，避免迁址后沿用旧目标的授权和历史。
    monitor: z
      .strictObject({
        homepage: homepageSchema,
        api: publicUrl
          .refine((value) => !/[?#]/.test(value), '检测入口不能包含查询参数或片段')
          .optional(),
      })
      .optional(),
    notice: z
      .strictObject({
        kind: z.enum(['review', 'maintenance']),
        reason: label,
        date: z.iso.date(),
        source: publicUrl,
      })
      .optional(),
    archive: z
      .strictObject({ date: z.iso.date(), reason: label, access: z.enum(['confirm', 'disabled']) })
      .optional(),
  })
  .refine((p) => !p.monitor || p.monitor.homepage === p.homepage, '迁址后需重新核对检测目标')
  .refine((p) => p.monitor?.api !== p.homepage, 'API 入口不能与官网相同')
  .refine((p) => !p.archive || !p.notice, '归档时移除复核或维护提示')
  .refine((p) => p.listed <= p.verified, '资料核实日期不能早于首次收录')

export type Platform = z.infer<typeof platformSchema>
export type RecordEntry = { id: string; data: Platform }

export function domains(p: Platform) {
  return [p.homepage, ...p.backups]
    .map((url) => new URL(url).hostname)
    .concat(
      p.redirectHosts ?? [],
      p.former.map((entry) => entry.host),
    )
}

function hostKey(host: string) {
  return host.toLowerCase().replace(/^www\./, '')
}

// 旧域名仍需指向原平台的历史记录，防止新记录占用或资源链接绕开归档状态。
export function validateDirectory(entries: RecordEntry[]) {
  const owners = new Map<string, string>()
  const retired = new Set<string>()
  for (const { id, data } of entries) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw new Error('无效的平台标识 ' + id)
    for (const host of domains(data)) {
      const domain = hostKey(host)
      if (owners.has(domain))
        throw new Error(id + ' 与 ' + owners.get(domain) + ' 重复使用域名 ' + domain)
      owners.set(domain, id)
      if (data.archive) retired.add(domain)
    }
    for (const { host } of data.former) retired.add(hostKey(host))
  }
  for (const { id, data } of entries) {
    if (data.archive?.access === 'disabled') continue
    // 旧域名易主后，下属的文档站和备用站也可能随之转移。按 DNS 标签匹配，避免误伤同后缀的其他站点。
    const links = data.archive
      ? [data.homepage]
      : [data.homepage, ...data.backups, data.source, ...data.resources.map((r) => r.url)]
    if (!data.archive && data.monitor?.api) links.push(data.monitor.api)
    if (data.notice) links.push(data.notice.source)
    for (const url of links) {
      const host = hostKey(new URL(url).hostname)
      for (const old of retired) {
        if ((!data.archive && host === old) || host.endsWith('.' + old)) {
          throw new Error(id + ' 的链接指向已归档域名 ' + url)
        }
      }
    }
  }
}
