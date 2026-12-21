// The "assistant" token scope: what the MCP server (integrations/mcp-worker) may do with a person's
// token, and what it may not.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { POST as createToken } from '@/app/api/v1/me/tokens/route'
import { GET as searchFoods } from '@/app/api/v1/foods/route'
import { GET as recentFoods } from '@/app/api/v1/foods/recent/route'
import { GET as getDay } from '@/app/api/v1/diary/[date]/route'
import { POST as addEntry } from '@/app/api/v1/diary/entries/route'
import { DELETE as deleteEntry, PATCH as patchEntry } from '@/app/api/v1/diary/entries/[id]/route'
import { GET as history } from '@/app/api/v1/analytics/history/route'
import { GET as nutrients } from '@/app/api/v1/analytics/nutrients/route'
import { GET as getTargets, PUT as putTargets } from '@/app/api/v1/me/targets/route'
import { GET as stack } from '@/app/api/v1/stack/route'
import { GET as weights, POST as addWeight } from '@/app/api/v1/body-weights/route'
import { PATCH as patchMe } from '@/app/api/v1/me/route'
import { GET as listTokens } from '@/app/api/v1/me/tokens/route'

let h: Awaited<ReturnType<typeof freshDb>>
let ana: Awaited<ReturnType<typeof signUp>>
let bob: Awaited<ReturnType<typeof signUp>>
let auth: Record<string, string>

beforeAll(async () => {
  h = await freshDb()
  ana = await signUp('ana')
  bob = await signUp('bob')
  const r = await call(createToken, 'POST', '/x', { cookie: ana.cookie, body: { name: 'Claude', scopes: ['assistant'] } })
  expect(r.status).toBe(201)
  expect(r.json.record.scopes).toEqual(['assistant'])
  auth = { authorization: `Bearer ${r.json.token}` }
})
afterAll(() => h.close())

describe('an assistant token', () => {
  it('logs a meal, reads it back, changes and deletes it', async () => {
    const add = await call(addEntry, 'POST', '/x', { headers: auth, body: { date: '2026-12-20', mealSlot: 'lunch', amount: 1, unit: 'serving', sourceKind: 'custom', custom: { name: 'Rice bowl', nutrients: { energy: 600, protein: 30 } } } })
    expect(add.status).toBe(201)
    const id = add.json.entry.id
    const day = await call(getDay, 'GET', '/x', { headers: auth, params: { date: '2026-12-20' } })
    expect(day.status).toBe(200)
    expect(day.json.meals.find((m: { id: string }) => m.id === 'lunch').entries).toHaveLength(1)
    expect(Math.round(day.json.totals.food.totals.energy)).toBe(600)
    expect((await call(patchEntry, 'PATCH', '/x', { headers: auth, params: { id }, body: { amount: 2 } })).status).toBe(200)
    const again = await call(getDay, 'GET', '/x', { headers: auth, params: { date: '2026-12-20' } })
    expect(Math.round(again.json.totals.food.totals.energy)).toBe(1200)
    expect((await call(deleteEntry, 'DELETE', '/x', { headers: auth, params: { id } })).status).toBeLessThan(300)
  })

  it('searches foods and reads totals, targets, supplements and weight', async () => {
    expect((await call(searchFoods, 'GET', '/x?q=rice', { headers: auth })).status).toBe(200)
    expect((await call(recentFoods, 'GET', '/x', { headers: auth })).status).toBe(200)
    expect((await call(history, 'GET', '/x?from=2026-12-14&to=2026-12-20', { headers: auth })).status).toBe(200)
    expect((await call(nutrients, 'GET', '/x?from=2026-12-14&to=2026-12-20', { headers: auth })).status).toBe(200)
    expect((await call(getTargets, 'GET', '/x?date=2026-12-20', { headers: auth })).status).toBe(200)
    expect((await call(stack, 'GET', '/x?date=2026-12-20', { headers: auth })).status).toBe(200)
    expect((await call(addWeight, 'POST', '/x', { headers: auth, body: { date: '2026-12-20', weightKg: 70.4 } })).status).toBeLessThan(300)
    const w = await call(weights, 'GET', '/x?from=2026-12-14&to=2026-12-20', { headers: auth })
    expect(w.status).toBe(200)
  })

  it('cannot change targets, settings or tokens', async () => {
    expect((await call(putTargets, 'PUT', '/x', { headers: auth, body: { energy: 9999 } })).status).toBe(403)
    expect((await call(patchMe, 'PATCH', '/x', { headers: auth, body: { displayName: 'x' } })).status).toBe(403)
    expect((await call(listTokens, 'GET', '/x', { headers: auth })).status).toBe(403)
    expect((await call(createToken, 'POST', '/x', { headers: auth, body: { name: 'more', scopes: ['assistant'] } })).status).toBe(403)
  })

  it('reaches only its own person', async () => {
    const b = await call(addEntry, 'POST', '/x', { cookie: bob.cookie, body: { date: '2026-12-20', mealSlot: 'lunch', amount: 1, unit: 'serving', sourceKind: 'custom', custom: { name: 'Bob only', nutrients: { energy: 100 } } } })
    expect(b.status).toBe(201)
    expect((await call(deleteEntry, 'DELETE', '/x', { headers: auth, params: { id: b.json.entry.id } })).status).toBe(404)
  })

  it('a summary:read token still cannot log', async () => {
    const r = await call(createToken, 'POST', '/x', { cookie: ana.cookie, body: { name: 'Gym', scopes: ['summary:read'] } })
    const read = { authorization: `Bearer ${r.json.token}` }
    expect((await call(addEntry, 'POST', '/x', { headers: read, body: { date: '2026-12-20', mealSlot: 'lunch', amount: 1, unit: 'serving', sourceKind: 'custom', custom: { name: 'x', nutrients: { energy: 1 } } } })).status).toBe(403)
    expect((await call(getDay, 'GET', '/x', { headers: read, params: { date: '2026-12-20' } })).status).toBe(403)
  })
})
