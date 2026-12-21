import { expect, test } from './local'

test('分页保留展示顺序，搜索和排序针对全目录，浏览器返回恢复原页', async ({ page }) => {
  await page.goto('/')
  const cards = page.locator('article:visible')
  const nav = page.getByRole('navigation', { name: '平台分页' })
  const total = Number(await page.locator('.metrics b').first().innerText())
  const pages = Math.ceil(total / 12)
  await expect(cards).toHaveCount(12)
  await expect(nav.getByRole('button', { name: '上一页' })).toBeDisabled()
  const first = await cards.first().getAttribute('data-id')
  await nav.getByRole('button', { name: '下一页' }).click()
  await expect(cards.first()).toBeInViewport()
  await expect(cards.first()).not.toHaveAttribute('data-id', first!)
  await expect(page).toHaveURL(/page=2/)
  const secondPage = await cards.evaluateAll((items) =>
    items.map((el) => el.getAttribute('data-id')),
  )
  await page.getByRole('button', { name: '表格视图' }).click()
  await page.reload()
  await expect(page.locator('#page-position')).toHaveText('2 / ' + pages)
  expect(
    await page
      .locator('tbody tr:visible')
      .evaluateAll((items) => items.map((el) => el.getAttribute('data-id'))),
  ).toEqual(secondPage)
  await page.getByRole('button', { name: '卡片视图' }).click()
  const link = cards.nth(8).getByText('查看详情')
  await link.scrollIntoViewIfNeeded()
  await link.click()
  await expect(page).toHaveURL(/\/platform\//)
  await page.goBack()
  await expect(page).toHaveURL(/page=2/)
  await expect(link).toBeInViewport()
  await nav.getByRole('button', { name: '第 ' + pages + ' 页' }).click()
  await expect(cards).toHaveCount(total - 12 * (pages - 1))
  await expect(nav.getByRole('button', { name: '下一页' })).toBeDisabled()
  await page.locator('.sort summary').click()
  await page.getByRole('button', { name: '名称 A-Z' }).click()
  await expect(page.locator('#page-position')).toHaveText('1 / ' + pages)
  await page.locator('.page-step').getByRole('button', { name: '下一页' }).click()
  await page.getByRole('searchbox').fill('www.nexotoken.net')
  await expect(cards).toHaveCount(1)
  await expect(nav).toBeHidden()
  await expect(page.locator('.result-bar')).toBeHidden()
  await page.getByRole('searchbox').clear()
  await expect(page.locator('#page-position')).toHaveText('1 / ' + pages)
})

test('速览可跨页，关闭时仍停在打开速览的位置', async ({ page }) => {
  await page.goto('/')
  const cards = page.locator('article:visible')
  const last = cards.last().locator('.peek')
  await last.click()
  await page.keyboard.press('ArrowRight')
  const nextName = await page.locator('#quick strong').innerText()
  await page.keyboard.press('Escape')
  await expect(last).toBeFocused()
  await expect(last).toBeInViewport()
  await page
    .getByRole('navigation', { name: '平台分页' })
    .getByRole('button', { name: '下一页' })
    .click()
  await expect(cards.first().locator('.peek strong')).toHaveText(nextName)
})

test('连续浏览、滚动进度和键盘返回顶部', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const top = page.getByRole('button', { name: '回到顶部' })
  await expect(top).toBeHidden()
  const total = Number(await page.locator('.metrics b').first().innerText())
  await page.getByRole('button', { name: '显示全部' }).click()
  await page.reload()
  await expect(page.locator('article:visible')).toHaveCount(total)
  await expect(page.locator('.pagination')).toBeHidden()
  await page.keyboard.press('End')
  await expect(top).toBeVisible()
  await expect
    .poll(() =>
      page
        .locator('#scroll-progress')
        .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a),
    )
    .toBeCloseTo(1, 2)
  await top.focus()
  await page.keyboard.press('Enter')
  await expect(top).toBeHidden()
  await expect(page.locator('h1')).toBeFocused()
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
  await page.getByRole('button', { name: '分页浏览' }).click()
  await expect(page.locator('article:visible')).toHaveCount(12)
  await expect(page.locator('.pagination')).toBeVisible()
})

test('外部地址中的非法页码回到首页，超出范围时显示末页', async ({ page }) => {
  await page.goto('/#page=-4')
  await expect(page.locator('.pagination [aria-current]')).toHaveText('1')
  await page.goto('/#page=999999')
  await expect(page.locator('.pagination [data-step="1"]')).toBeDisabled()
  await expect(page.locator('article:visible').first()).toBeVisible()
})
test('翻页入口滚到屏幕底部时仍可点击', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/#page=2')
  const next = page.locator('.pagination [data-step="1"]')
  await next.evaluate((el) =>
    window.scrollBy(0, el.getBoundingClientRect().bottom - innerHeight + 20),
  )
  await expect(page.locator('#to-top')).toBeVisible()
  await next.click({ timeout: 2500 })
  await expect(page.locator('.pagination [aria-current]')).toHaveText('3')
})
