import type { NutrientGroup } from '@/lib/nutrients/registry'

// The nutrients report as the screens read it (/api/v1/analytics/nutrients): the list on the
// nutrients page and one nutrient's own page share it.
export type NutrientStatus = 'low' | 'close' | 'good' | 'high' | 'maybe' | 'unsure' | 'none'
export interface NutrientItem {
  /** a nutrient, or one of the fats' own rows (omega3_epa_dha: EPA and DHA together) */
  code: string
  unit: string
  group: NutrientGroup
  avg: number
  avgFood: number
  avgSupp: number
  /** null: an amount without a reference (mono- and polyunsaturated fat) */
  reference: number | null
  standard: number | null
  own: boolean
  /** your own reference can be set (the reference intakes; not the fats' limits) */
  adjustable: boolean
  ul: number | null
  limit: boolean
  pct: number | null
  coverage: number
  status: NutrientStatus
  sources: { name: string; share: number }[]
  /** foods without this nutrient brought over 10 % of the energy: the amount is "at least" */
  incomplete: boolean
  /** foods eaten in the range that do not state this nutrient (counted as 0), most often eaten first */
  missingCount: number
  missing: { name: string; times: number }[]
}

export const STATUS_ORDER: NutrientStatus[] = ['low', 'high', 'close', 'maybe', 'unsure', 'good', 'none']
export const STATUS_COLOR: Record<NutrientStatus, string> = { low: 'var(--orange)', close: 'var(--yellow)', good: 'var(--green)', high: 'var(--red)', maybe: 'var(--grey)', unsure: 'var(--grey)', none: 'var(--label-2)' }


export interface NutrientReport {
  days: number
  items: NutrientItem[]
  fat?: { total: number; unsaturated: number; saturated: number; trans: number }
}
