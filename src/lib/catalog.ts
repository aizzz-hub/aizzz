import { getCollection } from 'astro:content'
import { validateDirectory, type RecordEntry } from './platform'
import { beijingDate, rotation } from './directory'
import { tier, type State } from './availability'

export type CatalogEntry = RecordEntry & {
  state: State
}

export async function catalog(): Promise<CatalogEntry[]> {
  const entries = await getCollection('platforms')
  validateDirectory(entries)
  const now = Date.now()
  const today = beijingDate(new Date(now))
  return entries
    .map(({ id, data }): CatalogEntry => {
      const state = data.archive ? 'archived' : (data.notice?.kind ?? 'unknown')
      return { id, data, state }
    })
    .sort(
      (a, b) =>
        tier(a.state) - tier(b.state) ||
        rotation(today, a.id) - rotation(today, b.id) ||
        a.id.localeCompare(b.id),
    )
}
