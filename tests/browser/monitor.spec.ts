import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { publish } from '../../scripts/publish.ts'
import type { Series } from '../../src/lib/history.ts'
import { hour, type Observation } from '../../src/lib/availability.ts'
import { beijingDate } from '../../src/lib/directory.ts'

test('隔离构建验证监测、人工复核、筛选和无脚本归档', async ({ page }, info) => {
  test.setTimeout(60000)
  // 使用临时项目构建，绝不把测试观测写入开发目录或常规产物。
  const scratch = mkdtempDisposableSync(resolve('test-results', 'monitor-'))
  const root = scratch.path
  try {
    for (const path of ['src', 'public', 'package.json', 'astro.config.mjs', 'tsconfig.json']) {
      cpSync(path, join(root, path), { recursive: true })
    }
    mkdirSync(join(root, 'data/platforms'), { recursive: true })
    mkdirSync(join(root, '.monitor'))
    writeFileSync(
      join(root, 'public/logos/healthy.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 40"><rect width="160" height="40" fill="blue"/></svg>',
    )
    cpSync('public/apple-touch-icon.png', join(root, 'public/logos/limit.png'))
    // 固定在北京凌晨，主节点最近一次在今天，对照节点一小时前的记录仍属于昨天。
    const now = Date.parse(beijingDate(new Date(Date.now() - 24 * hour)) + 'T00:30:00+08:00')
    await page.clock.setFixedTime(now + 1000)
    const sample = (hours: number, result: Observation['result']) => ({
      at: now - hours * hour,
      result,
      code: result === 'ok' ? 200 : result === 'restricted' ? 403 : 503,
    })
    const failures = Array.from({ length: 30 }, (_, index) => sample(6 * (29 - index), 'failed'))
    const cases = {
      healthy: [sample(24, 'failed'), sample(6, 'ok'), sample(0, 'ok')],
      unavailable: failures.slice(-5),
      limit: [sample(0, 'restricted')],
      moved: [{ ...sample(0, 'redirect'), code: 302 }],
      unknown: [],
      overdue: [sample(15, 'ok')],
      pending: failures,
      report: [sample(0, 'ok')],
      maintenance: [sample(0, 'ok')],
      retired: [],
    }
    const series: Series[] = []
    for (const [id, samples] of Object.entries(cases)) {
      const homepage = 'https://' + id + '.example.org/'
      const api = id === 'healthy' ? homepage + 'status' : undefined
      const notice =
        id === 'report' || id === 'maintenance'
          ? {
              kind: id === 'report' ? 'review' : 'maintenance',
              reason: '测试公告',
              date: '2026-01-01',
              source: homepage,
            }
          : undefined
      const archive =
        id === 'retired'
          ? { access: 'disabled', date: '2026-01-01', reason: '测试归档' }
          : undefined
      writeFileSync(
        join(root, 'data/platforms', id + '.json'),
        JSON.stringify({
          name: '测试 · ' + id,
          description: '仅用于隔离测试',
          homepage,
          redirectHosts: id === 'healthy' ? ['alias.example.org'] : undefined,
          source: homepage,
          tags: [],
          resources: [],
          listed: '2026-01-01',
          verified: '2026-01-01',
          monitor: { homepage, api },
          notice,
          archive,
        }),
      )
      if (samples.length) series.push({ id, kind: 'homepage', url: homepage, samples })
      if (api) series.push({ id, kind: 'api', url: api, samples: [sample(0, 'restricted')] })
    }
    writeFileSync(
      join(root, '.monitor/history.json'),
      JSON.stringify({ version: 1, source: 'GitHub Actions', series }),
    )
    const data = new Map<string, string>()
    const endpoint = 'https://data.example.org/nodes/test-1/status.json'
    const second = 'https://data.example.org/nodes/test-2/status.json'
    const alternate: Series[] = series
      .filter((e) => e.kind === 'homepage' && e.id !== 'pending')
      .map((e) => ({
        ...e,
        samples:
          e.id === 'unavailable'
            ? [
                { at: now - 5 * hour, result: 'missing' },
                sample(4, 'ok'),
                { at: now, result: 'missing' },
              ]
            : [sample(e.id === 'moved' ? 15 : 1, e.id === 'healthy' ? 'restricted' : 'ok')],
      }))
    await publish(
      { node: 'test-2', label: '对照网络' },
      alternate,
      alternate,
      async (key, body) => {
        data.set('/' + key, body)
      },
    )
    await publish({ node: 'test-1', label: '隔离测试节点' }, series, series, async (key, body) => {
      data.set('/' + key, body)
    })
    const requests: string[] = []
    let unavailable = false
    let failHistory = false
    let failSecond = false
    const pkg = JSON.parse(readFileSync('node_modules/astro/package.json', 'utf8'))
    const cli = resolve('node_modules/astro', typeof pkg.bin === 'string' ? pkg.bin : pkg.bin.astro)
    execFileSync(process.execPath, [cli, 'build'], {
      cwd: root,
      env: {
        ...process.env,
        PUBLIC_MONITOR_URL: endpoint,
        PUBLIC_MONITOR_COMPARE_URL: second,
        ASTRO_TELEMETRY_DISABLED: '1',
      },
    })
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.host === 'data.example.org') {
        requests.push(url.pathname)
        const body = data.get(url.pathname)
        const offline = url.pathname.startsWith('/nodes/test-2/') ? failSecond : unavailable
        if (offline || (failHistory && url.pathname.includes('/history/')) || !body)
          return route.abort()
        return route.fulfill({
          body,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
        })
      }
      if (url.host !== 'fixture.invalid') return route.abort()
      const file = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname
      return route.fulfill({ path: join(root, 'dist', file) })
    })
    const base = 'http://fixture.invalid'
    await page.goto(base)
    const cards = page.locator('article:visible')
    await expect(page.locator('.tools')).toBeVisible()
    await expect(page.locator('.metrics b').first()).toHaveText('7')
    await expect(cards).toHaveCount(7)
    await expect(cards.first()).toHaveAttribute('data-id', 'healthy')
    const wideLogo = cards.first().locator('.avatar img')
    await expect(wideLogo).toBeVisible()
    await expect(wideLogo).toHaveCSS('object-fit', 'contain')
    expect(await wideLogo.evaluate((img) => img.clientWidth === img.clientHeight)).toBe(true)
    const offsets = await cards
      .locator('.identity')
      .evaluateAll((items) =>
        items.map(
          (el) =>
            el.querySelector('strong')!.getBoundingClientRect().left -
            el.getBoundingClientRect().left,
        ),
      )
    expect(new Set(offsets).size).toBe(1)
    await expect(page.locator('article[data-id=moved] .avatar')).toBeVisible()
    await expect(page.locator('article[data-id=moved] .avatar img')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    await page.screenshot({ path: info.outputPath('directory.png') })
    await page.getByRole('searchbox').fill('https://alias.example.org/')
    await expect(cards).toHaveCount(1)
    await expect(cards.locator('.visit')).toHaveAttribute('href', 'https://healthy.example.org/')
    await expect(page.locator('a[href*="alias.example.org"]')).toHaveCount(0)
    await page.getByRole('searchbox').clear()
    await expect(cards.last()).toHaveAttribute('data-id', 'unavailable')
    await expect(page.locator('#coverage')).toContainText('已测官网')
    await expect(page.locator('#coverage')).toContainText('官网可达')
    await expect(page.locator('#available-count')).toHaveText('1')
    await expect(page.locator('#checked-count')).toHaveText('4')
    await expect(page.locator('#no-coverage')).toBeHidden()
    const notice = page.locator('.hero .monitor-note')
    await expect(notice).toBeInViewport()
    await expect(notice).toContainText('隔离测试节点')
    expect(requests).toEqual(['/nodes/test-1/status.json'])
    await expect(notice).toContainText('近 12 小时')
    await expect(notice).toContainText('官网可达不代表 API 调用正常')
    await page.getByRole('button', { name: '受限或跳转' }).click()
    await expect(cards).toHaveCount(2)
    await expect(page.locator('#checked-count')).toHaveText('4')
    await page.getByRole('button', { name: '速览 测试 · limit' }).click()
    await expect(page.locator('dialog .avatar img')).toBeVisible()
    await expect(page.locator('dialog .avatar img')).toHaveAttribute('src', '/logos/limit.png')
    await expect(page.getByRole('dialog')).toContainText('HTTP 403')
    await expect(page.getByRole('dialog')).toContainText('仅检测官网首页')
    await expect(page.getByRole('dialog')).toContainText('未启用 API 健康检查')
    await expect(page.locator('dialog [data-comparison]')).toContainText('HTTP 200')
    await expect(page.locator('dialog [data-comparison]')).toContainText('对照网络')
    await expect(page.locator('dialog [data-comparison] .latest')).toBeInViewport()
    await expect(page.locator('dialog [data-comparison] .latest')).toContainText('北京时间')
    await expect(page.locator('dialog .facts')).toContainText('来源核对')
    await expect(page.locator('dialog .facts')).toContainText('首次收录')
    await expect(page.locator('dialog .facts')).toBeInViewport()
    const drawer = page.getByRole('dialog')
    const footerGap = await drawer.evaluate((el) => {
      const actions = el.querySelector('.info-end a')!
      return el.getBoundingClientRect().bottom - actions.getBoundingClientRect().bottom
    })
    expect(footerGap).toBeGreaterThanOrEqual(0)
    expect(footerGap).toBeLessThan(48)
    await expect(page.locator('dialog a.visit')).toHaveAttribute(
      'href',
      'https://limit.example.org/',
    )
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '速览 测试 · moved' }).click()
    await expect(page.getByRole('dialog')).toContainText('跳转目标尚未核实')
    await expect(page.locator('dialog [data-comparison] .status')).toHaveText('数据已过期')
    expect(requests.filter((path) => path.includes('/nodes/test-2/'))).toHaveLength(1)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '全部官网状态' }).click()
    await expect(page.locator('[data-id=overdue]:visible .status')).toHaveText('数据已过期')
    await page.getByRole('button', { name: '异常', exact: true }).click()
    await expect(cards).toHaveCount(1)
    await page.reload()
    await expect(cards).toHaveCount(1)
    await expect(cards.locator('a.visit')).toHaveAttribute(
      'href',
      'https://unavailable.example.org/',
    )
    await page.getByRole('button', { name: '速览 测试 · unavailable' }).click()
    await expect(page.locator('dialog [data-comparison] .status')).toHaveText('本轮缺测')
    await expect(page.locator('dialog [data-comparison] .latest')).toContainText('节点通信超时')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '全部官网状态' }).click()
    await page.getByRole('searchbox').fill('pending')
    await expect(cards.locator('.status')).toHaveText('待核实')
    await expect(cards.locator('a.visit')).toBeVisible()
    expect(requests.every((path) => path.endsWith('status.json'))).toBe(true)
    await page.goto(base + '/platform/healthy/')
    await expect(page.locator('main .avatar img')).toHaveAttribute('src', '/logos/healthy.svg')
    await expect(page.locator('.observations')).toHaveCount(3)
    await expect(page.locator('.platform-info')).not.toContainText('仅检测官网首页')
    await expect(page.locator('.platform-info')).toContainText('不验证模型调用')
    const comparison = page.locator('[data-comparison]')
    await expect(comparison.locator('.status')).toHaveText('官网访问受限')
    const facts = page.locator('main .facts')
    await expect(facts).toContainText('首次收录')
    await expect(facts).toContainText('来源核对')
    expect(await facts.evaluate((el) => el.clientHeight)).toBeLessThan(32)
    expect(await facts.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThan(
      await comparison.evaluate((el) => el.getBoundingClientRect().bottom),
    )
    await expect(comparison.locator('.day-info:visible')).toContainText('HTTP 403')
    await expect(comparison.locator('[data-stats]')).toHaveText(
      '选择日期查看记录。1 次受限或跳转未计入。',
    )
    await expect(comparison.locator('[data-ratio]')).toHaveText('无有效样本')
    const primary = page.locator('.observations').first()
    await expect(primary.locator('[data-ratio]')).toHaveText('2 / 3 次可达')
    await expect(page.locator('.observations').first().locator('.status')).toHaveText('官网可达')
    await expect(page.locator('.observations').first().getByText('最近可达')).toBeHidden()
    await expect(comparison.getByText('最近可达')).toBeVisible()
    await expect(comparison.locator('[data-success]')).toHaveText('记录内暂无')
    await expect(page.locator('.observations').last().locator('.status')).toHaveText('访问受限')
    const days = page.locator('.observations').first().getByRole('radio')
    await expect(days).toHaveCount(30)
    await expect(days.last()).toBeChecked()
    await expect(page.locator('.day-info:visible').first()).toContainText('HTTP 200')
    const comparisonDays = comparison.getByRole('radio')
    await expect(comparisonDays.nth(28)).toBeChecked()
    await days.last().focus()
    await page.keyboard.press('ArrowLeft')
    await expect(days.nth(28)).toBeChecked()
    await expect(comparisonDays.nth(28)).toBeChecked()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    await page.screenshot({ path: info.outputPath('history.png'), fullPage: true })
    await page.goto(base + '/platform/maintenance/')
    await expect(primary.locator('[data-ratio]')).toHaveText('1 / 1 次可达')
    await expect(primary.locator('[data-stats]')).toHaveText('选择日期查看记录。')
    await expect(primary.getByRole('radio', { name: /无样本/ })).toHaveCount(29)
    await days.first().check()
    await expect(primary.locator('.day-info:visible')).toContainText('无样本')
    await page.goto(base + '/platform/moved/')
    await expect(primary.locator('[data-stats]')).toHaveText(
      '选择日期查看记录。1 次受限或跳转未计入。',
    )
    await page.goto(base + '/platform/unavailable/')
    await expect(page.locator('.platform-info')).toContainText('仅检测官网首页')
    await expect(page.locator('.platform-info')).toContainText('不调用模型')
    await expect(comparison.locator('.status')).toHaveText('本轮缺测')
    await expect(comparison.getByText('最近尝试')).toBeVisible()
    await expect(comparison.locator('[data-success]')).toHaveText(/20:30$/)
    await expect(comparison.locator('[data-ratio]')).toHaveText('1 / 1 次可达')
    await expect(comparison.locator('.day-info:visible')).toContainText('1 次缺测')
    await expect(comparison.locator('.day-info:visible')).not.toContainText('无响应')
    await expect(comparison.locator('[data-stats]')).toContainText('2 次缺测')
    await comparisonDays.nth(28).check()
    await expect(comparison.locator('.day-info:visible')).toContainText('1 次可达，1 次缺测')
    await expect(primary.locator('[data-stats]')).toHaveText('选择日期查看记录。')
    await expect(page.locator('.observations').first().locator('.status')).toHaveText(
      '官网持续异常',
    )
    await page.goto(base + '/platform/pending/')
    await expect(page.locator('[data-comparison-message]')).toContainText('暂无')
    await expect(comparison).toBeHidden()
    failSecond = true
    await page.goto(base + '/platform/healthy/')
    await expect(page.locator('[data-comparison-message]')).toContainText('暂时无法加载')
    await expect(page.locator('.observations').first().locator('.status')).toHaveText('官网可达')
    failSecond = false
    await page.goto(base + '/archive/')
    const review = page.locator('#review').getByRole('link')
    await expect(review).toHaveCount(3)
    for (const id of ['report', 'moved', 'pending'])
      await expect(
        page.locator('#review').getByRole('link', { name: '测试 · ' + id }),
      ).toBeVisible()
    failHistory = true
    await page.goto(base + '/platform/healthy/')
    await expect(page.locator('.observations').first()).toContainText('历史记录暂时无法加载')
    await expect(page.locator('.observations').first().locator('.status')).toHaveText('官网可达')
    unavailable = true
    await page.goto(base + '/#status=ok')
    await expect(page.locator('#no-coverage')).toHaveText('检测数据暂不可用')
    await expect(page.locator('[data-id=healthy]:visible .status')).toHaveText('状态未加载')
    await expect(page.locator('[data-id=healthy]:visible a.visit')).toBeVisible()
    await expect(page.locator('[data-id=maintenance]:visible .status')).toHaveText('维护中')
    await page.goto(base + '/platform/healthy/')
    await expect(page.locator('[data-placeholder]')).toContainText('暂时无法加载')
    await expect(comparison.locator('.status')).toHaveText('官网访问受限')
    await expect(page.locator('a.visit')).toBeVisible()
    unavailable = false
    failHistory = false
    // 页面产物保持不变，模拟节点独立发布第二批状态。
    const healthy = series.find((e) => e.id === 'healthy' && e.kind === 'homepage')!
    healthy.samples.push({ at: now + 1000, result: 'restricted', code: 403 })
    await publish({ node: 'test-1', label: '隔离测试节点' }, series, series, async (key, body) => {
      data.set('/' + key, body)
    })
    await page.goto(base)
    await expect(page.locator('[data-id=healthy]:visible .status')).toHaveText('官网访问受限')
    await expect(page.locator('#available-count')).toHaveText('0')
    await page.getByRole('button', { name: '表格视图' }).click()
    await expect(page.getByRole('columnheader', { name: '官网状态' })).toBeVisible()
    await expect(page.locator('tr[data-id=healthy] .status')).toHaveText('官网访问受限')
    await page.goto(base + '/platform/healthy/')
    await expect(page.locator('.observations').first().locator('.day-info:visible')).toContainText(
      'HTTP 403',
    )
    await page.clock.setFixedTime(now + 1000 + 12 * hour)
    await page.goto(base)
    await expect(page.locator('#no-coverage')).toBeVisible()
    await expect(page.locator('#coverage')).toBeHidden()
    await expect(page.locator('[data-id=healthy]:visible .status')).toHaveText('数据已过期')
    const archived = readFileSync(join(root, 'dist/platform/retired/index.html'), 'utf8')
    expect(archived).not.toContain('href="https://retired.example.org/')
    const archivedUrl = 'https://aizzz.dev/platform/retired/'
    expect(readFileSync(join(root, 'dist/sitemap.xml'), 'utf8')).toContain(
      `<loc>${archivedUrl}</loc>`,
    )
    await page.goto(base + '/platform/retired/')
    await expect(page).toHaveTitle(/已归档/)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', archivedUrl)
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /测试归档/)
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0)
  } finally {
    scratch.remove()
  }
})
