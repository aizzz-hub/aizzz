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
  // 关闭重命名识别，把平台 ID 变更按删除旧记录和新增记录检查。
  const changed = git('diff', '--no-renames', '--raw', '-z', live, candidate, '--').split('\0')
  const records = []
  const logoIds = new Set<string>()
  let noticesChanged = false
  for (let i = 0; i < changed.length - 1; i += 2) {
    const [before, mode, , , status] = changed[i]!.split(' ')
    const file = changed[i + 1]!
    if (/^data\/platforms\/[a-z0-9-]+\.json$/.test(file)) {
      if (mode !== '100644' || (status !== 'M' && status !== 'A'))
        throw Error('请保留平台 ID 和普通 JSON 文件，停运时归档：' + file)
      records.push(file)
      continue
    }
    const logo = /^public\/logos\/([a-z0-9-]+)\.(?:svg|png|webp|jpe?g|ico)$/.exec(file)
    if (logo) {
      if ((status !== 'A' && before !== ':100644') || (status !== 'D' && mode !== '100644'))
        throw Error('Logo 必须是普通图片文件：' + file)
      logoIds.add(logo[1]!)
      records.push(file)
      continue
    }
    if (file === 'public/third-party-notices.txt' && status === 'M' && mode === '100644') {
      noticesChanged = true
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
  if (logoIds.size) {
    // 部署阶段只检出脚本，必须对照候选提交，不能读取工作区目录。
    const platforms = new Set(
      git('ls-tree', '-r', '--name-only', '-z', candidate, '--', 'data/platforms').split('\0'),
    )
    for (const id of logoIds) {
      if (!platforms.has('data/platforms/' + id + '.json')) throw Error('Logo 缺少对应平台：' + id)
    }
  } else if (noticesChanged) throw Error('第三方声明须随平台 Logo 更新，否则请先发布软件版本')
  return records
}

export function tagPublishesSite(ref: string) {
  if (!ref.startsWith('refs/tags/v')) throw Error('发布引用无效')
  // Git 的 subject 会把整段说明拼成一行，只读取附注原文的首行。
  const [actual, type, first] = git(
    'for-each-ref',
    '--format=%(refname)%0a%(objecttype)%0a%(contents)',
    ref,
  ).split(/\r?\n/, 3)
  if (actual !== ref || type !== 'tag') throw Error('请使用发布附注标签')
  const name = ref.slice('refs/tags/'.length)
  if (first === name + ' [no-site]') return false
  if (first !== name) throw Error('请核对发布标签的主站部署范围')
  return true
}
