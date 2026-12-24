import { checkPage, userAgent } from '../src/lib/check-page.ts'

interface Bindings {
  PROBE_TOKEN: string
  HOMEPAGES: Record<string, string>
  TARGETS_SHA256: string
  TARGETS_PROOF?: { version: 1; revision: number; signature: string }
}

async function requestPage(url: URL, signal: AbortSignal) {
  // 从零构造请求，调度端的认证头不能转发给平台。跳转由共享规则逐跳审核。
  const response = await fetch(url, {
    headers: { 'User-Agent': userAgent },
    redirect: 'manual',
    cache: 'no-store',
    signal,
  }).catch(() => undefined)
  if (!response) return
  await response.body?.cancel()
  const location = response.headers.get('location')
  return {
    code: response.status,
    challenge:
      response.headers.get('cf-mitigated') === 'challenge' ||
      response.headers.has('www-authenticate'),
    ...(location && { location }),
  }
}

export default {
  async fetch(request: Request, env: Bindings): Promise<Response> {
    const { pathname, search } = new URL(request.url)
    if (pathname === '/targets' && !search && request.method === 'GET' && env.TARGETS_PROOF) {
      // 清单和检测从同一份固定绑定读取，绝不把来访者提供的网址当作检测目标。
      const { version, revision, signature } = env.TARGETS_PROOF
      return Response.json(
        { version, revision, signature, sha256: env.TARGETS_SHA256, homepages: env.HOMEPAGES },
        { headers: { 'Cache-Control': 'no-store' } },
      )
    }
    const id = /^\/check\/([a-z0-9-]+)$/.exec(pathname)?.[1]
    if (
      !id ||
      search ||
      request.method !== 'POST' ||
      !env.PROBE_TOKEN ||
      env.PROBE_TOKEN.length < 32 ||
      request.headers.get('authorization') !== 'Bearer ' + env.PROBE_TOKEN ||
      !Object.hasOwn(env.HOMEPAGES, id)
    )
      return new Response(null, { status: 404 })
    if (request.headers.get('x-targets-sha256') !== env.TARGETS_SHA256)
      return new Response(null, { status: 409 })

    const url = env.HOMEPAGES[id]!
    const sample = await checkPage({ id, kind: 'homepage', url }, requestPage)
    return Response.json({ id, url, sample }, { headers: { 'Cache-Control': 'no-store' } })
  },
}
