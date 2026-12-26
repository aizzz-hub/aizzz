const transient = new Set([
  'EAI_AGAIN',
  'ECONNRESET',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
])

// Node 同时尝试多个地址时，fetch 的 cause 可能包含各地址的连接错误。
export function connectionCodes(error: unknown): string[] {
  if (!(error instanceof Error)) return []
  const cause = error.cause ?? error
  const errors = cause instanceof AggregateError ? cause.errors : [cause]
  const codes = new Set<string>()
  for (const item of errors) {
    if (!(
      item instanceof Error &&
      'code' in item &&
      typeof item.code === 'string' &&
      transient.has(item.code)
    ))
      return []
    codes.add(item.code)
  }
  return [...codes]
}

// 仅用于读取公开清单和覆盖同一 R2 对象。检测请求可能已到达官网，不能重放。
export async function requestWithRetry(
  failure: string,
  timeout: number,
  send: (signal: AbortSignal) => Promise<Response>,
) {
  const start = performance.now()
  const signal = AbortSignal.timeout(timeout)
  for (let attempt = 1; ; attempt++) {
    let response
    try {
      response = await send(signal)
    } catch (error) {
      const codes = connectionCodes(error)
      const elapsed = performance.now() - start
      const timedOut =
        signal.aborted ||
        elapsed >= timeout ||
        (error instanceof Error && error.name === 'TimeoutError')
      const reason = timedOut ? '超时' : codes.join(',') || '请求失败'
      const message = `${failure} 第 ${attempt} 次 ${Math.round(elapsed)}ms ${reason}`
      if (attempt === 1 && codes.length && !timedOut) {
        console.warn(message + '，重试一次')
        continue
      }
      // 不把含请求信息的原始异常传给节点日志。
      return Promise.reject(Error(message))
    }
    if (!response.ok)
      throw Error(
        `${failure} HTTP ${response.status} 第 ${attempt} 次 ${Math.round(performance.now() - start)}ms`,
      )
    return { response, signal, attempt }
  }
}
