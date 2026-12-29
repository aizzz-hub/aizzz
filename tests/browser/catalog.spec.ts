import { readdirSync, readFileSync } from 'node:fs'
import { test, expect } from './local'

if (process.env.RELEASE === 'true') {
  test('发布版本使用正式反馈入口和两份独立摘要，数据离线时仍能直达官网', async ({ page }) => {
    const repo = process.env.PUBLIC_GITHUB_REPOSITORY
    for (const [path, template] of [
      ['/submit/', 'listing'],
      ['/correct/', 'correction'],
    ] as const) {
      await page.goto(path)
      await expect(page.locator('#draft a[href*="issues/new"]')).toHaveAttribute(
        'href',
        `${repo}/issues/new?template=${template}.md`,
      )
    }

    const requests = new Set<string>()
    page.on('request', (request) => requests.add(request.url()))
    await page.goto('/platform/nexotoken/')
    await expect(page.getByRole('link', { name: /访问 NexoToken/ })).toHaveAttribute(
      'href',
      'https://www.nexotoken.net/',
    )
    await expect
      .poll(() => [...requests])
      .toEqual(
        expect.arrayContaining([
          process.env.PUBLIC_MONITOR_URL,
          process.env.PUBLIC_MONITOR_COMPARE_URL,
        ]),
      )
    await expect(page.getByText('对照节点数据暂时无法加载。')).toBeVisible()
  })
}

