import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { parseHistory, mergeHistory } from '../src/lib/history.ts'
import { activeTargets, loadDirectory } from './target-release.ts'
import { trialReport } from './trial-report.ts'
import { probe } from '../src/lib/probe.ts'
import { checkManual, checkNode, fingerprint, nodeInfo, verifyBackup } from './check-run.ts'
import { publish, r2Uploader } from './publish.ts'
import { cloudflareProbe, workerConfig } from './cloudflare.ts'

const [mode, ...rest] = process.argv.slice(2)
if (mode === '--verify-backup') {
  if (rest.length !== 2) throw Error('请提供备份文件路径和预存的 SHA-256')
} else if (
  rest.length ||
  (mode &&
    ![
      '--run',
      '--init-node',
      '--node',
      '--publish',
      '--cloudflare',
      '--worker-config',
      '--check-targets',
    ].includes(mode))
)
  throw Error('未知检测参数')
const manual = mode === '--run'
const signed =
  mode &&
  !manual &&
  (process.env.MONITOR_TARGETS_URL !== undefined || process.env.MONITOR_TARGETS_KEY !== undefined)
if (signed && (mode === '--worker-config' || mode === '--init-node'))
  throw Error('签名清单模式不重新生成配置或初始化历史')
if (mode === '--check-targets' && !signed) throw Error('请先配置签名清单')
const directory = signed ? undefined : await loadDirectory('data/platforms')
const source =
  !mode || manual
    ? undefined
    : directory
      ? checkNode(process.env, directory.approved)
      : nodeInfo(process.env)
const dir = source ? '.monitor/' + source.node : '.monitor'
const path = dir + '/history.json'
if ((mode === '--cloudflare' || mode === '--worker-config') && !source?.node.startsWith('cf-'))
  throw Error('Cloudflare 线路须使用独立的 cf- 节点 ID')
if (mode === '--node' && (source?.node.startsWith('cf-') || process.env.PROBE_URL))
  throw Error('请勿将本机观测写入 Cloudflare 节点')
const approved =
  directory?.approved ??
  (await activeTargets(
    process.env,
    dir + '/targets.json',
    mode === '--node' || mode === '--cloudflare',
  ))
if (mode === '--verify-backup' && source) {
  const { batch, samples } = verifyBackup(await readFile(rest[0]!), rest[1]!, source.node, approved)
  console.log(
    '备份校验通过，节点 %s，入口 %d，样本 %d，批次 %d',
    source.node,
    approved.length,
    samples,
    batch,
  )
} else if (mode === '--worker-config') {
  const config = workerConfig(approved)
  await mkdir('.monitor', { recursive: true })
  await writeFile('.monitor/wrangler.json', JSON.stringify(config, null, 2) + '\n')
  console.log('已生成 .monitor/wrangler.json，未部署或检测')
} else if (mode === '--init-node' && source) {
  await mkdir(dir, { recursive: true })
  await writeFile(path, JSON.stringify({ version: 2, node: source.node, series: [] }) + '\n', {
    flag: 'wx',
  })
  console.log('已初始化独立节点，未发起检测')
} else {
  const history =
    !source && !existsSync(path)
      ? []
      : parseHistory(JSON.parse(await readFile(path, 'utf8')), Date.now(), source?.node)
  if (directory) console.log('目录记录 %d', directory.count)
  console.log('已审核检测目标 %d，历史序列 %d', approved.length, history.length)
  console.log('MONITOR_TARGETS_SHA256=' + fingerprint(approved))
  if (mode && mode !== '--check-targets') {
    if (manual) checkManual(process.env, approved)
    const put = source ? r2Uploader(process.env) : undefined
    let series = history
    if (mode !== '--publish') {
      const observe = mode === '--cloudflare' ? cloudflareProbe(process.env, approved) : probe
      const readings = []
      for (const target of approved) {
        const sample = await observe(target)
        readings.push({ target, sample })
        if (sample.result !== 'missing')
          console.log(target.id, target.kind, sample.result, sample.code ?? '无 HTTP 响应')
      }
      const missing = readings.filter((row) => row.sample.result === 'missing').length
      if (missing) console.warn('本轮共 %d 个目标，缺测 %d 个', readings.length, missing)
      if (readings.every((row) => !row.sample.code)) throw Error('本批次没有收到任何 HTTP 响应')
      const output = mergeHistory(history, readings, Date.now(), source?.node)
      series = output.series
      await mkdir(dir, { recursive: true })
      await writeFile(path + '.tmp', JSON.stringify(output) + '\n')
      await rename(path + '.tmp', path)
    }
    if (source && put) await publish(source, series, approved, put)
    if (manual && process.env.GITHUB_STEP_SUMMARY)
      await appendFile(process.env.GITHUB_STEP_SUMMARY, trialReport(series, approved))
  }
}
