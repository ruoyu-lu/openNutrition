// Add the names in seed/names (Chinese for USDA and Swiss foods) to foods that are already in the
// database: the food's name and its portion labels, and the words search looks at. Idempotent; nutrients
// and everything else are never touched. New imports add the names by themselves.
//
//   npm run import:names                 every locale in seed/names
//   npm run import:names -- zh-Hans      one locale
//   npm run import:names -- --dry-run    count only, write nothing
import { inArray, sql } from 'drizzle-orm'
import { foods } from '../../src/db/schema'
import { searchKey } from '../../src/modules/foods/text'
import { loadTranslations, translateFood, translationLocales } from '../../src/modules/foods/translations'
import { args, openDb } from './lib'

const { positional, flags } = args()
const dry = 'dry-run' in flags
const locales = positional.length ? positional : translationLocales()
if (!locales.length) {
  console.error('no translations in seed/names')
  process.exit(1)
}
const tables = locales.map((l) => loadTranslations(l))
for (const t of tables) console.log(`${t.locale}: ${t.byId.size} names, ${t.portions.size} portion labels`)

const { db, close } = await openDb()
try {
  const rows = await db
    .select({ id: foods.id, source: foods.source, sourceId: foods.sourceId, name: foods.name, names: foods.names, servings: foods.servings, searchText: foods.searchText })
    .from(foods)
    .where(inArray(foods.source, ['usda', 'swiss']))
  let named = 0
  let portions = 0
  const updates: { id: string; names: Record<string, string>; servings: typeof rows[number]['servings']; searchText: string }[] = []
  for (const r of rows) {
    const out = tables.reduce((x, t) => translateFood(x, t), r)
    if (out === r) continue
    const added = Object.entries(out.names ?? {}).filter(([k, v]) => v && r.names?.[k] !== v)
    if (added.length) named++
    if (out.servings !== r.servings) portions++
    let searchText = r.searchText
    for (const [, v] of added) {
      const extra = searchKey(v)
      if (extra && !searchText.includes(extra)) searchText = `${searchText} ${extra}`
    }
    updates.push({ id: r.id, names: out.names as Record<string, string>, servings: out.servings, searchText: searchText.slice(0, 2000) })
  }
  console.log(`${rows.length} USDA and Swiss foods: ${named} get a name, ${portions} get portion labels`)
  if (!dry) {
    // one transaction, in slices, so a failure leaves the database as it was
    await db.transaction(async (tx) => {
      for (let i = 0; i < updates.length; i += 500) {
        const slice = updates.slice(i, i + 500)
        await tx.execute(sql`
          update foods set names = v.names::jsonb, servings = v.servings::jsonb, search_text = v.search_text, updated_at = now()
          from (values ${sql.join(
            slice.map((u) => sql`(${u.id}::uuid, ${JSON.stringify(u.names)}, ${JSON.stringify(u.servings)}, ${u.searchText})`),
            sql`, `,
          )}) as v(id, names, servings, search_text)
          where foods.id = v.id`)
        if (process.stdout.isTTY) process.stdout.write(`\r  ${Math.min(i + 500, updates.length)} / ${updates.length}`)
      }
    })
    console.log(`\ndone, ${updates.length} foods updated`)
  }
} finally {
  await close()
}
