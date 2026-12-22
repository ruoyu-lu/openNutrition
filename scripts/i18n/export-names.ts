// List the names, categories and portion labels of source files, without a database, so they can be
// translated (see data/names/README.md). Uses the same normalizers as the importers, so what it lists
// is exactly what an import would store.
//
//   npx tsx scripts/i18n/export-names.ts out.jsonl FoodData_Central_sr_legacy_*.json FoodData_Central_survey_*.json Schweizer_Nahrwertdatenbank.xlsx
//
// One JSON object a line: {source, sourceId, name, category, servings}.
import { createWriteStream } from 'node:fs'
import readXlsxFile from 'read-excel-file/node'
import { normalizeFdcFood } from '../../src/modules/sources/usda'
import { mapSwissHeader, normalizeSwissRow } from '../../src/modules/sources/swiss'
import type { NormalizedFood } from '../../src/modules/sources/types'
import { streamJsonArray } from '../import/lib'

const [out, ...files] = process.argv.slice(2)
if (!out || !files.length) {
  console.error('usage: tsx scripts/i18n/export-names.ts <out.jsonl> <usda.json|swiss.xlsx>...')
  process.exit(1)
}
const w = createWriteStream(out)
let n = 0
const put = (f: NormalizedFood | null) => {
  if (!f) return
  w.write(JSON.stringify({ source: f.source, sourceId: f.sourceId, name: f.name, category: f.category ?? null, servings: (f.servings ?? []).map((s) => s.label) }) + '\n')
  n++
}
for (const file of files) {
  const before = n
  if (/\.xlsx$/i.test(file)) {
    for (const { sheet, data } of await readXlsxFile(file)) {
      const kind = /Generisch/i.test(sheet) ? 'generic' : /Marken/i.test(sheet) ? 'brand' : null
      if (!kind) continue
      const hi = data.findIndex((r) => r.some((c) => c === 'ID') && r.some((c) => c === 'Name'))
      if (hi < 0) continue
      const map = mapSwissHeader(data[hi].map((c) => (c === null ? null : String(c))))
      for (const row of data.slice(hi + 1)) put(normalizeSwissRow(row as (string | number | null)[], map, kind, null))
    }
  } else {
    for await (const food of streamJsonArray(file)) put(normalizeFdcFood(food))
  }
  console.log(`${file}: ${n - before}`)
}
w.end()
console.log(`${n} foods -> ${out}`)
