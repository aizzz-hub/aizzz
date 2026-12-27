import { beijingTime, dailyHistory, labels, outcomes, type Observation } from '../lib/availability'
import type { Feed, Reading } from '../lib/feed'
import { comparisonUrl, monitorUrl } from '../lib/monitor-url'
import { fetchJSON, loadFeed, refreshBadges, setBadge } from './freshness'

function describe(sample: Observation) {
  if (sample.result === 'missing') return '缺测 · 节点通信超时'
  return outcomes[sample.result] + ' · ' + (sample.code ? 'HTTP ' + sample.code : '无响应')
}

function renderDays(section: HTMLElement, samples: Observation[]) {
  const days = dailyHistory(samples, Date.now())
  const content = section.querySelector('.days')!
  const template = section.querySelector('template')!
  let success = 0,
    valid = 0,
    missing = 0,
    skipped = 0
  const lastDate = beijingTime(samples.at(-1)!.at).slice(0, 10)
  for (const day of days) {
    success += day.success
    valid += day.success + day.failed
    skipped += day.excluded
    missing += day.missing
    const label =
      day.date +
      ' · ' +
      ([
        day.success && day.success + ' 次可达',
        day.failed && day.failed + ' 次失败',
        day.excluded && day.excluded + ' 次未计入',
        day.missing && day.missing + ' 次缺测',
      ]
        .filter(Boolean)
        .join('，') || '无样本')
    const fragment = document.importNode(template.content, true)
    const input = fragment.querySelector('input')!
    input.checked = day.date === lastDate || (lastDate < days[0]!.date && day === days.at(-1))
    input.title = label
    input.setAttribute('aria-label', label)
    input.dataset.day = day.date.slice(8)
    if (day.failed) input.dataset.tone = 'bad'
    else if (day.excluded) input.dataset.tone = 'limit'
    else if (day.success) input.dataset.tone = 'good'
    else input.dataset.tone = day.missing ? 'missing' : 'none'
    const info = fragment.querySelector('.day-info')!
    info.querySelector('b')!.textContent = label
    for (const sample of day.events.toReversed()) {
      const line = document.createElement('div')
      line.textContent = beijingTime(sample.at).slice(-5) + ' · ' + describe(sample)
      info.append(line)
    }
    content.append(fragment)
  }
  section.querySelector('[data-ratio]')!.textContent = valid
    ? success + ' / ' + valid + ' 次可达'
    : '无有效样本'
  section.querySelector('.ends span')!.textContent = days[0]!.date.slice(5)
  section.querySelector('.ends span:last-child')!.textContent = days.at(-1)!.date.slice(5)
  section.querySelector('[data-stats]')!.textContent =
    '选择日期查看记录。' +
    (missing ? missing + ' 次缺测。' : '') +
    (skipped ? skipped + ' 次受限或跳转未计入。' : '')
  section.querySelector<HTMLElement>('.history')!.hidden = false
}

async function loadDays(section: HTMLElement, feed: Feed, item: Reading) {
  const message = section.querySelector<HTMLElement>('[data-load]')!
  try {
    const { parseDetail, historyKey } = await import('../lib/feed')
    const address = section.dataset.comparison ? comparisonUrl : monitorUrl
    const value = await fetchJSON(new URL(historyKey(feed.batch, item), address).href)
    renderDays(section, parseDetail(value, feed, item).samples)
    message.hidden = true
  } catch {
    message.textContent = '历史记录暂时无法加载，请稍后刷新。'
  }
}

let comparison: Promise<Feed | undefined> | undefined

async function showComparison(info: HTMLElement, message: HTMLElement) {
  message.hidden = false
  message.textContent = '正在读取对照节点记录…'
  comparison ??= loadFeed(comparisonUrl).catch(() => undefined)
  const feed = await comparison
  if (!info.isConnected) return
  const section = info.querySelector<HTMLElement>('[data-comparison]')!
  const item = feed?.entries.find(
    (e) => e.id === info.dataset.platform && e.kind === 'homepage' && e.url === section.dataset.url,
  )
  if (!feed || !item) {
    message.textContent = feed ? '对照节点暂无该官网记录。' : '对照节点数据暂时无法加载。'
    return
  }
  message.hidden = true
  renderReading(section, feed, item)
}

