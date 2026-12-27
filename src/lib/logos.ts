import { readdirSync } from 'node:fs'

export const logos = new Map<string, string>()
for (const name of readdirSync('public/logos')) {
  const match = /^([a-z0-9-]+)\.(?:svg|png|webp|jpe?g|ico)$/.exec(name)
  if (!match) continue
  const id = match[1]!
  if (logos.has(id)) throw new Error('同一平台只能有一份 Logo：' + id)
  logos.set(id, '/logos/' + name)
}
