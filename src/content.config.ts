import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'
import { platformSchema } from './lib/platform'
export const collections = {
  platforms: defineCollection({
    loader: glob({
      pattern: '*.json',
      base: './data/platforms',
      generateId: ({ entry }) => entry.slice(0, -5),
    }),
    schema: platformSchema,
  }),
}
