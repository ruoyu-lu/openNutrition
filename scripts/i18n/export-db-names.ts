// The same list as export-names.ts, read from a database instead of the source files: every USDA and
// Swiss food's source, id, name, category and portion labels. Run it on a copy of the database.
//
//   DATABASE_URL=pglite:/tmp/db-copy npx tsx scripts/i18n/export-db-names.ts out.jsonl
import { createWriteStream } from 'node:fs'
import { inArray } from 'drizzle-orm'
import { foods } from '../../src/db/schema'
import { openDb } from '../import/lib'

const out = process.argv[2]
if (!out) {
  console.error('usage: DATABASE_URL=pglite:<copy> tsx scripts/i18n/export-db-names.ts <out.jsonl>')
  process.exit(1)
}
const { db, close } = await openDb()
try {
  const rows = await db
    .select({ source: foods.source, sourceId: foods.sourceId, name: foods.name, category: foods.category, servings: foods.servings })
    .from(foods)
    .where(inArray(foods.source, ['usda', 'swiss']))
  const w = createWriteStream(out)
  for (const r of rows) w.write(JSON.stringify({ source: r.source, sourceId: r.sourceId, name: r.name, category: r.category, servings: r.servings.map((s) => s.label) }) + '\n')
  w.end()
  const by: Record<string, number> = {}
  for (const r of rows) by[r.source] = (by[r.source] ?? 0) + 1
  console.log(`${rows.length} foods (${JSON.stringify(by)}) -> ${out}`)
} finally {
  await close()
}
