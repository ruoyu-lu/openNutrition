// The tools Claude can call. The assistant says what was eaten and how much; openNutrition's own
// food database and maths give the nutrients. Previews use the very same calculation as the app
// (src/lib/nutrients/calc.ts), bundled in.
import { nutrientsFor, type NutritionBasis } from '../../../src/lib/nutrients/calc'
import { addDays, ApiError, today, type Api, type Env } from './api'

type Json = Record<string, unknown>

export interface Tool {
  name: string
  title: string
  description: string
  inputSchema: Json
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean }
  run: (args: Json, ctx: { api: Api; env: Env }) => Promise<unknown>
}

/* ---------------------------------------------------------------- shapes from the API ---- */

interface Food {
  id: string
  name: string
  brand: string | null
  source: string
  basisUnit: 'g' | 'ml' | 'serving'
  nutrients: Record<string, number>
  servings: { id: string; label: string; quantity: number; unit: 'g' | 'ml' | 'serving' }[]
  defaultServingId: string | null
  density: number | null
  packageQuantity: number | null
  packageUnit: 'g' | 'ml' | null
  names?: Record<string, string>
}
interface Entry {
  id: string
  name: string
  brand: string | null
  amount: number
  unit: string
  equivalentQuantity: number | null
  equivalentUnit: string | null
  nutrients: Record<string, number>
  estimated?: boolean
}
interface Day {
  date: string
  meals: { id: string; name: string; entries: Entry[]; subtotal: { totals: Record<string, number> } }[]
  /** entries logged as drinks in the past (water tracking went in Dec 2026); still part of the totals */
  drinks?: { entries?: Entry[]; subtotal?: { totals: Record<string, number> } }
  totals: { food: { totals: Record<string, number> }; combined: { totals: Record<string, number> } }
}

/* ---------------------------------------------------------------------------- helpers ---- */

const KEY = ['energy', 'protein', 'carbohydrate', 'fat', 'fibre', 'sugars', 'saturated_fat', 'sodium'] as const
const LABEL: Record<string, string> = { energy: 'kcal', protein: 'protein_g', carbohydrate: 'carbs_g', fat: 'fat_g', fibre: 'fibre_g', sugars: 'sugars_g', saturated_fat: 'saturated_fat_g', sodium: 'sodium_mg' }

const r1 = (v: number) => Math.round(v * 10) / 10

/** The nutrients people talk about, rounded, with readable names (kcal, protein_g, ...). */
export function keyNutrients(n: Record<string, number | undefined> | undefined): Record<string, number> {
  const out: Record<string, number> = {}
  for (const k of KEY) if (n?.[k] !== undefined) out[LABEL[k]] = k === 'energy' || k === 'sodium' ? Math.round(n[k]!) : r1(n[k]!)
  return out
}

const basisOf = (f: Food): NutritionBasis => ({
  basisUnit: f.basisUnit,
  nutrients: f.nutrients,
  density: f.density,
  servings: f.servings,
  defaultServingId: f.defaultServingId,
  packageQuantity: f.packageQuantity && f.packageUnit ? { quantity: f.packageQuantity, unit: f.packageUnit } : null,
})

/** What `amount` `unit` of a food holds, by the app's own maths; null when the unit does not fit the food. */
export function preview(f: Food, amount: number, unit: string): Record<string, number> | null {
  try {
    return keyNutrients(nutrientsFor(basisOf(f), { amount, unit }).nutrients)
  } catch {
    return null
  }
}

function foodSummary(f: Food, locale = 'zh-Hans') {
  return {
    food_id: f.id,
    name: f.names?.[locale] ?? f.names?.zh ?? f.name,
    ...(f.names?.[locale] || f.names?.zh ? { name_en: f.name } : {}),
    brand: f.brand ?? undefined,
    source: f.source,
    per: f.basisUnit === 'serving' ? '1 serving' : `100 ${f.basisUnit}`,
    nutrients_per: keyNutrients(f.nutrients),
    units: [
      ...(f.basisUnit === 'serving' ? [] : [f.basisUnit]),
      ...f.servings.map((s) => ({ unit: `serving:${s.id}`, label: s.label, ...(s.unit === 'serving' ? {} : { equals: `${s.quantity} ${s.unit}` }), ...(s.id === f.defaultServingId ? { default: true } : {}) })),
    ],
  }
}