export function renderInfo(info: HTMLElement, feed: Feed | undefined, failed = false) {
  const placeholder = info.querySelector<HTMLElement>('[data-placeholder]')
  if (!placeholder) return
  const message = info.querySelector<HTMLElement>('[data-comparison-message]')
  if (message && !message.textContent) void showComparison(info, message)
  for (const section of info.querySelectorAll<HTMLElement>(
    '.observations:not([data-comparison])',
  )) {
    const { kind, url } = section.dataset
    const item = feed?.entries.find(
      (e) => e.id === info.dataset.platform && e.kind === kind && e.url === url,
    )
    if (!item || !feed) {
      if (kind === 'homepage' && feed && !info.dataset.manual)
        info.querySelector<HTMLElement>('.status')!.textContent = labels.unknown
      if (kind === 'homepage')
        placeholder.querySelector('p')!.textContent = failed
          ? '检测数据暂时无法加载。'
          : feed
            ? '暂无检测记录。'
            : '正在读取检测记录…'
      continue
    }
    if (kind === 'homepage') {
      placeholder.hidden = true
      if (!info.dataset.manual) {
        const badge = info.querySelector<HTMLElement>('.status')!
        setBadge(badge, item)
        const notice = info.querySelector<HTMLElement>('[data-auto-review]')!
        notice.hidden = badge.dataset.state !== 'review'
        if (!notice.hidden)
          notice.textContent =
            '待核实 · 官网连续检测失败超过 7 天，尚未确认停运。访问前请核对域名。'
      }
    }
    renderReading(section, feed, item)
  }
}

function renderReading(section: HTMLElement, feed: Feed, item: Reading) {
  section.hidden = false
  if (comparisonUrl && item.kind === 'homepage') {
    section.querySelector('h2')!.textContent = '官网 · ' + feed.label
  }
  setBadge(section.querySelector<HTMLElement>('.status')!, item)
  const latest = section.querySelector('.latest')
  const warning = section.querySelector<HTMLElement>('[data-warning]')!
  const source =
    comparisonUrl && item.kind === 'homepage'
      ? section.dataset.comparison
        ? '对照节点'
        : '主节点'
      : feed.label
  warning.textContent =
    item.last.result === 'missing'
      ? '本轮未取得结果，无法判断该地址是否可达。'
      : item.last.result === 'restricted'
        ? '检测节点访问受限，你的网络可能仍可访问。'
        : item.last.result === 'redirect'
          ? '跳转目标尚未核实，登录或充值前请确认域名。'
          : ''
  warning.hidden = !warning.textContent
  if (latest) {
    const result =
      item.last.result === 'ok' && item.last.code ? 'HTTP ' + item.last.code : describe(item.last)
    latest.textContent = [source, beijingTime(item.last.at) + ' 北京时间', result].join(' · ')
    if (item.success && item.success !== item.last.at)
      latest.textContent += ' · 最近可达 ' + beijingTime(item.success)
    return
  }
  if (item.last.result === 'missing') section.querySelector('dt')!.textContent = '最近尝试'
  section.querySelector('[data-time]')!.textContent = beijingTime(item.last.at)
  section.querySelector<HTMLElement>('[data-last-reachable]')!.hidden =
    item.success === item.last.at
  section.querySelector('[data-success]')!.textContent = item.success
    ? beijingTime(item.success)
    : '记录内暂无'
  section.querySelector('[data-source]')!.textContent = source + ' · 北京时间'
  void loadDays(section, feed, item)
}

export async function loadDetail() {
  const info = document.querySelector<HTMLElement>('.platform-info')!
  if (!info.querySelector('.observations')) return
  renderInfo(info, undefined)
  const feed = await loadFeed().catch(() => undefined)
  renderInfo(info, feed, !feed)
  if (feed || comparisonUrl) window.setInterval(refreshBadges, 60000)
}

export async function loadReview() {
  const panel = document.querySelector<HTMLElement>('#review')
  if (!panel || !monitorUrl) return
  const feed = await loadFeed().catch(() => undefined)
  if (!feed) {
    const note = document.createElement('p')
    note.textContent = '自动检测清单暂时无法加载。'
    panel.append(note)
    panel.hidden = false
    return
  }
  const { stateAt } = await import('../lib/feed')
  const update = () => {
    for (const line of panel.querySelectorAll<HTMLElement>('[data-homepage]')) {
      const item = feed.entries.find(
        (e) => e.id === line.dataset.id && e.kind === 'homepage' && e.url === line.dataset.homepage,
      )
      const state = item && stateAt(item, Date.now())
      line.hidden = state !== 'review' && state !== 'redirect'
      line.querySelector('span')!.textContent =
        state === 'redirect' ? '跳转目标需核对' : '官网连续检测失败超过 7 天'
    }
    panel.hidden = !panel.querySelector('p:not([hidden]) a')
  }
  update()
  if (location.hash === '#review' && !panel.hidden) panel.scrollIntoView()
  window.setInterval(update, 60000)
}
