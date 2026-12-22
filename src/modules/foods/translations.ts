// Names of catalogue foods in other languages, kept in the repository (seed/names/) because the
// sources only publish them in English (USDA) or German (Swiss database). The importers and the
// seed add them as they write foods; `npm run import:names` adds them to foods already imported.
//
//   seed/names/<locale>.tsv           source  sourceId  name (as the source writes it)  translation
//   seed/names/portions.<locale>.tsv  portion label after its number ("cup, chopped")  translation
//
// Lines starting with # are comments. A food is found by source and id first; USDA foods also by their
// exact name, because a new FNDDS release gives the same food a new id.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { Serving } from '@/lib/nutrients/calc'

export interface Translations {
  locale: string
  byId: Map<string, string>
  byName: Map<string, string>
  portions: Map<string, string>
}

const DIR = path.join(process.cwd(), 'seed', 'names')

function rows(file: string): string[][] {
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => l.replace(/\r$/, '').split('\t'))
}

/** The translations for one locale, from `dir` (seed/names); empty tables when there are none. */
export function loadTranslations(locale: string, dir = DIR): Translations {
  const byId = new Map<string, string>()
  const byName = new Map<string, string>()
  for (const [source, sourceId, name, zh] of rows(path.join(dir, `${locale}.tsv`))) {
    const t = zh?.trim()
    if (!t) continue
    if (source && sourceId) byId.set(`${source}:${sourceId}`, t)
    if (source === 'usda' && name) byName.set(name, t)
  }
  const portions = new Map<string, string>()
  for (const [en, zh] of rows(path.join(dir, `portions.${locale}.tsv`))) if (en && zh?.trim()) portions.set(en.trim().toLowerCase(), zh.trim())
  return { locale, byId, byName, portions }
}

const NUM = /^((?:\d+(?:[.,]\d+)?)(?:\s*(?:-|\s)\s*\d+\/\d+|\/\d+)?)\s+(.+)$/

/** A portion label in the translation's language: "1 cup, chopped" -> "1 杯，切碎". */
export function translatePortion(label: string, t: Translations): string | undefined {
  const whole = t.portions.get(label.trim().toLowerCase())
  if (whole) return whole
  const m = NUM.exec(label.trim())
  if (!m) return undefined
  const rest = t.portions.get(m[2].trim().toLowerCase())
  return rest ? `${m[1]} ${rest}` : undefined
}

interface Translatable {
  source: string
  sourceId: string | null
  name: string
  names?: Partial<Record<string, string>>
  servings?: Serving[]
}

/**
 * The food with its translated name and portion labels added. A name the source itself gives in that
 * language (or one added before) is kept: the translation only fills what is missing.
 */
export function translateFood<F extends Translatable>(f: F, t: Translations): F {
  const name = f.names?.[t.locale] ? undefined : (t.byId.get(`${f.source}:${f.sourceId}`) ?? (f.source === 'usda' ? t.byName.get(f.name) : undefined))
  let changed = false
  const servings = f.servings?.map((s) => {
    if (s.names?.[t.locale]) return s
    const label = translatePortion(s.label, t)
    if (!label) return s
    changed = true
    return { ...s, names: { ...s.names, [t.locale]: label } }
  })
  if (!name && !changed) return f
  return { ...f, ...(name ? { names: { ...f.names, [t.locale]: name } } : {}), ...(changed ? { servings } : {}) }
}

/** Every locale that has a names file in seed/names. */
export function translationLocales(dir = DIR): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => /^[A-Za-z]{2,3}(-[A-Za-z0-9]+)*\.tsv$/.test(f))
    .map((f) => f.replace(/\.tsv$/, ''))
}
