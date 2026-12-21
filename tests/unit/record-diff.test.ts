import { describe, expect, it } from 'vitest'
import { bumpAmount, recordDiff } from '@/lib/client/recordDiff'

const e = (id: string, amount = 100, unit = 'g', mealSlot = 'lunch') => ({ id, amount, unit, mealSlot })

describe('record sheet save', () => {
  it('sends nothing when nothing changed', () => {
    const orig = [e('a'), e('b')]
    const d = recordDiff(orig, orig.map((x) => ({ entry: x, food: x.id, amount: x.amount, unit: x.unit })), 'lunch')
    expect(d).toEqual({ remove: [], patch: [], create: [] })
  })
  it('removes what was taken out, patches changed portions, creates new picks', () => {
    const orig = [e('a'), e('b'), e('c')]
    const d = recordDiff(orig, [{ entry: orig[0], food: 'a', amount: 150, unit: 'g' }, { entry: orig[2], food: 'c', amount: 100, unit: 'g' }, { food: 'new', amount: 1, unit: 'serving' }], 'lunch')
    expect(d.remove).toEqual(['b'])
    expect(d.patch).toEqual([{ id: 'a', amount: 150, unit: 'g', mealSlot: 'lunch' }])
    expect(d.create.map((x) => x.food)).toEqual(['new'])
  })
  it('moves every kept entry when the meal changes', () => {
    const orig = [e('a'), e('b')]
    const d = recordDiff(orig, orig.map((x) => ({ entry: x, food: x.id, amount: x.amount, unit: x.unit })), 'dinner')
    expect(d.patch.map((p) => [p.id, p.mealSlot])).toEqual([['a', 'dinner'], ['b', 'dinner']])
  })
  it('a unit change alone is a change', () => {
    const orig = [e('a', 1, 'serving')]
    expect(recordDiff(orig, [{ entry: orig[0], food: 'a', amount: 1, unit: 'serving:s2' }], 'lunch').patch).toHaveLength(1)
  })
  it('emptying the meal removes all of it', () => {
    expect(recordDiff([e('a'), e('b')], [], 'lunch').remove).toEqual(['a', 'b'])
  })
})

describe('the − and + of a picked food', () => {
  it('goes by half a serving', () => {
    expect(bumpAmount(1, 'serving', 1, 1)).toBe(1.5)
    expect(bumpAmount(1, 'serving:abc', -1, 1)).toBe(0.5)
  })
  it('never goes below one step', () => {
    expect(bumpAmount(0.5, 'serving', -1, 1)).toBe(0.5)
    expect(bumpAmount(10, 'g', -1, 5)).toBe(10)
  })
  it('steps grams by at least 10', () => {
    expect(bumpAmount(100, 'g', 1, 5)).toBe(110)
    expect(bumpAmount(100, 'g', 1, 25)).toBe(125)
  })
})
