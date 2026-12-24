const day = 86_400_000
export function beijingDate(now: Date) {
  return new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10)
}
export function isRecent(listed: string, today: string) {
  const age = Date.parse(today) - Date.parse(listed)
  return age >= 0 && age < 7 * day
}

// 日期和平台 ID 决定组内顺序，过滤与切换视图不会改变相对位置。
export function rotation(date: string, id: string) {
  let hash = 2166136261
  for (const char of date + '/' + id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  return hash >>> 0
}
export function normalize(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s._-]+/g, '')
}

// 先排除路径和参数，避免 URL 规范化把 /path/.. 等输入悄悄改成根地址。
export function normalizeHomepage(value: string) {
  if (!/^https:\/\/[^/\\?#@\s]+\/?$/i.test(value) || !URL.canParse(value)) return
  const url = new URL(value)
  return url.port ? undefined : url.href
}

// 目录地址可能被复制分享，不能把粘贴的网址、访问参数和凭据原样写入历史记录。
export function searchTerm(value: string) {
  const text = value.trim()
  if (!text) return ''
  const hasScheme = /^[a-z][\w+.-]*:\/\//i.test(text)
  const looksLikeLink =
    hasScheme || text.startsWith('//') || /[?#@=]/.test(text) || /^[^\s/]+\.[^\s/]+\//.test(text)
  if (!looksLikeLink) return text
  try {
    const url = new URL(hasScheme ? text : 'https://' + text.replace(/^\/\//, ''))
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) return ''
    return url.hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

export function searchKey(value: string) {
  return normalize(searchTerm(value).replace(/^www\./i, ''))
}
