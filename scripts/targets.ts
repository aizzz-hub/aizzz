import { createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { workerConfig } from './cloudflare.ts'
import {
  fetchRelease,
  loadDirectory,
  signedMessage,
  validateReleaseUrl,
  verifyRelease,
} from './target-release.ts'

const {
  values: { baseline, approve, deploy, 'worker-only': workerOnly },
} = parseArgs({
  options: {
    baseline: { type: 'string' },
    approve: { type: 'string' },
    deploy: { type: 'boolean' },
    'worker-only': { type: 'boolean' },
  },
})
const {
  MONITOR_TARGETS_URL: address,
  MONITOR_TARGETS_KEY: pinned,
  TARGETS_SIGNING_KEY: keyFile,
} = process.env
if (process.env.GITHUB_ACTIONS || (deploy && (!approve || !address)))
  throw Error('仅允许维护者在本地核对清单，发布须提供批准值和回读地址')
if (workerOnly && baseline !== undefined) throw Error('仅升级 Worker 必须使用已签名的线上清单')
if (address && baseline) validateReleaseUrl(address)

async function currentTargets() {
  if (baseline)
    return { revision: 0, approved: (await loadDirectory(baseline)).approved, signed: undefined }
  if (!address || !pinned) throw Error('请配置清单地址和公钥，首次迁移用 --baseline 指定原平台目录')
  const key = createPublicKey({ key: Buffer.from(pinned, 'base64'), format: 'der', type: 'spki' })
  const { release, approved } = await fetchRelease(address, key)
  return { revision: release.revision, approved, signed: { release, publicKey: key } }
}

const previous = await currentTargets()
const { approved } = await loadDirectory('data/platforms')
const config = workerConfig(approved)
const before = workerConfig(previous.approved).vars
const next = config.vars
for (const id of [
  ...new Set([...Object.keys(before.HOMEPAGES), ...Object.keys(next.HOMEPAGES)]),
].sort()) {
  const old = Object.hasOwn(before.HOMEPAGES, id) ? before.HOMEPAGES[id] : undefined
  const url = Object.hasOwn(next.HOMEPAGES, id) ? next.HOMEPAGES[id] : undefined
  if (old !== url) console.log('%s  %s → %s', id, old ?? '未检测', url ?? '停测')
}
const unchanged = before.TARGETS_SHA256 === next.TARGETS_SHA256
if (workerOnly && !unchanged) throw Error('检测范围有变化，不可仅升级 Worker')
const revision = workerOnly ? previous.revision : previous.revision + 1
const approval = previous.revision + ':' + before.TARGETS_SHA256 + ':' + next.TARGETS_SHA256
console.log(
  '检测目标 %d → %d，版本 %d → %d',
  previous.approved.length,
  approved.length,
  previous.revision,
  revision,
)
async function signRelease() {
  if (!keyFile) throw Error('未配置签名密钥')
  const key = createPrivateKey(await readFile(keyFile))
  const publicKey = createPublicKey(key)
  const exported = publicKey.export({ format: 'der', type: 'spki' }).toString('base64')
  if (key.asymmetricKeyType !== 'ed25519' || (pinned && exported !== pinned))
    throw Error('签名私钥与指定公钥不匹配')
  const signature = sign(null, signedMessage(revision, next.TARGETS_SHA256), key).toString('base64')
  const proof = { version: 1, revision, signature }
  const { release } = verifyRelease(
    { ...proof, homepages: next.HOMEPAGES, sha256: next.TARGETS_SHA256 },
    publicKey,
  )
  console.log('已生成签名清单，MONITOR_TARGETS_KEY=%s', exported)
  return { release, publicKey }
}

if (!baseline && unchanged && !workerOnly) {
  console.log('检测范围未变，无需发布')
} else if (!approve) {
  console.log('逐条核对后使用 --approve %s', approval)
} else {
  if (approve !== approval) throw Error('新旧清单或版本未确认')
  const signed = workerOnly ? previous.signed : await signRelease()
  if (!signed) throw Error('缺少已验签的线上清单')
  const { release, publicKey } = signed
  const proof = { version: release.version, revision, signature: release.signature }
  await mkdir('.monitor', { recursive: true })
  await writeFile('.monitor/targets.json', JSON.stringify(release) + '\n')
  const path = '.monitor/wrangler.json'
  await writeFile(
    path,
    JSON.stringify({ ...config, vars: { ...next, TARGETS_PROOF: proof } }, null, 2) + '\n',
  )
  console.log('已生成 Worker 配置，清单版本 %d', revision)
  if (deploy && address) {
    // 首次切换期间不能用旧目录覆盖正在运行的签名版本。
    if (baseline) {
      const response = await fetch(address, {
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      })
      if (response.status !== 404) throw Error('首次迁移需要旧 Worker 确认尚未提供签名清单')
    }
    const args = ['deploy/site/node_modules/wrangler/bin/wrangler.js', 'deploy', '--config', path]
    execFileSync(process.execPath, [...args, '--dry-run'], { stdio: 'inherit' })
    execFileSync(process.execPath, args, { stdio: 'inherit' })
    const current = await fetchRelease(address, publicKey)
    if (current.release.revision !== revision || current.release.sha256 !== next.TARGETS_SHA256)
      throw Error('回读清单不匹配，请复核 Worker 当前版本，勿重复部署')
    console.log('清单版本 %d 已回读核对，等待节点正常排期', revision)
  }
}
