// The MCP worker (integrations/mcp-worker) end to end: its fetch goes straight to this app's
// route handlers, with a real "assistant" token, on an in-memory database.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { handle, sameKey } from '../../integrations/mcp-worker/src/index'
import { PROTOCOL_VERSIONS } from '../../integrations/mcp-worker/src/mcp'
import { today } from '../../integrations/mcp-worker/src/api'
import { POST as createToken } from '@/app/api/v1/me/tokens/route'
import * as foods from '@/app/api/v1/foods/route'
import * as food from '@/app/api/v1/foods/[id]/route'
import * as recent from '@/app/api/v1/foods/recent/route'
import * as day from '@/app/api/v1/diary/[date]/route'
import * as entries from '@/app/api/v1/diary/entries/route'
import * as entry from '@/app/api/v1/diary/entries/[id]/route'
import * as history from '@/app/api/v1/analytics/history/route'
import * as nutrients from '@/app/api/v1/analytics/nutrients/route'
import * as targets from '@/app/api/v1/me/targets/route'
import * as stack from '@/app/api/v1/stack/route'
import * as intakes from '@/app/api/v1/intakes/route'
import * as weights from '@/app/api/v1/body-weights/route'

type Mod = Record<string, unknown>
const ROUTES: [RegExp, Mod, string[]][] = [
  [/^\/api\/v1\/foods$/, foods, []],
  [/^\/api\/v1\/foods\/recent$/, recent, []],
  [/^\/api\/v1\/foods\/([^/]+)$/, food, ['id']],
  [/^\/api\/v1\/diary\/entries$/, entries, []],
  [/^\/api\/v1\/diary\/entries\/([^/]+)$/, entry, ['id']],
  [/^\/api\/v1\/diary\/(\d{4}-\d{2}-\d{2})$/, day, ['date']],
  [/^\/api\/v1\/analytics\/history$/, history, []],
  [/^\/api\/v1\/analytics\/nutrients$/, nutrients, []],
  [/^\/api\/v1\/me\/targets$/, targets, []],
  [/^\/api\/v1\/stack$/, stack, []],
  [/^\/api\/v1\/intakes$/, intakes, []],
  [/^\/api\/v1\/body-weights$/, weights, []],
]
/** fetch, as the worker does it, answered by the route handlers in this process */
async function appFetch(input: string, init?: RequestInit): Promise<Response> {
  const url = new URL(input)
  for (const [re, mod, names] of ROUTES) {
    const m = re.exec(url.pathname)
    if (!m) continue
    const fn = mod[(init?.method ?? 'GET').toUpperCase()] as ((req: Request, ctx: unknown) => Promise<Response>) | undefined
    if (!fn) return new Response('{"error":{"code":"method"}}', { status: 405 })
    const params = Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1])]))
    return fn(new Request(url, init), { params: Promise.resolve(params) })
  }
  return new Response('{"error":{"code":"not_found","message":"no route"}}', { status: 404 })
}

const KEY = 'k'.repeat(16) + '-test-access-key-1234'
let h: Awaited<ReturnType<typeof freshDb>>
let env: { OPENNUTRITION_URL: string; OPENNUTRITION_TOKEN: string; MCP_ACCESS_KEY: string; TIMEZONE: string }
let oatsId: string
let cupUnit: string
let n = 0

