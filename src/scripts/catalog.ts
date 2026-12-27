import { beijingDate, isRecent, rotation, searchKey, searchTerm } from '../lib/directory'

import { beijingTime, coverage, tier, labels, type State } from '../lib/availability'
import { refreshBadges, loadFeed, setBadge } from './freshness'
import { monitorUrl } from '../lib/monitor-url'
import { renderInfo } from './observations'
import { loadLogos } from './logos'
import type { Feed } from '../lib/feed'
import { pageSize, renderPagination, type Page } from './pagination'

const filters = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-filter]'))
let filter = 'any'
let feed: Feed | undefined
let failed = false
let loading = !!monitorUrl
const noCoverage = document.querySelector<HTMLElement>('#no-coverage')!
if (loading) noCoverage.textContent = '正在读取检测记录…'
function group(state: State) {
  if (state === 'available') return 'ok'
  if (state === 'redirect' || state === 'restricted') return 'restricted'
  if (state === 'temporary' || state === 'persistent') return 'failure'
  return 'other'
}
function readState(badge: HTMLElement | null): State {
  const raw = badge?.dataset.state
  if (raw && Object.hasOwn(labels, raw)) return raw as State
  return 'unknown'
}

const cards = document.querySelector<HTMLElement>('#cards')!
const table = document.querySelector<HTMLTableElement>('.directory-table')!
const tbody = table.querySelector('tbody')!
const all = document.querySelector<HTMLButtonElement>('#all')!
const recent = document.querySelector<HTMLButtonElement>('#recent')!
const grid = document.querySelector<HTMLButtonElement>('#grid')!
const list = document.querySelector<HTMLButtonElement>('#table')!
const input = document.querySelector<HTMLInputElement>('#search')!
const sortMenu = document.querySelector<HTMLDetailsElement>('.sort')!
const sortTrigger = sortMenu.querySelector('summary')!
const options = Array.from(sortMenu.querySelectorAll('button'))
let order = 'default'

function selectOrder(value: string | null) {
  const selected = options.find((option) => option.value === value) ?? options[0]!
  order = selected.value
  document.querySelector('#sort-label')!.textContent = selected.textContent!.trim()
  for (const option of options) option.setAttribute('aria-pressed', String(option === selected))
}

function closeSort() {
  sortMenu.open = false
  sortTrigger.focus({ preventScroll: true })
}
for (const option of options) {
  option.addEventListener('click', () => {
    selectOrder(option.value)
    closeSort()
    resetPage()
  })
}
sortMenu.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && sortMenu.open) {
    closeSort()
    return
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  event.preventDefault()
  const current = options.findIndex((option) => option === event.target)
  const delta = event.key === 'ArrowDown' ? 1 : -1
  sortMenu.open = true
  const index =
    current < 0
      ? options.findIndex((option) => option.value === order)
      : (current + delta + options.length) % options.length
  options[index]?.focus()
})
document.addEventListener('click', (event) => {
  if (event.target instanceof Node && !sortMenu.contains(event.target)) sortMenu.open = false
})
sortMenu.addEventListener('focusout', (event) => {
  if (event.relatedTarget instanceof Node && !sortMenu.contains(event.relatedTarget))
    sortMenu.open = false
})
const result = document.querySelector<HTMLElement>('#result')!
const empty = document.querySelector<HTMLElement>('.empty')!
const dialog = document.querySelector<HTMLDialogElement>('#quick')!
const previous = document.querySelector<HTMLButtonElement>('#prev')!
const next = document.querySelector<HTMLButtonElement>('#next')!
const body = document.querySelector<HTMLElement>('#quick-body')!

// 两个视图都由同一批静态记录生成，按永久 ID 关联，切换视图时不重新解析资料。
const rows = new Map(Array.from(tbody.rows, (row) => [row.dataset.id, row]))
const entries = Array.from(cards.querySelectorAll<HTMLElement>('article'), (card) => {
  const { id, name, date, archived, keys } = card.dataset
  const row = rows.get(id)
  if (!row || !id || !name || !date || !keys) throw new Error('目录卡片与表格记录不一致')
  const badge = card.querySelector<HTMLElement>('.status')
  return {
    card,
    row,
    id,
    name,
    date,
    archived: archived === 'yes',
    keys,
    badge,
    automatic: readState(badge) === 'unknown',
    state: readState(badge),
  }
})

let filtered = entries
let recentOnly = false
let tableView = false
let current = 0
let page: Page = 1

function changePage(target: Page) {
  page = target
  update()
  document.querySelector('.tools')!.scrollIntoView({ block: 'start' })
  const first = filtered[page === 'all' ? 0 : (page - 1) * pageSize]
  if (first)
    (tableView ? first.row : first.card)
      .querySelector<HTMLButtonElement>('.peek')!
      .focus({ preventScroll: true })
}

