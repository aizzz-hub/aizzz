import type { Observation } from './availability.ts'
import type { Target } from './history.ts'

export const userAgent = 'AIZZZ/0.1 (+public homepage availability check)'
export type ResponseInfo = { code: number; location?: string; challenge?: boolean }
export type RequestPage = (url: URL, signal: AbortSignal) => Promise<ResponseInfo | undefined>

export async function checkPage(target: Target, request: RequestPage): Promise<Observation> {
  const signal = AbortSignal.timeout(10000)
  let url = new URL(target.url)
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash
  )
    throw Error('无效的公开检测地址')
  // DNS 查询本身不接受 AbortSignal，等待解析也要计入整个跳转链的时间预算。
  const deadline = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
  try {
    for (let redirects = 0; ; redirects++) {
      const response = await Promise.race([request(url, signal), deadline])
      const at = Date.now()
      if (!response) return { at, result: 'failed' }
      const { code, location, challenge } = response
      if (challenge || [401, 403, 407, 429, 451].includes(code))
        return { at, code, result: 'restricted' }
      if (code >= 300 && code < 400) {
        const next = location ? URL.parse(location, url) : null
        if (
          !next ||
          next.origin !== url.origin ||
          next.username ||
          next.password ||
          redirects >= 2
        ) {
          return { at, code, result: 'redirect' }
        }
        // 浏览器不会把片段发给服务器，重访同一路径可能把前端登录页误记为可达。
        const login = /\/(login|signin|sign-in|captcha|auth)([/?]|$)/i
        if (login.test(next.pathname) || login.test(next.hash))
          return { at, code, result: 'restricted' }
        if (next.search || next.hash) return { at, code, result: 'redirect' }
        url = next
        continue
      }
      return { at, code, result: code >= 200 && code < 300 ? 'ok' : 'failed' }
    }
  } catch (error) {
    if (error instanceof Error && ('code' in error || signal.aborted))
      return { at: Date.now(), result: 'failed' }
    throw error
  }
}