test('域名搜索、排序、视图及详情地址可复现', async ({ page }) => {
  await page.goto('/')
  const search = page.getByRole('searchbox')
  await search.fill('https://www.nexotoken.net/pricing')
  await expect(page.locator('article:visible')).toHaveCount(1)
  await page.getByText('默认排序', { exact: true }).first().click()
  await page.getByRole('button', { name: '名称 A-Z' }).click()
  await page.getByRole('button', { name: '表格视图' }).click()
  await page.reload()
  await expect(page.locator('tbody tr:visible')).toHaveCount(1)
  await expect(page.locator('#sort-label')).toHaveText('名称 A-Z')
  await page.getByRole('link', { name: '详情', exact: true }).click()
  await expect(page).toHaveURL(/\/platform\/nexotoken\/$/)
  await expect(page.getByRole('link', { name: /访问 NexoToken/ })).toHaveAttribute(
    'href',
    'https://www.nexotoken.net/',
  )
  await page.goBack()
  await expect(search).toHaveValue('nexotoken.net')
  await search.fill('不存在的平台XYZ')
  await page.getByRole('button', { name: '清空筛选' }).click()
  await expect(page.locator('tbody tr:visible').first()).toBeVisible()
})
test('卡片主体打开速览并保持地址，详情链接进入独立页', async ({ page }) => {
  await page.goto('/')
  const cards = page.locator('article:visible')
  const secondName = await cards.nth(1).locator('.peek strong').innerText()
  const before = page.url()
  // 选取卡片简介区域，覆盖主体点击与下方独立链接两种入口。
  await cards.first().click({ position: { x: 60, y: 94 } })
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await page.getByRole('button', { name: '下一家' }).click()
  await expect(dialog.locator('strong')).toHaveText(secondName)
  await expect(page).toHaveURL(before)
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('button', { name: '上一家' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  await cards.first().getByText('查看详情').click()
  await expect(page).toHaveURL(/\/platform\//)
  await page.getByRole('main').getByRole('link', { name: '信息纠错' }).click()
  await expect(page.getByRole('link', { name: '查看检测规则' })).toHaveCount(0)
  await expect(page.getByText(/申请调整或停止检测/)).toBeVisible()
  await expect(page.locator('[name=platform]')).not.toHaveValue('')
  await page.getByLabel('公开依据').fill('https://example.org/source')
  await page.getByLabel('更正说明').fill('更新官网地址')
  await page.getByRole('button', { name: '生成草稿' }).click()
  await expect(page.getByLabel('草稿内容')).toHaveValue(/更新官网地址/)
  await expect(page.getByLabel('草稿内容')).not.toHaveValue(/收录与检测说明/)
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
  })
  await page.getByRole('button', { name: '复制正文' }).click()
  await expect(page.locator('#draft [role=status]')).toContainText('请手动复制')
  const selected = await page
    .locator('#draft textarea')
    .evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))
  expect(selected).toBe(await page.getByLabel('草稿内容').inputValue())
})
test('主题可切换，窄屏布局不横向滚动', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /切换浅色/ }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', /dark|light/)
  for (const width of [320, 390, 701, 720, 1024, 1320]) {
    await page.setViewportSize({ width, height: 844 })
    for (const name of ['表格视图', '卡片视图']) {
      await page.getByRole('button', { name }).click()
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        width + ' ' + name,
      ).toBeLessThanOrEqual(0)
    }
  }
})
test('手机卡片和表格完整显示名称与域名', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/#page=all')
  for (const view of ['卡片视图', '表格视图']) {
    await page.getByRole('button', { name: view }).click()
    const labels = page.locator('.identity:visible strong, .identity:visible .host')
    await expect(labels.first()).toBeVisible()
    expect(
      await labels.evaluateAll((els) =>
        els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
      ),
    ).toEqual([])
  }
  await page.goto('/#q=router.aionclaw.ai&view=table')
  const row = page.locator('tbody tr:visible')
  await expect(row.locator('.avatar')).toBeVisible()
  const host = row.locator('.host')
  await expect(host).toHaveText('router.aionclaw.ai')
  expect(await host.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(
    await host.evaluate((el) => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)),
  ).toBeCloseTo(1, 1)
})
test('直接打开的目录无需脚本即可访问官网与详情', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ javaScriptEnabled: false, baseURL: baseURL! })
  const logoRequests: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/logos/')) logoRequests.push(request.url())
  })
  try {
    await page.goto('/')
    await expect(page.locator('article:visible a.visit').first()).toBeVisible()
    const card = page.locator('article[data-id=magic666]')
    await expect(card.locator('.avatar')).toHaveText('即')
    await expect(card.locator('.avatar img')).toBeHidden()
    await card.getByText('查看详情').click()
    await expect(page).toHaveURL(/\/platform\/magic666\//)
    await expect(page.locator('main .avatar')).toBeVisible()
    await expect(page.locator('main .avatar')).toHaveText('即')
    await expect(page.locator('main .avatar img')).toBeHidden()
    expect(logoRequests).toEqual([])
    await expect(page.getByRole('link', { name: /访问 即刻AI/ })).toBeVisible()
    for (const region of ['banner', 'contentinfo'] as const) {
      const brand = page.getByRole(region).getByRole('link', { name: 'AIZZZ 首页' })
      await expect(brand).toBeVisible()
      await expect(brand).toHaveAttribute('href', '/')
    }
    const license = page.getByRole('contentinfo').getByRole('link', { name: '版权与许可' })
    await license.focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/about\/#license$/)
    const section = page.locator('#license')
    await expect(section.getByRole('link', { name: 'AGPL-3.0-only' })).toBeVisible()
    await expect(section.getByRole('link', { name: 'CC BY 4.0' })).toBeVisible()
    await section.getByRole('link', { name: '第三方许可声明' }).click()
    await expect(page.locator('body')).toContainText('Lucide Icons and Contributors')
    await expect(page.locator('body')).toContainText('Cole Bemis')
  } finally {
    await page.close()
  }
})

test('申请入口和公开规则说明多模态平台与纯媒体服务的区别', async ({ page }) => {
  await page.goto('/submit/')
  await expect(page.getByText(/通用语言模型 API/)).toBeVisible()
  await expect(page.getByText(/仅提供.*媒体/)).toBeVisible()
  await page.getByRole('link', { name: '查看收录标准' }).click()
  await expect(page.locator('#listing')).toContainText('同时提供')
  await expect(page.locator('#listing')).toContainText('3D')
  await expect(page.locator('#listing')).toContainText('没有独立模型 API')
})

