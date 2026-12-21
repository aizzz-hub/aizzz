import { test as base, expect } from '@playwright/test'

// 正式构建同样要能在摘要离线时使用，不让实时检测结果改变浏览器测试的排序。
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.route('**/nodes/*/status.json', (route) => route.abort())
    await use(context)
  },
})
export { expect }
