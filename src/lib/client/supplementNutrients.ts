// What one dose of a supplement adds to the day, worked out exactly as the server does when the
// dose is logged (supplementContribution), so the list can say it before the tap.
import type { NutrientCode, NutrientMap } from '@/lib/nutrients/registry'
import { supplementContribution } from '@/modules/supplements/normalize'
import type { Supplement } from './types'

export function doseNutrients(s: Pick<Supplement, 'ingredients'>, servings: number): NutrientMap {
  return supplementContribution({ ingredients: s.ingredients }, servings).nutrients
}

/** The nutrients a short line names first: energy and the macros, then what a pill is usually taken for. */
const ORDER: NutrientCode[] = ['energy', 'protein', 'carbohydrate', 'fat', 'creatine', 'omega3_epa', 'omega3_dha', 'vitamin_d', 'vitamin_c', 'magnesium', 'zinc', 'iron', 'calcium', 'caffeine']

/** The codes of a map in the order a short line names them, the rest after. */
export function orderedCodes(n: NutrientMap): NutrientCode[] {
  const codes = Object.keys(n) as NutrientCode[]
  return [...ORDER.filter((c) => codes.includes(c)), ...codes.filter((c) => !ORDER.includes(c))]
}
