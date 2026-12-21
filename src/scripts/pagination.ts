// 12 在桌面三列、平板两列下都能排满，窄屏切换布局时保留同一批结果。
export const pageSize = 12

const summary = document.querySelector<HTMLElement>('.result-bar')!
const mode = document.querySelector<HTMLButtonElement>('#page-mode')!
const steps = document.querySelector<HTMLElement>('.page-step')!
const navigation = document.querySelector<HTMLElement>('.pagination')!
const numbers = document.querySelector<HTMLElement>('#page-numbers')!
const arrows = document.querySelectorAll<HTMLButtonElement>('[data-step]')

export type Page = number | 'all'

export function renderPagination(total: number, page: Page, change: (target: Page) => void) {
  const pages = Math.ceil(total / pageSize)
  summary.hidden = pages <= 1
  navigation.hidden = page === 'all' || pages <= 1
  if (summary.hidden) return

  const range = document.querySelector('#range')!
  steps.hidden = page === 'all'
  mode.textContent = page === 'all' ? '分页浏览' : '显示全部'
  mode.onclick = () => change(page === 'all' ? 1 : 'all')
  if (page === 'all') {
    range.textContent = '共 ' + total + ' 家'
    return
  }
  const start = (page - 1) * pageSize
  range.textContent = start + 1 + '–' + Math.min(start + pageSize, total) + ' / 共 ' + total + ' 家'
  document.querySelector('#page-position')!.textContent = page + ' / ' + pages
  for (const arrow of arrows) {
    arrow.onclick = () => change(page + Number(arrow.dataset.step))
    arrow.disabled = arrow.dataset.step === '-1' ? page === 1 : page === pages
  }
  // 保留首尾页和当前页附近的入口，页数增加也不会挤出手机屏幕。
  const startPage = Math.max(2, Math.min(page - 1, pages - 3))
  numbers.replaceChildren()
  for (let i = 1; i <= pages; i++) {
    if (pages > 7 && i !== 1 && i !== pages && (i < startPage || i > startPage + 2)) {
      if (i === 2 || i === pages - 1) {
        const gap = document.createElement('span')
        gap.textContent = '…'
        gap.setAttribute('aria-hidden', 'true')
        numbers.append(gap)
      }
      continue
    }
    const button = document.createElement('button')
    button.onclick = () => change(i)
    button.textContent = String(i)
    button.setAttribute('aria-label', '第 ' + i + ' 页')
    if (i === page) button.setAttribute('aria-current', 'page')
    numbers.append(button)
  }
}