test('用户输入只用于本地草稿，公开链接拒绝带凭据的地址', async ({ page }) => {
  await page.goto('/submit/')
  await expect(page.getByRole('link', { name: '查看检测规则' })).toHaveAttribute(
    'href',
    '/rules/#monitor',
  )
  await expect(page.getByText(/平台运营方或其授权代表提交收录申请/)).toBeVisible()
  await expect(page.getByText(/普通用户推荐的平台由我们独立审核/)).toBeVisible()
  const initial = page.url()
  await page.getByLabel('平台名称').fill('样例')
  const homepage = page.getByLabel('官网网址')
  await homepage.fill('https://name:password@example.org/')
  await page.getByLabel('公开依据').fill('https://example.org/about')
  await page.getByLabel('服务简介').fill('公开说明')
  await page.getByRole('button', { name: '生成草稿' }).click()
  await expect(page.getByLabel('草稿内容')).not.toBeVisible()
  await homepage.fill('https://example.org/')
  await page.getByRole('button', { name: '生成草稿' }).click()
  await expect(page.getByLabel('草稿内容')).toHaveValue(/公开说明/)
  const draft = await page.getByLabel('草稿内容').inputValue()
  expect(draft).toContain('已阅读并接受上述检测规则')
  expect(draft).toContain('申请调整或停止检测')
  const template = readFileSync('.github/ISSUE_TEMPLATE/listing.md', 'utf8')
  expect(template).toMatch(/^labels: .*申请收录/m)
  expect(template).toContain('通用语言模型 API')
  const noticeStart = draft.indexOf('收录与检测说明')
  expect(noticeStart).toBeGreaterThanOrEqual(0)
  const notice = draft.slice(noticeStart)
  expect(notice.split('\n')[0]).toBe('收录与检测说明')
  expect(template.replaceAll('\r\n', '\n')).toContain(`## ${notice}\n\n[查看检测规则]`)
  await expect(page).toHaveURL(initial)
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: (value: string) => {
          document.body.dataset.copied = value
        },
      },
    })
  })
  await page.getByRole('button', { name: '复制正文' }).click()
  await expect(page.locator('#draft [role=status]')).toHaveText('正文已复制。')
  expect(await page.locator('body').getAttribute('data-copied')).toBe(draft)
  await expect(page).toHaveURL(initial)
  const link = page.locator('#draft a')
  const repo = await page.locator('header a.git').getAttribute('href')
  if (repo?.startsWith('https://github.com/')) {
    await expect(link).toHaveAttribute('href', repo + '/issues/new?template=listing.md')
  } else {
    await expect(link).toHaveAttribute('href', '/about/#github')
  }
  await homepage.fill('https://new.example.org/')
  await expect(page.getByLabel('草稿内容')).not.toBeVisible()
  await page.getByRole('button', { name: '生成草稿' }).click()
  await expect(page.locator('#draft [role=status]')).toBeEmpty()
})