const post = (body: unknown, path = `/mcp/${KEY}`, headers: Record<string, string> = {}) =>
  handle(new Request(`https://mcp.example.workers.dev${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }), env, appFetch)
async function rpc(method: string, params?: unknown) {
  const res = await post({ jsonrpc: '2.0', id: ++n, method, params })
  expect(res.status).toBe(200)
  return res.json() as Promise<{ result?: any; error?: { code: number; message: string } }> // eslint-disable-line @typescript-eslint/no-explicit-any
}
const tool = async (name: string, args: Record<string, unknown> = {}) => (await rpc('tools/call', { name, arguments: args })).result

beforeAll(async () => {
  h = await freshDb()
  const ana = await signUp('ana')
  const tok = await call(createToken, 'POST', '/x', { cookie: ana.cookie, body: { name: 'Claude', scopes: ['assistant'] } })
  env = { OPENNUTRITION_URL: 'https://nutrition.example.com/', OPENNUTRITION_TOKEN: tok.json.token, MCP_ACCESS_KEY: KEY, TIMEZONE: 'Asia/Shanghai' }
  const made = await call(foods.POST as never, 'POST', '/api/v1/foods', { cookie: ana.cookie, body: { name: 'Oat flakes', basisUnit: 'g', nutrients: { energy: 370, protein: 13, carbohydrate: 59, fat: 7 }, servings: [{ id: 'cup', label: '1 cup', quantity: 80, unit: 'g' }], defaultServingId: 'cup' } })
  expect(made.status).toBe(201)
  oatsId = made.json.food.id
})
afterAll(() => h.close())

describe('access', () => {
  it('needs the key, in the path or as a bearer header', async () => {
    const init = { jsonrpc: '2.0', id: 1, method: 'ping' }
    expect((await post(init, '/mcp')).status).toBe(401)
    expect((await post(init, '/mcp/wrong-key-wrong-key-wrong-key')).status).toBe(401)
    expect((await post(init, '/mcp', { authorization: `Bearer ${KEY}` })).status).toBe(200)
    expect((await post(init)).status).toBe(200)
  })
  it('refuses to run half set up, or with a short key', async () => {
    const res = await handle(new Request('https://x/mcp/abc', { method: 'POST', body: '{}' }), { ...env, MCP_ACCESS_KEY: 'short' }, appFetch)
    expect(res.status).toBe(500)
    const none = await handle(new Request('https://x/mcp/abc', { method: 'POST', body: '{}' }), { ...env, OPENNUTRITION_TOKEN: '' }, appFetch)
    expect(none.status).toBe(500)
  })
  it('compares keys fully', () => {
    expect(sameKey('abc', 'abc')).toBe(true)
    expect(sameKey('abc', 'abd')).toBe(false)
    expect(sameKey('abc', 'abcd')).toBe(false)
  })
})

describe('the protocol', () => {
  it('initializes with the asked version when known, else the newest', async () => {
    const a = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })
    expect(a.result.protocolVersion).toBe('2025-06-18')
    expect(a.result.capabilities.tools).toBeTruthy()
    expect(a.result.instructions).toMatch(/Never invent nutrient values/)
    const b = await rpc('initialize', { protocolVersion: '1999-01-01' })
    expect(b.result.protocolVersion).toBe(PROTOCOL_VERSIONS[0])
  })
  it('answers notifications with 202 and nothing else; GET is not offered', async () => {
    const res = await post({ jsonrpc: '2.0', method: 'notifications/initialized' })
    expect(res.status).toBe(202)
    expect(await res.text()).toBe('')
    expect((await handle(new Request(`https://x/mcp/${KEY}`), env, appFetch)).status).toBe(405)
  })
  it('lists the tools with schemas', async () => {
    const r = await rpc('tools/list')
    const names = r.result.tools.map((t: { name: string }) => t.name)
    expect(names).toEqual(expect.arrayContaining(['search_foods', 'log_meal', 'get_day', 'update_entry', 'delete_entry', 'get_summary', 'list_supplements', 'log_supplement', 'log_weight', 'get_weights']))
    for (const t of r.result.tools) expect(t.inputSchema.type).toBe('object')
  })
  it('unknown methods and tools are errors; bad JSON is a parse error', async () => {
    expect((await rpc('nope')).error?.code).toBe(-32601)
    expect((await rpc('tools/call', { name: 'nope' })).error?.code).toBe(-32602)
    const res = await handle(new Request(`https://x/mcp/${KEY}`, { method: 'POST', body: '{oops' }), env, appFetch)
    expect(res.status).toBe(400)
  })
  it('answers a batch in one response', async () => {
    const res = await post([{ jsonrpc: '2.0', id: 'a', method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 'b', method: 'ping' }])
    const out = await res.json()
    expect(out.map((x: { id: string }) => x.id)).toEqual(['a', 'b'])
  })
})

