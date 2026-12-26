import { z } from 'astro/zod'
import { sampleSchema, type Target } from '../src/lib/history.ts'
import { fingerprint } from './check-run.ts'
import { connectionCodes } from './network-error.ts'
import type { Observation } from '../src/lib/availability.ts'

const workerResponse = z.object({ id: z.string(), url: z.string(), sample: sampleSchema })

function isTimeout(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  if (error.name === 'TimeoutError') return true
  const codes = connectionCodes(error)
  if (codes.includes('ETIMEDOUT') || codes.includes('UND_ERR_CONNECT_TIMEOUT')) return true
  // Node fetch 的连接超时通常包在 TypeError.cause 中。
  const cause = error.cause ?? error
  return (
    cause instanceof Error &&
    'code' in cause &&
    (cause.code === 'UND_ERR_HEADERS_TIMEOUT' || cause.code === 'UND_ERR_BODY_TIMEOUT')
  )
}

export function workerConfig(approved: Target[]) {
  if (!approved.length || approved.some((t) => t.kind !== 'homepage'))
    throw Error('Cloudflare 节点只接受已批准的官网清单')
  return {
    name: 'aizzz-homepage-check',
    main: '../deploy/cloudflare.ts',
    compatibility_date: '2026-06-01',
    placement: { region: 'aws:ap-southeast-1' },
    vars: {
      HOMEPAGES: Object.fromEntries(approved.map((t) => [t.id, t.url])),
      TARGETS_SHA256: fingerprint(approved),
    },
  }
}

export function cloudflareProbe(env: NodeJS.ProcessEnv, approved: Target[]) {
  const { PROBE_URL: origin, PROBE_TOKEN: secret } = env
  const { vars } = workerConfig(approved)
  if (
    !origin ||
    !/^https:\/\/[a-z0-9.-]+$/i.test(origin) ||
    new URL(origin).origin !== origin ||
    !secret ||
    !/^[a-zA-Z0-9_-]{32,128}$/.test(secret)
  )
    throw Error('请配置 Worker 的 HTTPS 源地址与独立访问密钥')

  return async (target: Target): Promise<Observation> => {
    const start = performance.now()
    const signal = AbortSignal.timeout(20000)
    let stage = '等待 Worker 响应'
    try {
      const response = await fetch(origin + '/check/' + target.id, {
        method: 'POST',
        redirect: 'error',
        signal,
        headers: { authorization: 'Bearer ' + secret, 'x-targets-sha256': vars.TARGETS_SHA256 },
      })
      if (!response.ok) throw Error('HTTP ' + response.status)
      stage = '读取 Worker 响应'
      const body: unknown = await response.json().catch((error: unknown) => {
        // JSON 解析错误可能包含响应正文，不写到服务日志。
        if (error instanceof SyntaxError) return null
        throw error
      })
      stage = '校验 Worker 响应'
      const parsed = workerResponse.safeParse(body)
      if (!parsed.success) throw Error('Cloudflare 响应格式无效')
      const { id, url, sample } = parsed.data
      if (id !== target.id || url !== target.url)
        throw Error('Cloudflare 返回的官网与批准清单不一致')
      if (
        sample.result === 'missing' ||
        (sample.result !== 'failed' && !sample.code) ||
        (sample.result === 'ok' && sample.code && (sample.code < 200 || sample.code >= 300))
      )
        throw Error('Cloudflare 观测结果与状态码不符')
      // 两条线路使用同一台调度机的时钟，避免跨主机时钟偏移造成未来时间。
      return { ...sample, at: Date.now() }
    } catch (error) {
      const elapsed = Math.round(performance.now() - start)
      const context = target.id + ' ' + stage + ' ' + elapsed + 'ms'
      if (
        !isTimeout(error) &&
        !(signal.aborted && error instanceof Error && error.name === 'AbortError')
      ) {
        console.error(context + ' 失败')
        throw error
      }
      // 请求可能已经到达官网。只记录缺测，不重试，也不推断官网故障。
      console.warn(context + ' 超时，本轮缺测')
      return { at: Date.now(), result: 'missing' }
    }
  }
}
