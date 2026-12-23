import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { GET as report } from '@/app/api/v1/analytics/nutrients/route'
import { POST as add } from '@/app/api/v1/diary/entries/route'
import { PATCH as patchMe } from '@/app/api/v1/me/route'
import { referenceFor, driStatus } from '@/lib/nutrients/dri'

let h: Awaited<ReturnType<typeof freshDb>>
let alice: Awaited<ReturnType<typeof signUp>>
const entry = (date: string, name: string, nutrients: Record<string, number>) => ({ date, mealSlot: 'lunch', custom: { name, nutrients }, amount: 1, unit: 'serving', sourceKind: 'custom' })

beforeAll(async () => {
  h = await freshDb()
  alice = await signUp('alice')
  await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { profile: { goal: 'maintain', sex: 'female', birthYear: 1996, heightCm: 168, everyday: 'mixed', trainingDays: 3 } } } })
  for (const d of ['2026-10-10', '2026-10-11']) {
    // iron and vitamin C stated on everything; calcium only on a small part of the energy
    await call(add, 'POST', '/x', { cookie: alice.cookie, body: entry(d, 'Lentil bowl', { energy: 1500, iron: 6, vitamin_c: 90, sodium: 2600 }) })
    await call(add, 'POST', '/x', { cookie: alice.cookie, body: entry(d, 'Yogurt', { energy: 300, iron: 0, vitamin_c: 0, calcium: 400 }) })
  }
})
afterAll(() => h.close())

describe('reference values', () => {
  it('depend on sex and age', () => {
    expect(referenceFor('iron', 'female', 30)?.value).toBe(18)
    expect(referenceFor('iron', 'female', 55)?.value).toBe(8)
    expect(referenceFor('iron', 'male', 30)?.value).toBe(8)
    expect(referenceFor('magnesium', 'other', 40)?.value).toBe(370)
    expect(referenceFor('energy', 'male', 30)).toBeNull()
  })
  it('treats a total with foods missing as a lower bound: only "maybe" low, but a reached reference or a passed limit stays certain', () => {
    const ref = { value: 100, ul: 200, limit: false }
    expect(driStatus(50, ref, true)).toBe('low')
    expect(driStatus(90, ref, true)).toBe('close')
    expect(driStatus(50, ref, false)).toBe('maybe')
    expect(driStatus(90, ref, false)).toBe('maybe')
    expect(driStatus(120, ref, false)).toBe('good')
    expect(driStatus(250, ref, true)).toBe('high')
    expect(driStatus(250, ref, false)).toBe('high')
    const sodium = { value: 2300, ul: null, limit: true }
    expect(driStatus(2600, sodium, true)).toBe('high')
    expect(driStatus(2600, sodium, false)).toBe('high')
    expect(driStatus(1200, sodium, true)).toBe('good')
    expect(driStatus(1200, sodium, false)).toBe('unsure')
  })
})