function entrySummary(e: Entry) {
  return {
    entry_id: e.id,
    name: e.name,
    amount: e.amount,
    unit: e.unit,
    ...(e.equivalentQuantity && e.equivalentUnit && e.unit !== e.equivalentUnit ? { about: `${Math.round(e.equivalentQuantity)} ${e.equivalentUnit}` } : {}),
    ...keyNutrients(e.nutrients),
    ...(e.estimated ? { estimated: true } : {}),
  }
}

const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
function dateArg(v: unknown, env: Env): string {
  if (v === undefined || v === null || v === '') return today(env.TIMEZONE)
  if (v === 'today') return today(env.TIMEZONE)
  if (v === 'yesterday') return addDays(today(env.TIMEZONE), -1)
  if (!isDate(v)) throw new ToolError('date must be YYYY-MM-DD, "today" or "yesterday"')
  return v
}
function num(v: unknown, name: string, { min = 0, max = 100000 } = {}): number {
  const n = typeof v === 'string' ? Number(v) : v
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= min || n > max) throw new ToolError(`${name} must be a number above ${min}`)
  return n
}
function str(v: unknown, name: string): string {
  if (typeof v !== 'string' || !v.trim()) throw new ToolError(`${name} is required`)
  return v.trim()
}

/** A mistake in the call itself: shown to the model so it can try again. */
export class ToolError extends Error {}

async function search(api: Api, q: string, limit: number): Promise<Food[]> {
  const r = await api.get<{ items: Food[] }>(`/api/v1/foods?q=${encodeURIComponent(q)}&pageSize=${Math.min(Math.max(1, limit), 20)}`)
  return r.items
}

async function daySummary(api: Api, date: string) {
  const [day, targets] = await Promise.all([api.get<Day>(`/api/v1/diary/${date}`), api.get<{ current: Record<string, number> | null }>(`/api/v1/me/targets?date=${date}`).catch(() => ({ current: null }))])
  const eaten = day.totals.combined.totals
  const goal = targets.current ?? {}
  const left: Record<string, number> = {}
  for (const k of ['energy', 'protein', 'carbohydrate', 'fat', 'fibre'] as const) if (goal[k]) left[LABEL[k]] = k === 'energy' ? Math.round(goal[k] - (eaten[k] ?? 0)) : r1(goal[k] - (eaten[k] ?? 0))
  return {
    date,
    meals: [
      ...day.meals.map((m) => ({ meal: m.id, name: m.name, ...keyNutrients(m.subtotal.totals), entries: m.entries.map(entrySummary) })),
      // drinks logged before the water tracking went: shown so the total adds up
      ...(day.drinks?.entries?.length ? [{ meal: 'drinks', name: 'Drinks', ...keyNutrients(day.drinks.subtotal?.totals ?? {}), entries: day.drinks.entries.map(entrySummary) }] : []),
    ],
    total: keyNutrients(eaten),
    targets: keyNutrients(goal),
    remaining: left,
  }
}

const MEAL = { type: 'string', description: 'Meal slot id: breakfast, lunch, dinner or snacks (or a custom slot id the user has).' }
const DATE = { type: 'string', description: 'YYYY-MM-DD, "today" or "yesterday". Defaults to today in the user\'s time zone.' }

/* ------------------------------------------------------------------------------ tools ---- */

