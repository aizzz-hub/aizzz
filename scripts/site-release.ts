import { execFileSync } from 'node:child_process'
import { directoryChanges, tagPublishesSite } from './site-changes.ts'

if (process.argv[2] === '--tag') {
  console.log(tagPublishesSite(process.env.GITHUB_REF ?? ''))
} else {
  const response = await fetch('https://aizzz.dev/site-revision.txt', {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw Error('无法确认主站提交 HTTP ' + response.status)
  const live = (await response.text()).trim()
  const candidate = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  const records = directoryChanges(live, candidate)
  console.log('主站 %s → %s，目录变化 %d 项', live, candidate, records.length)
  for (const file of records) console.log(file)
  if (!records.length && process.argv.includes('--publish')) throw Error('没有目录变化，无需部署')
}
