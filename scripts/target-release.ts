import { createPublicKey, verify, type KeyObject } from 'node:crypto'
import { readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { z } from 'astro/zod'
import { homepageSchema, platformSchema, validateDirectory } from '../src/lib/platform.ts'
import { targets, targetSchema, type Target } from '../src/lib/history.ts'
import { fingerprint } from './check-run.ts'
import { requestWithRetry } from './network-error.ts'

export async function loadDirectory(folder: string) {
  const files = (await readdir(folder)).filter((file) => file.endsWith('.json')).sort()
  const entries = await Promise.all(
    files.map(async (file) => ({
      id: file.slice(0, -5),
      data: platformSchema.parse(JSON.parse(await readFile(folder + '/' + file, 'utf8'))),
    })),
  )
  validateDirectory(entries)
  return { count: entries.length, approved: targets(entries) }
}

const releaseSchema = z.strictObject({
  version: z.literal(1),
  revision: z.int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  signature: z.base64().length(88),
  homepages: z.record(targetSchema.shape.id, homepageSchema),
})

export function signedMessage(revision: number, digest: string) {
  return Buffer.from('aizzz-homepages-v1\n' + revision + '\n' + digest)
}

export function verifyRelease(value: unknown, key: KeyObject) {
  const parsed = releaseSchema.safeParse(value)
  if (!parsed.success) throw Error('清单格式错误')
  const release = parsed.data
  const { revision, sha256, homepages, signature } = release
  const approved: Target[] = Object.keys(homepages)
    .sort()
    .map((id) => ({ id, kind: 'homepage', url: homepages[id]! }))
  if (
    !approved.length ||
    fingerprint(approved) !== sha256 ||
    key.asymmetricKeyType !== 'ed25519' ||
    !verify(null, signedMessage(revision, sha256), key, Buffer.from(signature, 'base64'))
  )
    throw Error('清单验签或指纹不符')
  return { release, approved }
}

export function validateReleaseUrl(address: string) {
  const url = new URL(address)
  if (url.protocol !== 'https:' || address !== url.origin + '/targets' || url.port)
    throw Error('清单地址须为检测 Worker 的 HTTPS /targets')
}

function requestRelease(address: string, signal: AbortSignal) {
  return fetch(address, { redirect: 'error', cache: 'no-store', signal })
}

export async function fetchRelease(address: string, key: KeyObject) {
  validateReleaseUrl(address)
  const signal = AbortSignal.timeout(10000)
  const response = await requestRelease(address, signal)
  if (!response.ok) throw Error('清单服务 HTTP ' + response.status)
  return readRelease(response, signal, key)
}

async function readRelease(response: Response, signal: AbortSignal, key: KeyObject) {
  let data: unknown
  try {
    data = await response.json()
  } catch {
    throw Error(signal.aborted ? '读取响应超时' : '响应读取或解析失败')
  }
  return verifyRelease(data, key)
}

export async function activeTargets(env: NodeJS.ProcessEnv, file: string, refresh: boolean) {
  const { MONITOR_TARGETS_URL: address, MONITOR_TARGETS_KEY: publicKey } = env
  if (
    !address ||
    !publicKey ||
    env.MONITOR_TARGETS_SHA256 ||
    (env.PROBE_URL && address !== env.PROBE_URL + '/targets')
  )
    throw Error('请核对签名清单地址、公钥及节点模式')
  validateReleaseUrl(address)
  const key = createPublicKey({
    key: Buffer.from(publicKey, 'base64'),
    format: 'der',
    type: 'spki',
  })
  // 首份清单随节点一起安装。缓存缺失或损坏时停止，不能丢掉防回退的版本基线。
  const node = env.MONITOR_NODE
  let local
  try {
    local = verifyRelease(JSON.parse(await readFile(file, 'utf8')), key)
  } catch {
    throw Error(`${node} 本地清单缺失或校验失败，拒绝启动`)
  }
  if (!refresh) return local.approved
  const start = performance.now()
  const label = `${node} 清单同步`
  const context = (attempt: number) =>
    `${label} 第 ${attempt} 次 ${Math.round(performance.now() - start)}ms`
  let attempt
  let next
  try {
    const result = await requestWithRetry(label + '失败', 10000, (signal) =>
      requestRelease(address, signal),
    )
    attempt = result.attempt
    next = await readRelease(result.response, result.signal, key)
    if (next.release.revision < local.release.revision) throw Error('清单版本倒退')
    if (
      next.release.revision === local.release.revision &&
      next.release.sha256 !== local.release.sha256
    )
      throw Error('清单同版冲突')
  } catch (error) {
    const reason = error instanceof Error ? error.message : '更新失败'
    console.warn(
      `${attempt ? context(attempt) + ' ' : ''}${reason}，沿用缓存 版本 ${local.release.revision} 目标 ${local.approved.length}`,
    )
    return local.approved
  }
  if (next.release.revision !== local.release.revision) {
    await writeFile(file + '.tmp', JSON.stringify(next.release) + '\n')
    await rename(file + '.tmp', file)
  }
  console.log(
    `${context(attempt)} ${attempt === 1 ? '首次成功' : '重试恢复'} 版本 ${next.release.revision} 目标 ${next.approved.length}`,
  )
  return next.approved
}