function resetPage() {
  if (page !== 'all') page = 1
  update()
}

function update() {
  refreshBadges()
  for (const item of entries) item.state = readState(item.badge)
  document.querySelector('#listed-count')!.textContent = String(
    entries.filter((e) => !e.archived && e.state !== 'review').length,
  )
  if (feed) {
    const { checked, available } = coverage(entries)
    document.querySelector('#available-count')!.textContent = String(available)
    document.querySelector('#checked-count')!.textContent = String(checked)
    document.querySelector<HTMLElement>('#coverage')!.hidden = !checked
    noCoverage.hidden = !!checked
    noCoverage.textContent = '暂无近期检测'
    const link = document.querySelector<HTMLElement>('#pending-link')!
    link.hidden = !entries.some((e) => e.state === 'review' || e.state === 'redirect')
  }
  for (const button of filters)
    button.setAttribute('aria-pressed', String(filter === button.dataset.filter))
  const today = beijingDate(new Date())
  const query = searchKey(input.value)
  const byDate = order === 'date' || (recentOnly && order === 'default')
  filtered = entries.filter((item) => {
    const matched = !!query && item.keys.includes(query)
    if (filter !== 'any' && group(item.state) !== filter) return false
    return item.archived || item.state === 'review'
      ? matched && !recentOnly && filter === 'any'
      : (!query || matched) && (!recentOnly || isRecent(item.date, today))
  })
  filtered.sort((a, b) => {
    if (a.archived !== b.archived) return Number(a.archived) - Number(b.archived)
    if (order === 'name') return a.name.localeCompare(b.name, 'zh')
    if (!byDate && tier(a.state) !== tier(b.state)) return tier(a.state) - tier(b.state)
    if (byDate && a.date !== b.date) return b.date.localeCompare(a.date)
    return rotation(today, a.id) - rotation(today, b.id) || a.id.localeCompare(b.id)
  })
  // 速览和搜索都以完整的有序结果为准，只有列表按页截取。
  if (page !== 'all' && !(loading && filter !== 'any'))
    page = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)))
  const start = page === 'all' ? 0 : (page - 1) * pageSize
  const visible = page === 'all' ? filtered : filtered.slice(start, start + pageSize)
  for (const { card, row } of entries) {
    card.hidden = row.hidden = true
  }
  for (const { card, row } of visible) {
    card.hidden = row.hidden = false
    cards.append(card)
    tbody.append(row)
  }
  cards.hidden = tableView
  table.hidden = !tableView || filtered.length === 0
  empty.hidden = filtered.length !== 0 || (loading && filter !== 'any')
  document.querySelector('#recent-count')!.textContent = String(
    entries.filter((e) => !e.archived && e.state !== 'review' && isRecent(e.date, today)).length,
  )
  for (const [button, pressed] of [
    [all, !recentOnly],
    [recent, recentOnly],
    [grid, !tableView],
    [list, tableView],
  ] as const)
    button.setAttribute('aria-pressed', String(pressed))
  const active = recentOnly ? recent : all
  const other = recentOnly ? all : recent
  delete other.dataset.count
  active.dataset.count = String(filtered.length)
  renderPagination(filtered.length, page, changePage)
  result.textContent =
    '找到 ' +
    filtered.length +
    ' 家平台' +
    (filtered.length > pageSize && page !== 'all' ? '，第 ' + page + ' 页' : '')
  // 搜索词只放在片段，避免随 HTTP 请求发往服务器。
  const hash = new URLSearchParams()
  if (recentOnly) hash.set('mode', 'recent')
  if (tableView) hash.set('view', 'table')
  if (order !== 'default') hash.set('sort', order)
  if (filter !== 'any') hash.set('status', filter)
  if (page !== 1) hash.set('page', String(page))
  const term = searchTerm(input.value)
  if (term) hash.set('q', term)
  history.replaceState(null, '', location.pathname + (hash.size ? '#' + hash.toString() : ''))
}
function restore() {
  const params = new URLSearchParams(location.hash.slice(1))
  filter =
    loading || feed
      ? (filters.find((button) => button.dataset.filter === params.get('status'))?.dataset.filter ??
        'any')
      : 'any'
  recentOnly = params.get('mode') === 'recent' || location.hash === '#recent'
  tableView = params.get('view') === 'table'
  input.value = searchTerm(params.get('q') ?? '').slice(0, 256)
  const value = params.get('page')
  const number = Number(value)
  page = value === 'all' ? 'all' : Number.isSafeInteger(number) && number > 0 ? number : 1
  selectOrder(params.get('sort'))
  update()
}
function preview(index: number) {
  const item = filtered[index]
  if (!item) return
  current = index
  const template = item.card.querySelector('template')!
  body.replaceChildren(template.content.cloneNode(true))
  loadLogos(body)
  renderInfo(body.querySelector<HTMLElement>('.platform-info')!, feed, failed)
  document.querySelector('#counter')!.textContent = index + 1 + ' / ' + filtered.length
  previous.disabled = index === 0
  next.disabled = index === filtered.length - 1
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
}
for (const { card, row, id } of entries) {
  const button = card.querySelector<HTMLButtonElement>('.peek')!
  const fallback = card.querySelector<HTMLAnchorElement>('.fallback')!
  button.append(...fallback.childNodes)
  fallback.remove()
  button.hidden = false
  const open = () => preview(filtered.findIndex((e) => e.id === id))
  button.addEventListener('click', open)
  row.querySelector('.peek')!.addEventListener('click', open)
}
loadLogos(document)
dialog.addEventListener('click', (e) => {
  if (e.target !== dialog) return
  const rect = dialog.getBoundingClientRect()
  if (e.clientX < rect.left || e.clientY < rect.top) dialog.close()
})
previous.onclick = () => preview(current - 1)
next.onclick = () => preview(current + 1)
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (dialog.open) {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      preview(current + (e.key === 'ArrowLeft' ? -1 : 1))
    }
  } else if (e.key === '/' && e.target !== input) {
    e.preventDefault()
    input.focus()
    input.select()
  }
})
all.onclick = () => {
  recentOnly = false
  resetPage()
}
recent.onclick = () => {
  recentOnly = true
  resetPage()
}
grid.onclick = () => {
  tableView = false
  update()
}
list.onclick = () => {
  tableView = true
  update()
}
document.querySelector('#reset')!.addEventListener('click', () => {
  input.value = ''
  filter = 'any'
  recentOnly = false
  selectOrder('default')
  resetPage()
  input.focus()
})
for (const button of filters) {
  button.onclick = () => {
    filter = button.dataset.filter ?? 'any'
    resetPage()
  }
}
input.addEventListener('input', resetPage)
window.addEventListener('hashchange', () => {
  if (location.hash !== '#main') restore()
})
restore()
async function applyFeed() {
  feed = await loadFeed().catch(() => undefined)
  loading = false
  failed = !feed
  let latest = 0
  for (const entry of entries) {
    const { card, row, id, badge } = entry
    const item = feed?.entries.find(
      (e) => e.id === id && e.kind === 'homepage' && e.url === card.dataset.homepage,
    )
    if (!item) {
      if (feed && entry.automatic && badge) {
        badge.textContent = labels.unknown
        row.querySelector<HTMLElement>('.status')!.textContent = labels.unknown
      }
      continue
    }
    latest = Math.max(latest, item.last.at)
    if (entry.automatic && badge) {
      setBadge(badge, item)
      setBadge(row.querySelector<HTMLElement>('.status')!, item)
    }
    const seen = row.querySelector<HTMLElement>('.seen')!
    seen.textContent = item.success
      ? '最近可达 ' + beijingTime(item.success).slice(5)
      : '无成功记录'
    seen.hidden = false
  }
  if (feed && latest) {
    document.querySelector('.status-filters')!.removeAttribute('hidden')
    document.querySelector('#node-label')!.textContent = feed.label
    document.querySelector('.monitor-row')!.removeAttribute('hidden')
    document.querySelector('#last-check')!.textContent =
      '最近检测 · ' + beijingTime(latest) + ' 北京时间'
  } else {
    noCoverage.textContent = failed ? '检测数据暂不可用' : '暂无检测数据'
    feed = undefined
    filter = 'any'
  }
  // 摘要迟到时保留正在浏览的速览对象和上下页顺序，关闭后再重新排序。
  if (dialog.open) {
    renderInfo(body.querySelector<HTMLElement>('.platform-info')!, feed, failed)
    dialog.addEventListener('close', update, { once: true })
  } else update()
}
if (monitorUrl) {
  void applyFeed()
  window.setInterval(() => {
    if (refreshBadges()) {
      if (dialog.open) dialog.addEventListener('close', update, { once: true })
      else update()
    }
  }, 60000)
}
document.querySelector<HTMLElement>('.tools')!.hidden = false

const progress = document.querySelector<HTMLElement>('#scroll-progress')!
function updateProgress() {
  const distance = document.documentElement.scrollHeight - innerHeight
  const ratio = distance > 0 ? Math.min(1, Math.max(0, scrollY / distance)) : 0
  progress.style.transform = 'scaleX(' + ratio + ')'
}
window.addEventListener('scroll', updateProgress, { passive: true })
window.addEventListener('resize', updateProgress)
// 切换视图或搜索时文档高度会改变，即使没有触发滚动事件。
new ResizeObserver(updateProgress).observe(document.body)
