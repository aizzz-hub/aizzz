import { lookup } from 'node:dns/promises'
import { get } from 'node:https'
import { BlockList, isIPv4 } from 'node:net'
import type { Observation } from './availability.ts'
import type { Target } from './history.ts'
import { checkPage, userAgent, type RequestPage, type ResponseInfo } from './check-page.ts'

// 只使用经过检查的公网 IPv4，防止提交的域名把执行器引向内网或云元数据地址。
const blocked = new BlockList()
for (const [address, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const)
  blocked.addSubnet(address, bits)

export function publicAddress(ip: string) {
  return isIPv4(ip) && !blocked.check(ip)
}

async function requestPage(url: URL, signal: AbortSignal): Promise<ResponseInfo> {
  const { address } = await lookup(url.hostname, { family: 4 })
  signal.throwIfAborted()
  if (!publicAddress(address)) throw Error('禁止访问非公网地址')
  return new Promise((resolve, reject) => {
    // 固定已核对的地址，同时保留原主机名用于 TLS 校验。读到响应状态即结束，不保存页面或 Cookie。
    const request = get(
      url,
      {
        agent: false,
        family: 4,
        signal,
        lookup: (_host, _options, done) => done(null, address, 4),
        headers: { 'user-agent': userAgent },
      },
      (response) => {
        const info: ResponseInfo = { code: response.statusCode ?? 0 }
        if (response.headers.location) info.location = response.headers.location
        if (
          response.headers['cf-mitigated'] === 'challenge' ||
          response.headers['www-authenticate']
        )
          info.challenge = true
        response.destroy()
        resolve(info)
      },
    )
    request.on('error', reject)
  })
}

export function probe(target: Target, request: RequestPage = requestPage): Promise<Observation> {
  return checkPage(target, request)
}
