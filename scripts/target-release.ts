import { createPublicKey, verify, type KeyObject } from 'node:crypto'
import { readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { z } from 'astro/zod'
import { homepageSchema, platformSchema, validateDirectory } from '../src/lib/platform.ts'
import { targets, targetSchema, type Target } from '../src/lib/history.ts'
import { fingerprint } from './check-run.ts'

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
  const release = releaseSchema.parse(value)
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
    throw Error('检测清单或签名不符')
  return { release, approved }
}

export function validateReleaseUrl(address: string) {
  const url = new URL(address)
  if (url.protocol !== 'https:' || address !== url.origin + '/targets' || url.port)
    throw Error('清单地址须为检测 Worker 的 HTTPS /targets')
}

export async function fetchRelease(address: string, key: KeyObject) {
  validateReleaseUrl(address)
  const response = await fetch(address, {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw Error('清单服务 HTTP ' + response.status)
  return verifyRelease(await response.json(), key)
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
  const local = verifyRelease(JSON.parse(await readFile(file, 'utf8')), key)
  if (!refresh) return local.approved
  let next
  try {
    next = await fetchRelease(address, key)
    if (
      next.release.revision < local.release.revision ||
      (next.release.revision === local.release.revision &&
        next.release.sha256 !== local.release.sha256)
    )
      throw Error('清单版本倒退或同版冲突')
  } catch {
    console.warn('清单更新失败，保留已验签版本 %d', local.release.revision)
    return local.approved
  }
  if (next.release.revision !== local.release.revision) {
    await writeFile(file + '.tmp', JSON.stringify(next.release) + '\n')
    await rename(file + '.tmp', file)
    console.log('已切换检测清单至版本 %d', next.release.revision)
  }
  return next.approved
}