describe('the tools', () => {
  it('search finds the food with its units', async () => {
    const r = await tool('search_foods', { query: 'oat' })
    expect(r.isError).toBe(false)
    const hit = r.structuredContent.results[0]
    expect(hit.food_id).toBe(oatsId)
    expect(hit.nutrients_per.kcal).toBe(370)
    expect(hit.units).toEqual(expect.arrayContaining(['g', expect.objectContaining({ label: '1 cup', equals: '80 g', default: true })]))
    cupUnit = hit.units.find((u: { label?: string }) => u.label === '1 cup').unit
    expect(cupUnit).toMatch(/^serving:/)
  })

  it('a dry run saves nothing and shows the database numbers', async () => {
    const r = await tool('log_meal', { meal: 'breakfast', date: '2026-12-20', dry_run: true, items: [{ food_id: oatsId, amount: 60, unit: 'g' }] })
    expect(r.structuredContent.would_log[0]).toMatchObject({ kcal: 222, protein_g: 7.8 })
    expect((await tool('get_day', { date: '2026-12-20' })).structuredContent.total.kcal ?? 0).toBe(0)
  })

  it('logs by id and by query; the nutrients come from the food, not the caller', async () => {
    const r = await tool('log_meal', { meal: 'breakfast', date: '2026-12-20', items: [{ food_id: oatsId, amount: 60, unit: 'g' }, { query: 'oat flakes', amount: 1, unit: cupUnit, kcal: 1 }] })
    expect(r.isError).toBe(false)
    const [a, b] = r.structuredContent.logged
    expect(a.kcal).toBe(222)
    expect(b.kcal).toBe(296) // 80 g of 370 kcal / 100 g
    expect(r.structuredContent.day_total.kcal).toBe(518)
    const d = (await tool('get_day', { date: '2026-12-20' })).structuredContent
    const breakfast = d.meals.find((m: { meal: string }) => m.meal === 'breakfast')
    expect(breakfast.entries).toHaveLength(2)
    expect(breakfast.kcal).toBe(518)
  })

  it('nothing is logged when one item is wrong', async () => {
    const r = await tool('log_meal', { meal: 'lunch', date: '2026-12-20', items: [{ food_id: oatsId, amount: 50 }, { query: 'zzzz no such food', amount: 100 }] })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/Nothing was logged/)
    const lunch = (await tool('get_day', { date: '2026-12-20' })).structuredContent.meals.find((m: { meal: string }) => m.meal === 'lunch')
    expect(lunch.entries).toHaveLength(0)
  })

  it('a unit the food does not have is caught before saving', async () => {
    const r = await tool('log_meal', { meal: 'lunch', date: '2026-12-20', items: [{ food_id: oatsId, amount: 1, unit: 'serving:nope' }] })
    expect(r.isError).toBe(true)
  })

  it('changes, then deletes an entry', async () => {
    const d = (await tool('get_day', { date: '2026-12-20' })).structuredContent
    const id = d.meals.find((m: { meal: string }) => m.meal === 'breakfast').entries[0].entry_id
    const up = await tool('update_entry', { entry_id: id, amount: 100 })
    expect(up.structuredContent.updated.kcal).toBe(370)
    expect((await tool('delete_entry', { entry_id: id })).isError).toBe(false)
    const after = (await tool('get_day', { date: '2026-12-20' })).structuredContent
    expect(after.total.kcal).toBe(296)
  })

  it('a custom dish is logged as an estimate', async () => {
    const r = await tool('log_custom_food', { meal: 'dinner', date: '2026-12-20', name: '牛肉面', kcal: 650, protein_g: 30 })
    expect(r.structuredContent.logged).toMatchObject({ name: '牛肉面', kcal: 650, protein_g: 30, estimated: true })
  })

  it('summarises a period and logs weight', async () => {
    const s = (await tool('get_summary', { from: '2026-12-14', to: '2026-12-20' })).structuredContent
    expect(s.logged_days).toBe(1)
    expect(s.average_per_logged_day.kcal).toBe(946)
    expect((await tool('log_weight', { weight_kg: 70.4, date: '2026-12-20' })).isError).toBe(false)
    const w = (await tool('get_weights', { from: '2026-12-14', to: '2026-12-20' })).structuredContent
    expect(w.weights).toEqual([{ date: '2026-12-20', weight_kg: 70.4 }])
  })

  it('rejects bad input with a message the model can act on', async () => {
    const r = await tool('get_day', { date: '20.12.2026' })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/YYYY-MM-DD/)
    expect((await tool('get_summary', { from: '2026-01-01', to: '2026-12-20' })).isError).toBe(true)
  })

  it('a revoked or wrong token says so', async () => {
    const res = await handle(new Request(`https://x/mcp/${KEY}`, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_day', arguments: {} } }) }), { ...env, OPENNUTRITION_TOKEN: 'on_wrong' }, appFetch)
    const out = await res.json()
    expect(out.result.isError).toBe(true)
    expect(out.result.content[0].text).toMatch(/rejected the token/)
  })

  it('"today" is the date in the configured time zone', () => {
    expect(today('Asia/Shanghai', new Date('2026-12-20T17:30:00Z'))).toBe('2026-12-21')
    expect(today('America/Los_Angeles', new Date('2026-12-20T05:00:00Z'))).toBe('2026-12-19')
  })
})
