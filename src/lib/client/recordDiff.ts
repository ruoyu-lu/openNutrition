// What "Save" in the record sheet sends: the entries taken out, the ones whose portion or meal
// changed, and the new ones. Kept apart from the sheet so the rules can be tested.

export interface DiffItem<F> {
  /** the diary entry it already is; none for a food picked in this sheet */
  entry?: { id: string; amount: number; unit: string; mealSlot: string }
  food: F
  amount: number
  unit: string
}

export interface RecordDiff<F> {
  remove: string[]
  patch: { id: string; amount: number; unit: string; mealSlot: string }[]
  create: DiffItem<F>[]
}

export function recordDiff<F>(original: { id: string }[], list: DiffItem<F>[], meal: string): RecordDiff<F> {
  const kept = new Set(list.flatMap((i) => (i.entry ? [i.entry.id] : [])))
  return {
    remove: original.filter((e) => !kept.has(e.id)).map((e) => e.id),
    patch: list.flatMap((i) =>
      i.entry && (i.amount !== i.entry.amount || i.unit !== i.entry.unit || meal !== i.entry.mealSlot) ? [{ id: i.entry.id, amount: i.amount, unit: i.unit, mealSlot: meal }] : [],
    ),
    create: list.filter((i) => !i.entry),
  }
}

/** The next amount for the record sheet's − and + : half a serving, else steps of 10 g or ml (at least one step). */
export function bumpAmount(amount: number, unit: string, dir: 1 | -1, step: number): number {
  const s = unit.startsWith('serving') ? 0.5 : Math.max(step, 10)
  return Math.max(s, Math.round((amount + dir * s) * 100) / 100)
}
