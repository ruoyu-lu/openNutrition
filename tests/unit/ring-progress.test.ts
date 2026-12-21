import { describe, expect, it } from 'vitest'
import { ringProgress } from '@/components/ActivityRings'
import { ringSpecs, DEFAULT_RINGS } from '@/lib/client/rings'

describe('ring progress', () => {
  it('is value over goal, and may pass a full ring', () => {
    expect(ringProgress(950, 1900)).toBe(0.5)
    expect(ringProgress(2850, 1900)).toBe(1.5)
  })
  it('is empty without a goal or a value, never negative', () => {
    expect(ringProgress(500, 0)).toBe(0)
    expect(ringProgress(500, null)).toBe(0)
    expect(ringProgress(undefined, 100)).toBe(0)
    expect(ringProgress(-5, 100)).toBe(0)
  })
  it('the default rings read energy, protein and carbs, in that order', () => {
    const specs = ringSpecs(DEFAULT_RINGS, { values: { energy: 1128, protein: 63, carbohydrate: 148 }, targets: { energy: 1900, protein: 120, carbohydrate: 200 } })
    expect(specs.map((s) => Math.round(ringProgress(s.value, s.goal) * 100))).toEqual([59, 53, 74])
  })
})