export const TOOLS: Tool[] = [
  {
    name: 'search_foods',
    title: 'Search foods',
    description:
      'Search the openNutrition food database (generic foods, branded products, the user\'s own foods and recipes). Returns nutrients per 100 g/ml (or per serving) and the units each food can be logged in. Generic foods often have English names: if a Chinese query finds nothing, try English (e.g. "rice, white, cooked").',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'What to look for, e.g. "banana" or "鸡胸肉".' }, limit: { type: 'integer', minimum: 1, maximum: 20, default: 8 } }, required: ['query'] },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (a, { api }) => {
      const items = await search(api, str(a.query, 'query'), typeof a.limit === 'number' ? a.limit : 8)
      return { results: items.map((f) => foodSummary(f)) }
    },
  },
  {
    name: 'recent_foods',
    title: 'Recent foods',
    description: 'The foods the user logged recently, with the portion they used last time. Good first guess before searching.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (_a, { api }) => {
      const r = await api.get<{ items: (Food & { last?: { amount: number; unit: string } | null })[] }>('/api/v1/foods/recent')
      return { results: r.items.slice(0, 20).map((f) => ({ ...foodSummary(f), ...(f.last ? { last_portion: f.last } : {}) })) }
    },
  },
  {
    name: 'log_meal',
    title: 'Log what was eaten',
    description:
      'Log one or more foods to a meal. Give each food as food_id (from search_foods, best) or as a query (the top search hit is used), with amount and unit. Units: "g", "ml", "serving" (the food\'s default portion) or a "serving:<id>" listed by search_foods. Nutrient values always come from the database, never from you. Use dry_run first when unsure which food will match, and tell the user what was logged.',
    inputSchema: {
      type: 'object',
      properties: {
        meal: MEAL,
        date: DATE,
        items: {
          type: 'array',
          minItems: 1,
          maxItems: 20,
          items: {
            type: 'object',
            properties: {
              food_id: { type: 'string' },
              query: { type: 'string', description: 'Used when food_id is not given.' },
              amount: { type: 'number', exclusiveMinimum: 0 },
              unit: { type: 'string', default: 'g' },
            },
            required: ['amount'],
          },
        },
        dry_run: { type: 'boolean', default: false, description: 'Only show which foods would be logged and their nutrients; nothing is saved.' },
      },
      required: ['meal', 'items'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: async (a, { api, env }) => {
      const meal = str(a.meal, 'meal')
      const date = dateArg(a.date, env)
      if (!Array.isArray(a.items) || !a.items.length) throw new ToolError('items must list at least one food')
      const resolved: { food: Food; amount: number; unit: string }[] = []
      const problems: string[] = []
      for (const [i, raw] of (a.items as Json[]).entries()) {
        const amount = num(raw.amount, `items[${i}].amount`)
        const unit = typeof raw.unit === 'string' && raw.unit.trim() ? raw.unit.trim() : 'g'
        let food: Food | undefined
        if (typeof raw.food_id === 'string' && raw.food_id) {
          const hits = await api.get<{ food?: Food }>(`/api/v1/foods/${encodeURIComponent(raw.food_id)}`).catch(() => null)
          food = hits?.food
          if (!food) problems.push(`items[${i}]: no food with id ${raw.food_id}`)
        } else if (typeof raw.query === 'string' && raw.query.trim()) {
          food = (await search(api, raw.query.trim(), 1))[0]
          if (!food) problems.push(`items[${i}]: nothing found for "${raw.query}"; try search_foods with other words`)
        } else problems.push(`items[${i}]: give food_id or query`)
        if (food && preview(food, amount, unit) === null) {
          problems.push(`items[${i}]: "${food.name}" cannot be logged in "${unit}"; use one of ${JSON.stringify(foodSummary(food).units)}`)
          food = undefined
        }
        if (food) resolved.push({ food, amount, unit })
      }
      if (problems.length) throw new ToolError(`Nothing was logged. ${problems.join('. ')}`)
      const planned = resolved.map((x) => ({ food_id: x.food.id, name: x.food.name, amount: x.amount, unit: x.unit, ...preview(x.food, x.amount, x.unit) }))
      if (a.dry_run === true) return { dry_run: true, date, meal, would_log: planned }
      const logged = []
      for (const x of resolved) {
        const r = await api.send<{ entry: Entry }>('POST', '/api/v1/diary/entries', { date, mealSlot: meal, foodId: x.food.id, amount: x.amount, unit: x.unit, sourceKind: 'search' })
        logged.push(entrySummary(r.entry))
      }
      const day = await daySummary(api, date)
      return { logged, date, meal, day_total: day.total, remaining: day.remaining }
    },
  },
  {
    name: 'log_custom_food',
    title: 'Log a dish with given numbers',
    description:
      'Log a dish the database does not have (a restaurant meal, a home dish) with numbers the user gives, e.g. from a menu or label. Marked as an estimate. Prefer log_meal with database foods; only use this when the user agrees.',
    inputSchema: {
      type: 'object',
      properties: {
        meal: MEAL,
        date: DATE,
        name: { type: 'string' },
        kcal: { type: 'number', exclusiveMinimum: 0 },
        protein_g: { type: 'number', minimum: 0 },
        carbs_g: { type: 'number', minimum: 0 },
        fat_g: { type: 'number', minimum: 0 },
      },
      required: ['meal', 'name', 'kcal'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: async (a, { api, env }) => {
      const nutrients: Record<string, number> = { energy: num(a.kcal, 'kcal') }
      for (const [k, code] of [['protein_g', 'protein'], ['carbs_g', 'carbohydrate'], ['fat_g', 'fat']] as const) if (typeof a[k] === 'number' && (a[k] as number) >= 0) nutrients[code] = a[k] as number
      const date = dateArg(a.date, env)
      const r = await api.send<{ entry: Entry }>('POST', '/api/v1/diary/entries', { date, mealSlot: str(a.meal, 'meal'), amount: 1, unit: 'serving', sourceKind: 'custom', estimated: true, custom: { name: str(a.name, 'name'), nutrients } })
      return { logged: entrySummary(r.entry), date }
    },
  },
  {
    name: 'get_day',
    title: 'Get a day',
    description: 'Everything logged on one day: each meal with its entries (entry_id, amount, nutrients), the day\'s totals, targets and what is left.',
    inputSchema: { type: 'object', properties: { date: DATE } },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (a, { api, env }) => daySummary(api, dateArg(a.date, env)),
  },
  {
    name: 'update_entry',
    title: 'Change an entry',
    description: 'Change the amount, unit or meal of a logged entry (entry_id from get_day or log_meal).',
    inputSchema: { type: 'object', properties: { entry_id: { type: 'string' }, amount: { type: 'number', exclusiveMinimum: 0 }, unit: { type: 'string' }, meal: MEAL }, required: ['entry_id'] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (a, { api }) => {
      const body: Json = {}
      if (a.amount !== undefined) body.amount = num(a.amount, 'amount')
      if (typeof a.unit === 'string' && a.unit) body.unit = a.unit
      if (typeof a.meal === 'string' && a.meal) body.mealSlot = a.meal
      if (!Object.keys(body).length) throw new ToolError('give amount, unit or meal to change')
      const r = await api.send<{ entry: Entry }>('PATCH', `/api/v1/diary/entries/${encodeURIComponent(str(a.entry_id, 'entry_id'))}`, body)
      return { updated: entrySummary(r.entry) }
    },
  },
  {
    name: 'delete_entry',
    title: 'Delete an entry',
    description: 'Delete a logged entry (entry_id from get_day or log_meal). Only when the user asks.',
    inputSchema: { type: 'object', properties: { entry_id: { type: 'string' } }, required: ['entry_id'] },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    run: async (a, { api }) => {
      const id = str(a.entry_id, 'entry_id')
      await api.send('DELETE', `/api/v1/diary/entries/${encodeURIComponent(id)}`)
      return { deleted: id }
    },
  },
  {
    name: 'get_summary',
    title: 'Nutrition over a period',
    description:
      'Daily totals over a period with averages over the logged days, plus which vitamins and minerals were low or on target. At most 92 days. Today is left out of averages when it is part of the period, as it is not over yet.',
    inputSchema: { type: 'object', properties: { from: DATE, to: DATE }, required: ['from'] },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (a, { api, env }) => {
      const to = dateArg(a.to, env)
      const from = dateArg(a.from, env)
      if (from > to) throw new ToolError('from must not be after to')
      if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > 91) throw new ToolError('at most 92 days at a time')
      const now = today(env.TIMEZONE)
      const [h, micro] = await Promise.all([
        api.get<{ days: { date: string; logged: boolean; incomplete: boolean; food: Record<string, number>; targets: Record<string, number> | null; water: number }[] }>(`/api/v1/analytics/history?from=${from}&to=${to}`),
        api.get<{ days: number; items: { code: string; status: string; pct: number; unit: string; avg: number; reference: number }[] }>(`/api/v1/analytics/nutrients?from=${from}&to=${to < now ? to : addDays(now, -1) < from ? to : addDays(now, -1)}`).catch(() => null),
      ])
      const logged = h.days.filter((d) => d.logged)
      const done = logged.filter((d) => d.date !== now)
      const avgOf = (list: typeof logged) => {
        const sum: Record<string, number> = {}
        for (const d of list) for (const k of KEY) if (d.food[k] !== undefined) sum[k] = (sum[k] ?? 0) + d.food[k]
        const avg: Record<string, number> = {}
        for (const k of Object.keys(sum)) avg[k] = sum[k] / list.length
        return keyNutrients(avg)
      }
      const group = (s: string) => (micro?.items ?? []).filter((i) => i.status === s).map((i) => `${i.code} ${i.pct}%`)
      return {
        from,
        to,
        days: h.days.length,
        logged_days: logged.length,
        average_per_logged_day: done.length ? avgOf(done) : logged.length ? avgOf(logged) : {},
        daily: logged.map((d) => ({ date: d.date, ...keyNutrients(d.food), ...(d.targets?.energy ? { target_kcal: Math.round(d.targets.energy) } : {}), ...(d.incomplete ? { incomplete: true } : {}) })),
        ...(micro && micro.days > 0 ? { micronutrients: { low: group('low'), close: group('close'), on_target: group('good'), over_upper_limit: group('high'), possibly_low_some_foods_lack_data: group('maybe') } } : {}),
      }
    },
  },
  {
    name: 'list_supplements',
    title: 'Supplements of a day',
    description: 'The user\'s supplements and medicines with today\'s planned doses and whether each was taken.',
    inputSchema: { type: 'object', properties: { date: DATE } },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (a, { api, env }) => {
      const date = dateArg(a.date, env)
      const r = await api.get<{ items: { supplementId: string; supplement: { name: string; brand?: string | null; servingQuantity: number; servingUnit: string }; today: { doses: { time: string; servings: number; taken: boolean }[] } }[] }>(`/api/v1/stack?date=${date}`)
      return {
        date,
        supplements: r.items.map((i) => ({
          supplement_id: i.supplementId,
          name: i.supplement.name,
          serving: `${i.supplement.servingQuantity} ${i.supplement.servingUnit}`,
          doses: i.today.doses.map((d) => ({ time: d.time, servings: d.servings, taken: d.taken })),
        })),
      }
    },
  },
  {
    name: 'log_supplement',
    title: 'Tick off a supplement',
    description: 'Record that the user took a supplement (supplement_id from list_supplements). Give time (HH:MM) to tick off that planned dose.',
    inputSchema: { type: 'object', properties: { supplement_id: { type: 'string' }, servings: { type: 'number', exclusiveMinimum: 0, default: 1 }, date: DATE, time: { type: 'string', description: 'The planned dose time, HH:MM.' } }, required: ['supplement_id'] },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: async (a, { api, env }) => {
      const time = typeof a.time === 'string' && /^\d{2}:\d{2}$/.test(a.time) ? a.time : null
      const r = await api.send<{ intake: { id: string } }>('POST', '/api/v1/intakes', { supplementId: str(a.supplement_id, 'supplement_id'), servings: a.servings === undefined ? 1 : num(a.servings, 'servings', { max: 50 }), date: dateArg(a.date, env), ...(time ? { scheduledTime: time } : {}) })
      return { logged: true, intake_id: r.intake.id }
    },
  },
  {
    name: 'log_weight',
    title: 'Log body weight',
    description: 'Record the user\'s body weight in kg for a day (one per day; a second one replaces it).',
    inputSchema: { type: 'object', properties: { weight_kg: { type: 'number', minimum: 20, maximum: 400 }, date: DATE }, required: ['weight_kg'] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (a, { api, env }) => {
      const kg = num(a.weight_kg, 'weight_kg', { min: 19.99, max: 400 })
      const date = dateArg(a.date, env)
      await api.send('POST', '/api/v1/body-weights', { date, weightKg: kg })
      return { logged: { date, weight_kg: kg } }
    },
  },
  {
    name: 'get_weights',
    title: 'Body weight history',
    description: 'Body weights logged over a period (default the last 30 days).',
    inputSchema: { type: 'object', properties: { from: DATE, to: DATE } },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (a, { api, env }) => {
      const to = dateArg(a.to, env)
      const from = a.from ? dateArg(a.from, env) : addDays(to, -29)
      const r = await api.get<{ items: { date: string; weightKg: number }[] }>(`/api/v1/body-weights?from=${from}&to=${to}`)
      return { from, to, weights: r.items.map((w) => ({ date: w.date, weight_kg: r1(w.weightKg) })) }
    },
  },
]

/** A failed call as the model sees it: what went wrong, in words it can act on. */
export function describeError(e: unknown): string {
  if (e instanceof ToolError) return e.message
  if (e instanceof ApiError) {
    if (e.status === 401) return 'openNutrition rejected the token: it was revoked or is wrong. The owner has to put a new one in the worker (OPENNUTRITION_TOKEN).'
    if (e.status === 403) return 'The token lacks the "assistant" scope for this. The owner can make a new token with it in Settings, Data.'
    if (e.status === 404) return 'Not found (wrong id, or it belongs to no one this token can see).'
    return `openNutrition said: ${e.message} (${e.code})`
  }
  return 'The openNutrition server could not be reached.'
}