test('运营者可以单独说明未来健康检查范围，推荐人不代为授权', async ({ page }) => {
  await page.goto('/submit/')
  const role = page.getByLabel('提交身份')
  const health = page.getByLabel('公开健康检查地址')
  await expect(health).toBeHidden()
  await page.getByLabel('平台名称').fill('示例网关')
  const homepage = page.getByLabel('官网网址')
  await homepage.fill('https://Example.org:443')
  await page.getByLabel('公开依据').fill('https://example.org/docs')
  await page.getByLabel('服务简介').fill('提供公开文档')
  await role.selectOption('operator')
  const generate = page.getByRole('button', { name: '生成草稿' })
  const output = page.getByLabel('草稿内容')
  await generate.click()
  await expect(output).toHaveValue(/平台运营方/)
  await expect(output).toHaveValue(/官网网址 — https:\/\/example\.org\//)
  await expect(output).not.toHaveValue(/同意未来检测此地址/)
  await health.fill('https://example.org/health?token=secret')
  await generate.click()
  await expect(output).toBeHidden()
  await health.fill('https://example.org/health')
  await generate.click()
  await expect(output).toBeHidden()
  await page.getByRole('checkbox', { name: /同意未来检测此地址/ }).check()
  await generate.click()
  await expect(output).toHaveValue(/同意未来检测此地址.*https:\/\/example.org\/health/)
  await homepage.fill('https://new.example.org:8888/')
  await generate.click()
  await expect(output).toBeHidden()
  await homepage.fill('https://new.example.org/')
  await expect(output).toBeHidden()
  await expect(health).toHaveValue('')
  await expect(page.getByRole('checkbox', { name: /同意未来检测此地址/ })).not.toBeChecked()
  await health.fill('https://127.0.0.1/health')
  await page.getByRole('checkbox', { name: /同意未来检测此地址/ }).check()
  await generate.click()
  await expect(output).toBeHidden()
  await role.selectOption('reader')
  await expect(output).toBeHidden()
  await generate.click()
  await expect(output).toHaveValue(/普通用户推荐/)
  await expect(output).not.toHaveValue(/example.org\/health|同意未来检测此地址/)
  await role.selectOption('delegate')
  await expect(health).toHaveValue('')
  await expect(page.getByRole('checkbox', { name: /同意未来检测此地址/ })).not.toBeChecked()
  expect(new URL(page.url()).search).toBe('')
})

test('排序菜单可通过键盘、点选和外部点击操作', async ({ page }) => {
  await page.goto('/')
  const trigger = page.locator('.sort summary')
  await trigger.focus()
  await trigger.press('ArrowDown')
  await expect(page.getByRole('button', { name: '默认排序' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(trigger).toContainText('最新收录')
  await expect(trigger).toBeFocused()
  await trigger.click()
  await expect(page.getByRole('button', { name: '最新收录' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.keyboard.press('Escape')
  await expect(page.locator('.options')).not.toBeVisible()
  await trigger.click()
  await page.getByRole('heading', { level: 1 }).click()
  await expect(page.locator('.options')).not.toBeVisible()
})
test('规则页向下滚动后可用键盘回到标题，保留原章节链接', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/rules/')
  const button = page.getByRole('button', { name: '回到顶部' })
  await expect(button).toBeHidden()
  await page.getByRole('navigation', { name: '本页章节' }).getByText('检测').click()
  await expect(button).toBeVisible()
  await button.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
  await expect(button).toBeHidden()
  await expect(page).toHaveURL(/\/rules\/#monitor$/)
})

test('卡片和表格按目录文件展示 Logo，无图时保留文字头像', async ({ page }) => {
  const files = readdirSync('public/logos')
  await page.goto('/#page=all')
  for (const view of ['卡片视图', '表格视图']) {
    await page.getByRole('button', { name: view }).click()
    const entries = await page.locator('[data-id]:visible').evaluateAll((items) =>
      items.map((item) => ({
        id: item.getAttribute('data-id'),
        fallback: item.querySelector('.avatar')?.textContent,
        images: Array.from(item.querySelectorAll('.avatar img'), (img) => img.getAttribute('src')),
      })),
    )
    expect(entries.length).toBeGreaterThan(0)
    for (const { id, fallback, images } of entries) {
      const file = files.find((name) => name.startsWith(id + '.'))
      expect(fallback).toMatch(/\S/)
      expect(images).toEqual(file ? ['/logos/' + file] : [])
    }
  }
})

test('平台标识在卡片、速览、表格与详情中一致，加载失败保留文字', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/#page=all')
  const card = page.locator('article:visible:has(.avatar[data-logo])').first()
  // 图片按需加载，第一家有图的平台可能在视口之外。
  await card.scrollIntoViewIfNeeded()
  await expect(card.locator('.avatar img')).toBeVisible()
  const id = await card.getAttribute('data-id')
  const fallback = (await card.locator('.avatar').textContent())!.trim()
  const homepage = await card.locator('a.visit').getAttribute('href')
  const src = (await card.locator('.avatar img').getAttribute('src'))!
  expect(src).toContain('/logos/' + id + '.')
  await expect(card.locator('.avatar')).toHaveAttribute('aria-hidden', 'true')
  await card.getByRole('button', { name: /速览/ }).click()
  await expect(page.locator('dialog .avatar img')).toBeVisible()
  await expect(page.locator('dialog .avatar img')).toHaveAttribute('src', src)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '表格视图' }).click()
  const row = page.locator(`tbody tr[data-id="${id}"]`)
  await row.scrollIntoViewIfNeeded()
  await expect(row.locator('.avatar img')).toBeVisible()
  await expect(row.locator('.avatar img')).toHaveAttribute('src', src)
  await row.getByRole('link', { name: '详情', exact: true }).click()
  const avatar = page.locator('main .avatar')
  await expect(avatar.locator('img')).toHaveAttribute('src', src)
  await expect(avatar.locator('img')).toBeVisible()
  const size = await avatar.boundingBox()
  expect(size!.width).toBe(size!.height)
  await page.route('**' + src, (route) => route.abort())
  await page.reload()
  await expect(avatar.locator('img')).toBeHidden()
  await expect(avatar).toHaveText(fallback)
  expect(await avatar.boundingBox()).toEqual(size)
  expect(errors).toEqual([])
  await expect(page.locator('main a.visit')).toBeVisible()
  await expect(page.locator('main a.visit')).toHaveAttribute('href', homepage!)
})

test('评测链接直达第三方，免责声明可通过页脚访问', async ({ page }) => {
  await page.goto('/')
  const footer = page.getByRole('contentinfo')
  await expect(footer).toContainText('© 2026 AIZZZ-HUB')
  for (const [name, url] of [
    ['LLMTest', 'https://llmtest.cn/'],
    ['Arena', 'https://arena.ai/'],
    ['禾维 AI · 中转站实测', 'https://www.hvoyai.com/sites/'],
  ] as const) {
    const link = footer.getByRole('link', { name })
    await expect(link).toHaveAttribute('href', url)
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    await expect(link).toHaveAttribute('target', '_blank')
  }
  await expect(footer.getByRole('link', { name: '免责声明' })).toHaveAttribute(
    'href',
    '/disclaimer/',
  )
  await footer.getByRole('link', { name: '使用前须知' }).click()
  await expect(page).toHaveURL(/\/disclaimer\/#tools$/)
  await expect(page.locator('#tools')).toContainText('禾维 AI')
  await expect(page.locator('#tools')).toContainText('生产密钥')
})

test('带参数的链接和旧分享地址只保存域名', async ({ page }) => {
  const url = 'https://user:value@www.nexotoken.net/private?token=sample#key'
  await page.goto('/')
  await page.getByRole('searchbox').fill(url)
  await expect(page).toHaveURL(/\/#q=nexotoken\.net$/)
  await expect(page.locator('article:visible')).toHaveCount(1)
  await page.goto('/#q=' + encodeURIComponent(url))
  await expect(page.getByRole('searchbox')).toHaveValue('nexotoken.net')
  await expect(page).toHaveURL(/\/#q=nexotoken\.net$/)
})

test('详情返回目录保留页码、视图、排序与浏览位置，独立打开时保留普通链接', async ({ page }) => {
  await page.goto('/#view=table&sort=name&page=2')
  const link = page.locator('tbody tr:visible').nth(9).getByText('详情')
  await link.scrollIntoViewIfNeeded()
  await link.click()
  await page.locator('.crumb').click()
  await expect(page).toHaveURL(/#view=table&sort=name&page=2$/)
  await expect(link).toBeInViewport()
  await page.goto('/about/')
  await page.goto('/platform/nexotoken/')
  await page.locator('.crumb').click()
  await expect(page).toHaveURL(/:\d+\/$/)
})
