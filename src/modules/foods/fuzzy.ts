// Typo-tolerant search through the trigram index (foods and supplements).
import { sql } from 'drizzle-orm'
import type { Db } from '@/db'

/**
 * The fuzzy match ("protien" finds "protein") through the trigram index: `key <% search_text` is
 * `word_similarity(key, search_text) >= threshold`, but the GIN index can answer it, where the function
 * form makes Postgres compute the similarity of every row in the catalogue (a quarter of a second for
 * 15,000 foods, on every keystroke). The threshold is a setting, so it is set for this transaction only.
 */
export const FUZZY_THRESHOLD = 0.45
/** at most this many fuzzy candidates (a one-letter typo of a common word matches a few hundred) */
export const FUZZY_LIMIT = 2000
export async function withFuzzyThreshold<T>(db: Db, fn: (tx: Db) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('pg_trgm.word_similarity_threshold', ${String(FUZZY_THRESHOLD)}, true)`)
    return fn(tx as unknown as Db)
  })
}