describe('nutrient report', () => {
  it('averages per logged day, judges iron low for a woman, calcium maybe low, sodium high, with sources', async () => {
    const r = await call(report, 'GET', '/x?from=2026-10-09&to=2026-10-11', { cookie: alice.cookie })
    expect(r.status).toBe(200)
    expect(r.json).toMatchObject({ days: 2, sex: 'female' })
    const by = Object.fromEntries(r.json.items.map((i: { code: string }) => [i.code, i]))
    expect(by.iron).toMatchObject({ avg: 6, reference: 18, status: 'low', coverage: 1, incomplete: false, missingCount: 0, missing: [] })
    expect(by.iron.sources[0]).toEqual({ name: 'Lentil bowl', share: 1 })
    expect(by.vitamin_c).toMatchObject({ avg: 90, status: 'good' })
    // the lentil bowl does not state calcium: counted as 0, named, and the 400 mg is "at least"
    expect(by.calcium).toMatchObject({ avg: 400, status: 'maybe', incomplete: true, missingCount: 1, missing: [{ name: 'Lentil bowl', times: 2 }] })
    expect(by.calcium.coverage).toBeCloseTo(300 / 1800, 2)
    // the yogurt does not state sodium, but what is known already passes the limit
    expect(by.sodium).toMatchObject({ status: 'high', limit: true, missingCount: 1 })
  })
  it('never names a zero-energy entry as missing, and a reached reference with gaps is still covered', async () => {
    const bob = await signUp('bob-lower-bound')
    await call(add, 'POST', '/x', { cookie: bob.cookie, body: entry('2026-10-12', 'Water', { energy: 0 }) })
    await call(add, 'POST', '/x', { cookie: bob.cookie, body: entry('2026-10-12', 'Orange juice', { energy: 110, vitamin_c: 120 }) })
    await call(add, 'POST', '/x', { cookie: bob.cookie, body: entry('2026-10-12', 'Instant noodles', { energy: 490 }) })
    const r = await call(report, 'GET', '/x?from=2026-10-12&to=2026-10-12', { cookie: bob.cookie })
    const by = Object.fromEntries(r.json.items.map((i: { code: string }) => [i.code, i]))
    expect(by.vitamin_c).toMatchObject({ avg: 120, status: 'good', incomplete: true, missingCount: 1, missing: [{ name: 'Instant noodles', times: 1 }] })
    expect(by.sodium).toMatchObject({ avg: 0, status: 'unsure', missingCount: 2 })
    expect(by.iron).toMatchObject({ status: 'maybe' })
  })
  it('lets a small food without the data pass: the total and the verdict stay as they are, the food is still named', async () => {
    const cara = await signUp('cara-bread')
    await call(add, 'POST', '/x', { cookie: cara.cookie, body: entry('2026-10-13', 'Rice and beans', { energy: 1900, iron: 4, calcium: 300 }) })
    await call(add, 'POST', '/x', { cookie: cara.cookie, body: entry('2026-10-13', 'Slice of bread', { energy: 80 }) })
    const r = await call(report, 'GET', '/x?from=2026-10-13&to=2026-10-13', { cookie: cara.cookie })
    const by = Object.fromEntries(r.json.items.map((i: { code: string }) => [i.code, i]))
    // 80 of 1980 kcal is about 4 %: under the 10 % line
    expect(by.iron).toMatchObject({ avg: 4, status: 'low', incomplete: false, missingCount: 1, missing: [{ name: 'Slice of bread', times: 1 }] })
    expect(by.calcium).toMatchObject({ status: 'low', incomplete: false })
  })
  it('lists the fats in reading order: saturated against 10 % of the energy, EPA and DHA as one, and the make-up of the fat', async () => {
    const dan = await signUp('dan-fats')
    // 1800 kcal: saturated may be up to 20 g, trans up to 2 g
    await call(add, 'POST', '/x', { cookie: dan.cookie, body: entry('2026-10-14', 'Salmon and rice', { energy: 1500, fat: 40, saturated_fat: 8, monounsaturated_fat: 14, polyunsaturated_fat: 12, omega3_ala: 0.4, omega3_epa: 600, omega3_dha: 900, cholesterol: 120 }) })
    await call(add, 'POST', '/x', { cookie: dan.cookie, body: entry('2026-10-14', 'Butter cookie', { energy: 300, fat: 16, saturated_fat: 15, trans_fat: 0.5 }) })
    const r = await call(report, 'GET', '/x?from=2026-10-14&to=2026-10-14', { cookie: dan.cookie })
    const fats = r.json.items.filter((i: { group: string }) => i.group === 'fat')
    expect(fats.map((i: { code: string }) => i.code)).toEqual(['saturated_fat', 'trans_fat', 'monounsaturated_fat', 'polyunsaturated_fat', 'omega3_ala', 'omega3_epa_dha', 'cholesterol'])
    const by = Object.fromEntries(fats.map((i: { code: string }) => [i.code, i]))
    expect(by.saturated_fat).toMatchObject({ avg: 23, reference: 20, limit: true, status: 'high', adjustable: false })
    expect(by.monounsaturated_fat).toMatchObject({ avg: 14, reference: null, status: 'none' })
    expect(by.omega3_epa_dha).toMatchObject({ avg: 1500, unit: 'mg', reference: 250, status: 'good' })
    expect(by.omega3_ala).toMatchObject({ adjustable: true })
    // the cookie (300 of 1800 kcal, over 10 %) states no cholesterol: at least 120 mg, still under 300
    expect(by.cholesterol).toMatchObject({ avg: 120, incomplete: true, status: 'unsure' })
    expect(r.json.fat).toEqual({ total: 56, unsaturated: 26, saturated: 23.5, trans: 0.5 })
  })
  it('your own number replaces the reference until you take it back'
, async () => {
    const set = (refs: Record<string, number>) => call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { nutrientRefs: refs } } })
    expect((await set({ iron: 6 })).status).toBe(200)
    const get = async () => Object.fromEntries((await call(report, 'GET', '/x?from=2026-10-09&to=2026-10-11', { cookie: alice.cookie })).json.items.map((i: { code: string }) => [i.code, i]))
    expect((await get()).iron).toMatchObject({ reference: 6, standard: 18, own: true, status: 'good' })
    expect((await set({ gold: 1 } as Record<string, number>)).status).toBe(400)
    expect((await set({ iron: -1 })).status).toBe(400)
    await set({})
    expect((await get()).iron).toMatchObject({ reference: 18, own: false, status: 'low' })
  })
})
