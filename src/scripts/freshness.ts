import { labels, beijingTime, expireAfter, type State } from '../lib/availability'
import type { Reading } from '../lib/feed'
import { monitorUrl } from '../lib/monitor-url'

export async function loadFeed(address = monitorUrl) {
  if (!address) return
  const node = new URL(address).pathname.split('/')[2]!
  const [{ parseFeed }, value] = await Promise.all([import('../lib/feed'), fetchJSON(address)])
  return parseFeed(value, node, Date.now())
}

export async function fetchJSON(url: string) {
  const response = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    cache: 'no-cache',
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw Error('无法获取检测记录')
  return response.json()
}

export function setBadge(badge: HTMLElement, item: Reading) {
  const expires = item.last.at + expireAfter
  const state: State = Date.now() >= expires ? 'stale' : item.state
  let label: string = labels[state]
  if (item.kind === 'api' && state === 'available') label = '入口可达'
  if (
    item.kind === 'homepage' &&
    ['restricted', 'redirect', 'observing', 'temporary', 'persistent'].includes(state)
  )
    label = '官网' + label
  badge.textContent = label
  badge.dataset.state = state
  if (state !== 'stale') badge.dataset.expires = String(expires)
  badge.title =
    (item.last.result === 'missing' ? '最近尝试 · ' : '最近检测 · ') +
    beijingTime(item.last.at) +
    ' 北京时间'
}

export function refreshBadges() {
  let changed = false
  for (const badge of document.querySelectorAll<HTMLElement>('[data-expires]')) {
    if (Date.now() < Number(badge.dataset.expires)) continue
    badge.textContent = labels.stale
    badge.dataset.state = 'stale'
    delete badge.dataset.expires
    const notice = badge.closest('.platform-info')?.querySelector<HTMLElement>('[data-auto-review]')
    if (notice && !badge.closest('[data-kind]')) notice.hidden = true
    changed = true
  }
  return changed
}
