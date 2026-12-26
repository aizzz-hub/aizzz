import { execFileSync } from 'node:child_process'
import { isDeepStrictEqual } from 'node:util'

function git(...args: string[]) {
  return execFileSync('git', args, { encoding: 'utf8' })
}

// 只升级节点时也会修改项目版本，但依赖、构建命令等变化仍须随软件发布。
function packageData(commit: string, file: string) {
  const data = JSON.parse(git('show', commit + ':' + file))
  delete data.version
  if (file === 'package-lock.json') delete data.packages[''].version
  return data
}

export function directoryChanges(live: string, candidate: string) {
  for (const commit of [live, candidate]) {
    if (!/^[0-9a-f]{40}$/.test(commit)) throw Error('主站提交号无效')
  }
  git('merge-base', '--is-ancestor', live, candidate)
  const changed = git('diff', '--no-renames', '--name-only', '-z', live, candidate, '--')
    .split('\0')
    .filter(Boolean)
  const records = []
  for (const file of changed) {
    if (/^data\/platforms\/[a-z0-9-]+\.json$/.test(file)) {
      records.push(file)
      continue
    }
    if (
      /^(CHANGELOG\.md|README\.md|docs\/.*\.md|tests\/.*|deploy\/cloudflare\.ts)$/.test(file) ||
      /^scripts\/(monitor|check-run|network-error|publish|cloudflare|targets|target-release)\.ts$/.test(
        file,
      )
    )
      continue
    if (
      (file === 'package.json' || file === 'package-lock.json') &&
      isDeepStrictEqual(packageData(live, file), packageData(candidate, file))
    )
      continue
    throw Error('包含目录以外的站点改动，请先发布软件版本：' + JSON.stringify(file))
  }
  return records
}

if (import.meta.main) {
  const response = await fetch('https://aizzz.dev/site-revision.txt', {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw Error('无法确认主站提交 HTTP ' + response.status)
  const live = (await response.text()).trim()
  const candidate = git('rev-parse', 'HEAD').trim()
  const records = directoryChanges(live, candidate)
  console.log('主站 %s → %s，目录变化 %d 项', live, candidate, records.length)
  for (const file of records) console.log(file)
  if (!records.length && process.argv.includes('--publish')) throw Error('没有目录变化，无需部署')
}
