'use client'
// One day in full, opened from the calendar's day card (the design's "day detail"): "‹ Calendar"
// at the top, the date as the title, then the rings with the three big numbers, the meals (each
// with its ··· menu), the nutrition facts with the make-up of the fat, water, three ways on
// (weight, micronutrients, supplements and medicine) and the day's note. Back, the button or the
// edge swipe, lands on the calendar with the same day still chosen.
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { servingLabel, unitName } from '@/components/units'
import { useApp } from '@/components/AppProvider'
import { FoodSheet, sheetFoodFromEntry } from '@/components/FoodSheet'
import { openRecord } from '@/lib/client/record'
import { orderedCodes } from '@/lib/client/supplementNutrients'
import Icon from '@/components/Icon'
import { ActivityRings } from '@/components/ActivityRings'
import { DrinkSheet, quickWater } from '@/components/DrinkSheet'
import { DayNote } from '@/components/DayNote'
import { SwipeRow } from '@/components/SwipeRow'
import { Bar, ErrorBox, Header, NumberInput, Sheet, Skeleton, toast, errorText } from '@/components/ui'
import { api, invalidate, useApi } from '@/lib/client/api'
import { addDays, homeHref, localISO, PLAN_DAYS, relDay } from '@/lib/client/format'
import { nutrientIcon } from '@/lib/client/icons'
import { ringColor, ringSpecs, userRings, type RingMetric, type RingValues } from '@/lib/client/rings'
import type { Day, Entry, StackItem, Targets, Totals } from '@/lib/client/types'
import type { MessageKey } from '@/i18n'
import type { NutrientCode } from '@/lib/nutrients/registry'
import { syncDayToHealth } from '@/lib/client/appleHealth'
import { isLogged, newPlanId, plannedOn, weekdayOf, type MealPlanItem } from '@/lib/mealPlan'
import { sessionKcal, usualStartMinutes } from '@/lib/training'
import { FastingCard } from '@/components/FastingCard'
import { usePatchMe } from '../settings/usePatchMe'
import { useRouter } from 'next/navigation'

export default function DayPage() {
  const { t, fmt, user } = useApp()
  const params = useSearchParams()
  const today = localISO()
  // the past, today and up to a week of planning; anything else in the URL lands on today
  const asked = params.get('date') ?? today
  const date = /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= addDays(today, PLAN_DAYS) ? asked : today
  const day = useApi<Day>(`/api/v1/diary/${date}`)
  const targets = useApi<{ current: Targets | null; day?: DayKind }>(`/api/v1/me/targets?date=${date}`)
  const stack = useApi<{ items: StackItem[] }>(`/api/v1/stack?date=${date}`)
  // the weigh-ins of the last weeks: the day's own, and the latest for a session's rough cost
  const weights = useApi<{ items: { date: string; weightKg: number }[] }>(`/api/v1/body-weights?from=${addDays(date, -90)}&to=${date}`)
  const lastKg = weights.data?.items.length ? weights.data.items[weights.data.items.length - 1].weightKg : null
  const micro = useApi<{ days: number; items: { status: string }[] }>(date <= today ? `/api/v1/analytics/nutrients?from=${date}&to=${date}` : null)
  // the iPhone app with Apple Health switched on: the day goes there whenever it changes
  useEffect(() => {
    if (day.data) void syncDayToHealth(day.data)
  }, [day.data])
  const [editing, setEditing] = useState<Entry | null>(null)
  const [mealMenu, setMealMenu] = useState<string | null>(null)
  const [explain, setExplain] = useState(false)
  const [weigh, setWeigh] = useState(false)

  const conf = userRings(user)
  const tg = targets.data?.current ?? null
  const totals = day.data?.totals.combined
  const sums = totals?.totals ?? {}
  const doses = (stack.data?.items ?? []).flatMap((i) => i.today.doses)
  const suppTotals = day.data?.totals.supplements.totals ?? {}
  const suppLine = orderedCodes(suppTotals)
    .slice(0, 2)
    .map((c) => (c === 'energy' ? fmt.energy(suppTotals[c]!) : `${t(`nutrient.${c}` as MessageKey)} ${fmt.nutrient(c, suppTotals[c]!)}`))
    .join(' · ')
  const values: RingValues = {
    values: { energy: sums.energy, protein: sums.protein, carbohydrate: sums.carbohydrate, fat: sums.fat, fibre: sums.fibre, water: day.data?.drinks.ml, supplements: doses.length ? doses.filter((d) => d.taken).length : undefined },
    targets: { energy: tg?.energy, protein: tg?.protein, carbohydrate: tg?.carbohydrate, fat: tg?.fat, fibre: tg?.fibre, water: tg?.water, supplements: doses.length || undefined },
  }
  const logged = !!day.data && (day.data.meals.some((m) => m.entries.length) || day.data.drinks.entries.length > 0)
  const future = date > today
  const rel = Math.abs(Date.parse(date) - Date.parse(today)) <= 86_400_000 ? ` · ${relDay(date, t, fmt.date)}` : ''
  const amount = (metric: string, v: number | undefined, goal: number | undefined) => {
    const unit = metric === 'energy' ? fmt.energyUnit : metric === 'water' ? fmt.litreUnit : metric === 'supplements' ? '' : fmt.gramUnit
    const n = (x: number) => (metric === 'energy' ? fmt.energyNum(x) : metric === 'water' ? fmt.litresNum(x) : fmt.num(Math.round(x), 0))
    return { n: n(v ?? 0), goal: goal ? `/ ${n(goal)} ${unit}`.trimEnd() : unit }
  }
  const microItems = micro.data?.days ? micro.data.items.filter((i) => i.status !== 'unknown') : []
  const kg = weights.data?.items.filter((w) => w.date === date).at(-1)?.weightKg

  // the meal plan (Settings, Meals): saved meals set to this weekday, each in its meal until eaten
  const onPlan = plannedOn(user.settings.mealPlan, date)
  const savedMeals = useApi<{ items: { id: string; name: string; items: { name: string }[]; totals: Totals }[] }>(onPlan.length ? '/api/v1/saved-meals' : null)
  const [ticking, setTicking] = useState<string | null>(null)
  const openPlan = (slot: string) =>
    onPlan.flatMap((p) => {
      const m = p.slot === slot && day.data && !isLogged(p, day.data.meals.flatMap((x) => x.entries)) ? savedMeals.data?.items.find((x) => x.id === p.mealId) : undefined
      return m ? [{ p, m }] : []
    })
  async function logPlanned(p: MealPlanItem, name: string) {
    setTicking(p.id)
    try {
      const r = await api<{ entries: { id: string }[] }>(`/api/v1/saved-meals/${p.mealId}/log`, { body: { date, mealSlot: p.slot } })
      invalidate('/api/v1/diary', '/api/v1/analytics/')
      toast(t('mplan.logged', { name }), false, {
        label: t('common.undo'),
        run: () =>
          void Promise.all(r.entries.map((e) => api(`/api/v1/diary/entries/${e.id}`, { method: 'DELETE' })))
            .then(() => invalidate('/api/v1/diary', '/api/v1/analytics/'))
            .catch((e) => toast(errorText(e, t), true)),
      })
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setTicking(null)
    }
  }

  async function removeEntry(e: Entry) {
    try {
      await api(`/api/v1/diary/entries/${e.id}`, { method: 'DELETE' })
      // an entry that never reached the server is simply gone (its placeholder cannot be re-logged)
      toast(t('common.deleted'), false, e.pending ? undefined : { label: t('common.undo'), run: () => void logAgain(e).catch((err) => toast(errorText(err, t), true)) })
      invalidate('/api/v1/diary/', '/api/v1/analytics/')
    } catch (err) {
      toast(errorText(err, t), true)
    }
  }
  async function duplicateEntry(e: Entry) {
    try {
      await api(`/api/v1/diary/entries/${e.id}/duplicate`, { body: {} })
      invalidate('/api/v1/diary/', '/api/v1/analytics/')
      toast(t('common.saved'))
    } catch (err) {
      toast(errorText(err, t), true)
    }
  }
  async function copyFrom(fromDate: string, fromMeal?: string, toMeal?: string) {
    try {
      const r = await api<{ entries?: { id: string }[]; queued?: boolean }>('/api/v1/diary/copy', { body: { fromDate, toDate: date, fromMeal, toMeal } })
      invalidate('/api/v1/diary/', '/api/v1/analytics/')
      const copied = r.entries ?? []
      // a copy landed in the wrong meal or by accident: one tap takes it all back
      const undoCopy = async () => {
        try {
          await Promise.all(copied.map((e) => api(`/api/v1/diary/entries/${e.id}`, { method: 'DELETE' })))
          invalidate('/api/v1/diary/', '/api/v1/analytics/')
        } catch (err) {
          toast(errorText(err, t), true)
        }
      }
      toast(r.queued ? t('sync.pending') : t('meal.copied', { n: copied.length }), false, copied.length ? { label: t('common.undo'), run: () => void undoCopy() } : undefined)
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }

  // the nutrition facts: the day's energy and macros against the targets; fat with what it is made of
  const hue = (c: NutrientCode, fallback: string) => {
    const r = conf.find((x) => x.metric === c)
    return r ? ringColor(r.color) : fallback
  }
  const facts: { code: NutrientCode; color: string; sub?: string }[] = [
    { code: 'energy', color: hue('energy', 'var(--acc)') },
    { code: 'protein', color: hue('protein', ringColor('lime')) },
    { code: 'carbohydrate', color: hue('carbohydrate', ringColor('sky')) },
    {
      code: 'fat',
      color: 'var(--fat)',
      sub: (['saturated_fat', 'monounsaturated_fat', 'polyunsaturated_fat'] as const)
        .filter((c) => sums[c] !== undefined)
        .map((c) => `${t(`day.fat.${c}` as MessageKey)} ${fmt.num(Math.round((sums[c] ?? 0) * 10) / 10)}`)
        .join(' · '),
    },
    { code: 'fibre', color: hue('fibre', ringColor('jade')) },
  ]

  return (
    <>
      <Header title={fmt.date(date, { month: 'long', day: 'numeric' })} sub={`${fmt.date(date, { weekday: 'long' })}${rel}`} back={{ label: t('tab.calendar'), to: homeHref(date) }} />

      {/* training or rest (openGym), a high or low day: only for the people who use them */}
      <div className="train-chips empty:hidden">
        <TrainingChip date={date} weightKg={lastKg} />
        {targets.data?.day && (targets.data.day.delta !== 0 || targets.data.day.swapped) && <DayKindChip date={date} day={targets.data.day} />}
      </div>
      {date === today && <FastingCard />}

      {day.error && <ErrorBox error={day.error} onRetry={day.reload} t={t} stale={!!day.data} />}
      {!day.data && !day.error && <Skeleton h={132} />}
      {day.data && !logged && <p className="day-none">{future ? t('home.future') : t('home.nothing')}</p>}
      {day.data && logged && (
        <section className="card day-rings" data-tour="day-rings">
          <button type="button" className="home-sum-b !mt-0 w-full text-start" onClick={() => setExplain(true)} aria-label={t('rings.explainTitle')}>
            <ActivityRings rings={ringSpecs(conf, values)} size={104} />
            <span className="home-stats">
              {conf.slice(0, 3).map((r) => {
                const a = amount(r.metric, values.values[r.metric], values.targets[r.metric])
                return (
                  <span key={r.metric} className="block">
                    <span className="home-stat-l block" style={{ color: ringColor(r.color) }}>{t(`ring.short.${r.metric}` as MessageKey)}</span>
                    <span className="home-stat-v block">{a.n}<span> {a.goal}</span></span>
                  </span>
                )
              })}
            </span>
          </button>
        </section>
      )}

      {day.data && day.data.possibleDoubleCount.length > 0 && (
        <div className="banner" role="note">
          <Icon name="warning" />
          <span>{t('dash.doubleCount')}</span>
        </div>
      )}

      {/* the meals: the name opens the meal in the log sheet, ··· the rest, a food its own sheet */}
      {day.data?.meals.map((m) => {
        const kcal = m.subtotal.totals.energy
        return (
          <section key={m.id} className="card day-meal" aria-label={m.name} data-tour="day-meal">
            <div className="day-meal-h">
              <button type="button" className="day-meal-t" onClick={() => openRecord({ date, meal: m.id, edit: m.entries.length > 0 })} aria-label={m.entries.length ? t('record.editTitle', { meal: m.name }) : t('home.logMeal', { meal: m.name })}>
                <b>{m.name}</b>
                {m.entries.length > 0 && <span className="num">{kcal !== undefined ? fmt.energy(kcal) : t('common.unknown')}{isPartial(m.subtotal, 'energy') && <span className="miss"> ≥</span>}</span>}
              </button>
              <button type="button" className="iconbtn plain" onClick={() => setMealMenu(m.id)} aria-label={t('day.mealMore', { meal: m.name })} data-tour="meal-more">
                <Icon name="more" />
              </button>
            </div>
            {openPlan(m.id).map(({ p, m: sm }) => (
              <button key={p.id} className="lrow tap meal-again plan-row" disabled={ticking === p.id} onClick={() => void logPlanned(p, sm.name)} aria-label={t('mplan.tick', { name: sm.name })}>
                <span className="plan-tick" aria-hidden="true"><Icon name="check" /></span>
                <span className="lrow-m">
                  <span className="lrow-t clamp2">{sm.name}</span>
                  <span className="lrow-s truncate">{t('mplan.planned')} · {sm.items.slice(0, 2).map((i) => i.name.split(',')[0]).join(fmt.listSep)}{sm.items.length > 2 ? ` +${sm.items.length - 2}` : ''}</span>
                </span>
                {sm.totals.totals.energy !== undefined && <span className="lrow-v num muted">{fmt.energy(sm.totals.totals.energy)}</span>}
              </button>
            ))}
            {m.entries.length === 0 ? (
              <button type="button" className="day-meal-add" onClick={() => openRecord({ date, meal: m.id })}>
                <span>{t('home.logMeal', { meal: m.name })}</span>
                <Icon name="plusCircle" />
              </button>
            ) : (
              m.entries.map((e) => (
                <SwipeRow key={e.id} onDelete={() => removeEntry(e)} onCopy={() => duplicateEntry(e)} deleteLabel={t('common.delete')} copyLabel={t('common.duplicate')}>
                  <button className={'lrow tap' + (e.pending ? ' opacity-70' : '')} onClick={() => (e.pending ? toast(t('sync.pending')) : setEditing(e))}>
                    <span className="lrow-m">
                      <span className="lrow-t clamp2">{e.pending && <span className="pending-dot me-1" title={t('sync.pending')}><Icon name="clock2" label={t('sync.pending')} /></span>}{e.name}</span>
                      <span className="lrow-s truncate">
                        {formatAmount(e, fmt, t)}
                        {e.brand ? ` · ${e.brand}` : ''}
                        {e.estimated && <span className="est"> · {t('food.estimated')}</span>}
                      </span>
                    </span>
                    <span className="lrow-v num">{e.nutrients.energy !== undefined ? fmt.energy(e.nutrients.energy) : <span className="miss">?</span>}</span>
                  </button>
                </SwipeRow>
              ))
            )}
          </section>
        )
      })}

      {logged && totals && (
        <>
          <div className="sec-t">{t('day.facts')}</div>
          <section className="card day-facts" aria-label={t('day.facts')}>
            {facts.map((f) => {
              const v = totals.count === 0 ? 0 : sums[f.code]
              const goal = (tg as Partial<Record<string, number>> | null)?.[f.code]
              const unit = f.code === 'energy' ? fmt.energyUnit : fmt.gramUnit
              const n = (x: number) => (f.code === 'energy' ? fmt.energyNum(x) : fmt.num(Math.round(x * 10) / 10))
              return (
                <div key={f.code} className="day-fact">
                  <div className="day-fact-t">
                    <span>{t(f.code === 'energy' ? 'ring.short.energy' : (`nutrient.${f.code}` as MessageKey))}</span>
                    <span className="num">
                      {v === undefined ? t('common.unknown') : n(v)}
                      {goal ? ` / ${f.code === 'energy' ? fmt.energyNum(goal) : fmt.num(Math.round(goal), 0)}` : ''} {unit}
                      {isPartial(totals, f.code) && <span className="miss"> ≥</span>}
                    </span>
                  </div>
                  <Bar value={v ?? 0} max={goal} color={f.color} label={t(`nutrient.${f.code}` as MessageKey)} />
                  {f.sub && <div className="day-fact-s num">{f.sub} {fmt.gramUnit}</div>}
                </div>
              )
            })}
          </section>
        </>
      )}

      {day.data && (
        <>
          <WaterCard day={day.data} goal={tg?.water} date={date} />
        </>
      )}

      <section className="sect-b mt-3 day-more">
        <button type="button" className="lrow tap" onClick={() => setWeigh(true)}>
          <span className="lrow-i" style={{ '--tint': 'var(--indigo)' } as React.CSSProperties}><Icon name="scale" /></span>
          <span className="lrow-m"><span className="lrow-t">{t('insights.weight')}</span></span>
          <span className="lrow-v num muted">{kg !== undefined ? fmt.weight(kg) : t('common.notLogged')}</span>
          <span className="lrow-c"><Icon name="chevronRight" /></span>
        </button>
        <Link className="lrow tap" href={`/nutrients?date=${date}`}>
          <span className="lrow-i" style={{ '--tint': 'var(--green)' } as React.CSSProperties}><Icon name="leaf" /></span>
          <span className="lrow-m"><span className="lrow-t">{t('home.micro')}</span></span>
          <span className="lrow-v num muted">{microItems.length ? t('home.microOk', { n: microItems.filter((i) => i.status === 'good').length, total: microItems.length }) : t('common.notLogged')}</span>
          <span className="lrow-c"><Icon name="chevronRight" /></span>
        </Link>
        <Link className="lrow tap" href={`/supplements?date=${date}`} data-tour="today-supps">
          <span className="lrow-i" style={{ '--tint': 'var(--purple)' } as React.CSSProperties}><Icon name="pill" /></span>
          <span className="lrow-m">
            <span className="lrow-t">{t('day.suppsAndMeds')}</span>
            {/* what the doses taken added to the day's totals above */}
            {suppLine && <span className="lrow-s truncate">{t('day.suppsAdded', { what: suppLine })}</span>}
          </span>
          <span className="lrow-v num muted">{doses.length ? t('day.suppsTaken', { n: doses.filter((d) => d.taken).length, total: doses.length }) : t('common.notLogged')}</span>
          <span className="lrow-c"><Icon name="chevronRight" /></span>
        </Link>
      </section>

      {day.data && (
        <>
          <DayNote key={date} date={date} note={day.data.note} />
        </>
      )}

      <FoodSheet
        open={!!editing}
        onClose={() => setEditing(null)}
        food={editing ? sheetFoodFromEntry(editing) : null}
        entry={editing ?? undefined}
        date={date}
        meal={editing?.mealSlot ?? 'breakfast'}
        footer={
          editing && (
            <div className="grid grid-cols-2 gap-2 mt-2">
              <button
                className="btn"
                onClick={() => {
                  const e = editing
                  setEditing(null)
                  void duplicateEntry(e)
                }}
              >
                <Icon name="copy" /> {t('common.duplicate')}
              </button>
              <button
                className="btn danger"
                onClick={() => {
                  const e = editing
                  setEditing(null)
                  void removeEntry(e)
                }}
              >
                <Icon name="trash" /> {t('common.delete')}
              </button>
            </div>
          )
        }
      />
      <MealMenu mealId={mealMenu} day={day.data} date={date} onClose={() => setMealMenu(null)} onCopyYesterday={(id) => copyFrom(addDays(date, -1), id, id)} />
      <RingsExplained open={explain} onClose={() => setExplain(false)} day={values} />
      <WeighSheet key={weigh ? `o${kg}` : 'c'} open={weigh} onClose={() => setWeigh(false)} date={date} kg={kg} />
    </>
  )
}

/** The weigh-in of the day: a number and Save; Stats shows the trend. */
function WeighSheet({ open, onClose, date, kg }: { open: boolean; onClose: () => void; date: string; kg?: number }) {
  const { t, fmt, user } = useApp()
  const imperial = user.unitSystem === 'imperial'
  // mounted afresh for each opening (its key), so it starts from the day's weigh-in
  const [v, setV] = useState<number | null>(() => (kg !== undefined ? Math.round(fmt.weightValue(kg) * 10) / 10 : null))
  const [busy, setBusy] = useState(false)
  async function save() {
    if (!v) return
    setBusy(true)
    try {
      await api('/api/v1/body-weights', { body: { date, weightKg: imperial ? v / 2.2046226218 : v } })
      invalidate('/api/v1/analytics/', '/api/v1/body-weights')
      toast(t('common.saved'))
      onClose()
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      labelledBy="weigh-t"
      head={
        <>
          <button className="sheet-bar-b" onClick={onClose}>{t('common.cancel')}</button>
          <span className="sheet-bar-t"><span id="weigh-t">{t('insights.weight')}</span><span className="sheet-bar-s">{fmt.date(date, { month: 'long', day: 'numeric' })}</span></span>
          <button className="sheet-bar-b strong" onClick={() => void save()} disabled={!v || busy}>{t('common.save')}</button>
        </>
      }
    >
      <label className="lbl" htmlFor="weigh-v">{t('insights.weight')} ({fmt.weightUnit})</label>
      <NumberInput id="weigh-v" value={v} onChange={setV} ariaLabel={t('insights.weight')} autoFocus />
    </Sheet>
  )
}
/** Undo a delete: the same food, amount, meal and day again (from the entry's own snapshot). */
async function logAgain(e: Entry) {
  const s = e.snapshot
  await api('/api/v1/diary/entries', {
    hint: { name: e.name, nutrients: e.nutrients },
    body: {
      date: e.date,
      mealSlot: e.mealSlot,
      amount: e.amount,
      unit: e.unit,
      sourceKind: 'copy',
      estimated: e.estimated,
      ...(e.recipeId ? { recipeId: e.recipeId } : e.foodId ? { foodId: e.foodId } : { snapshot: { name: e.name, brand: e.brand, source: s.source, basisUnit: s.basisUnit, nutrients: s.nutrients, servings: s.servings, defaultServingId: s.defaultServingId, license: s.license, attribution: s.attribution } }),
    },
  })
  invalidate('/api/v1/diary/', '/api/v1/analytics/')
}

function formatAmount(e: Entry, fmt: ReturnType<typeof useApp>['fmt'], t: ReturnType<typeof useApp>['t']): string {
  if (e.snapshot.source === 'custom') return t('source.custom')
  if (e.unit.startsWith('serving')) {
    const s = e.snapshot.servings.find((x) => `serving:${x.id}` === e.unit) ?? e.snapshot.servings.find((x) => x.id === e.snapshot.defaultServingId)
    const what = s ? servingLabel(s, t) : t('common.serving')
    const eq = e.equivalentQuantity && e.equivalentUnit ? ` (${fmt.grams(e.equivalentQuantity, e.equivalentUnit)})` : ''
    return `${fmt.num(e.amount)} × ${what}${eq}`
  }
  if (e.unit === 'g' || e.unit === 'ml') return fmt.grams(e.amount, e.unit)
  return `${fmt.num(e.amount)} ${unitName(e.unit, t)}`
}

/** What each ring stands for, how far it is today, and the way to change them. */
function RingsExplained({ open, onClose, day }: { open: boolean; onClose: () => void; day: RingValues }) {
  const { t, fmt, user } = useApp()
  const conf = userRings(user)
  const fmtV = (m: RingMetric, v: number | undefined) =>
    v === undefined ? '?' : m === 'energy' ? fmt.energy(v) : m === 'water' ? fmt.litres(v) : m === 'supplements' ? String(v) : `${fmt.num(v, 0)} g`
  return (
    <Sheet open={open} onClose={onClose} title={t('rings.explainTitle')}>
      <p className="small muted mb-3">{t('rings.explainIntro')}</p>
      <section className="sect-b mb-3">
        {conf.map((r, i) => {
          const v = day.values[r.metric]
          const g = day.targets[r.metric]
          const pct = v !== undefined && g ? Math.round((v / g) * 100) : null
          return (
            <div key={r.metric} className="lrow">
              <span className="meal-i" style={{ '--tint': ringColor(r.color) } as React.CSSProperties}><Icon name={nutrientIcon(r.metric)} /></span>
              <span className="lrow-m">
                <span className="lrow-t">{t(i === 0 ? 'rings.outer' : i === conf.length - 1 ? 'rings.inner' : 'rings.middle')} · {r.metric === 'supplements' ? t('tab.supplements') : t(`nutrient.${r.metric}` as MessageKey)}</span>
                <span className="lrow-s num">{fmtV(r.metric, v)}{g ? ` / ${fmtV(r.metric, g)}` : ` · ${t('rings.noGoal')}`}</span>
              </span>
              {pct !== null && <span className="lrow-v num">{fmt.pct(pct)}</span>}
            </div>
          )
        })}
      </section>
      <p className="small muted mb-4">{t('rings.explainFull')}</p>
      <Link href="/settings/rings" className="btn tinted" onClick={onClose}><Icon name="pencil" /> {t('rings.customise')}</Link>
    </Sheet>
  )
}

/**
 * Show "≥" only when a real share of the entries does not state the nutrient: one food without
 * fibre among twelve should not mark the whole day as incomplete.
 */
function isPartial(totals: Totals, c: NutrientCode): boolean {
  if (totals.flags[c] !== 'partial') return false
  return (totals.missing[c] ?? 0) / Math.max(1, totals.count) >= 0.2
}

/** the week from Monday, as the chips show it (0 = Sunday) */
const PLAN_WEEK = [1, 2, 3, 4, 5, 6, 0]

function MealMenu({ mealId, day, date, onClose, onCopyYesterday }: { mealId: string | null; day?: Day; date: string; onClose: () => void; onCopyYesterday: (id: string) => void }) {
  const { t, fmt, user } = useApp()
  const patchMe = usePatchMe()
  const router = useRouter()
  const [name, setName] = useState('')
  const [targets, setTargets] = useState<string[]>([])
  // meal plan: this meal again on these weekdays (today's weekday ticked to start with)
  const [planDays, setPlanDays] = useState<number[]>(() => [weekdayOf(date)])
  const [planning, setPlanning] = useState(false)
  const [copying, setCopying] = useState(false)
  // meal prep: the same meal on the next days (up to the end of the planning window)
  const lastDay = addDays(localISO(), PLAN_DAYS)
  const nextDays = Array.from({ length: 7 }, (_, i) => addDays(date, i + 1)).filter((d) => d <= lastDay)
  const meal = day?.meals.find((m) => m.id === mealId)
  if (!meal) return null
  async function save() {
    if (!meal || !meal.entries.length) return
    try {
      // no name typed: it takes the meal's name, as the placeholder promises
      await api('/api/v1/saved-meals', { body: { name: name.trim() || meal.name, entryIds: meal.entries.filter((e) => !e.pending).map((e) => e.id) } })
      invalidate('/api/v1/saved-meals')
      toast(t('common.saved'))
      setName('')
      onClose()
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  async function plan() {
    if (!meal || !meal.entries.length || !planDays.length) return
    setPlanning(true)
    try {
      const r = await api<{ meal: { id: string } }>('/api/v1/saved-meals', { body: { name: name.trim() || meal.name, entryIds: meal.entries.filter((e) => !e.pending).map((e) => e.id) } })
      await patchMe({ settings: { mealPlan: [...(user.settings.mealPlan ?? []), { id: newPlanId(), mealId: r.meal.id, slot: meal.id, days: planDays }] } })
      invalidate('/api/v1/saved-meals', '/api/v1/diary/')
      toast(t('mplan.added', { n: planDays.length }), false, { label: t('mplan.see'), run: () => router.push('/settings/plan') })
      setName('')
      onClose()
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setPlanning(false)
    }
  }
  return (
    <Sheet open={!!mealId} onClose={onClose} title={meal.name}>
      <button className="btn mb-2" onClick={() => { onCopyYesterday(meal.id); onClose() }}>
        <Icon name="copy" /> {t('meal.copyFromYesterday')}
      </button>
      {meal.entries.some((e) => e.foodId) && (
        <button className="btn mb-2" onClick={() => { onClose(); router.push(`/recipes/new?from=${date}&meal=${meal.id}`) }}>
          <Icon name="book" /> {t('meal.makeRecipe')}
        </button>
      )}
      {meal.entries.length > 0 && nextDays.length > 0 && (
        <div className="mt-3">
          <span className="lbl">{t('meal.copyTo')}</span>
          <div className="chips !flex-wrap">
            {nextDays.map((d) => (
              <button key={d} className={'chip' + (targets.includes(d) ? ' on' : '')} aria-pressed={targets.includes(d)} onClick={() => setTargets((s) => (s.includes(d) ? s.filter((x) => x !== d) : [...s, d]))}>
                {fmt.date(d, { weekday: 'short', day: 'numeric' })}
              </button>
            ))}
          </div>
          <button
            className="btn tinted mt-2"
            disabled={!targets.length || copying}
            onClick={async () => {
              setCopying(true)
              try {
                for (const d of targets) await api('/api/v1/diary/copy', { body: { fromDate: date, toDate: d, fromMeal: meal.id, toMeal: meal.id } })
                invalidate('/api/v1/diary/', '/api/v1/analytics/')
                toast(t('meal.copiedTo', { n: targets.length }))
                setTargets([])
                onClose()
              } catch (e) {
                toast(errorText(e, t), true)
              } finally {
                setCopying(false)
              }
            }}
          >
            <Icon name="calendar" /> {t('meal.copyToGo', { n: targets.length })}
          </button>
        </div>
      )}
      {meal.entries.length > 0 && (
        <div className="mt-3">
          <label className="lbl" htmlFor="meal-name">{t('meal.saveName')}</label>
          <div className="flex gap-2">
            <input id="meal-name" className="field on2" value={name} onChange={(e) => setName(e.target.value)} placeholder={meal.name} />
            <button className="btn tinted sm" onClick={save} disabled={!meal.entries.length}>{t('common.save')}</button>
          </div>
          <p className="small muted mt-2">{t('meal.save')} · {t('dash.entries', { n: meal.entries.length })}</p>
        </div>
      )}
      {meal.entries.length > 0 && (
        <div className="mt-3">
          <span className="lbl">{t('mplan.every')}</span>
          <div className="chips !flex-wrap">
            {PLAN_WEEK.map((d) => (
              <button key={d} className={'chip' + (planDays.includes(d) ? ' on' : '')} aria-pressed={planDays.includes(d)} onClick={() => setPlanDays((s) => (s.includes(d) ? s.filter((x) => x !== d) : [...s, d]))}>
                {fmt.date(`2026-10-${18 + d}`, { weekday: 'short' })}
              </button>
            ))}
          </div>
          <button className="btn tinted mt-2" disabled={!planDays.length || planning} onClick={() => void plan()}>
            <Icon name="calendar" /> {t('mplan.go', { n: planDays.length })}
          </button>
          <p className="small muted mt-2">{t('mplan.hint')}</p>
        </div>
      )}
    </Sheet>
  )
}

function groupDrinks(list: Day['drinks']['entries']) {
  const m = new Map<string, { name: string; list: Day['drinks']['entries']; ml: number }>()
  for (const e of list) {
    const g = m.get(e.name) ?? { name: e.name, list: [], ml: 0 }
    g.list.push(e)
    g.ml += e.ml ?? 0
    m.set(e.name, g)
  }
  return [...m.values()]
}

/** Water today: progress toward the goal, a glass or a bottle in one tap, any other drink in the sheet. */
function WaterCard({ day, goal, date }: { day?: Day; goal?: number; date: string }) {
  const { t, fmt } = useApp()
  const [sheet, setSheet] = useState(false)
  const ml = day?.drinks.ml ?? 0
  const add = async (n: number) => {
    try {
      await quickWater(n, date, t)
      toast(t('drinks.logged', { ml: fmt.volume(n), name: t('drinks.kind.water') }))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  const undo = async (e: Entry) => {
    try {
      await api(`/api/v1/diary/entries/${e.id}`, { method: 'DELETE' })
      toast(t('common.deleted'), false, e.pending ? undefined : { label: t('common.undo'), run: () => void logAgain(e).catch((err) => toast(errorText(err, t), true)) })
      invalidate('/api/v1/diary/', '/api/v1/analytics/')
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  return (
    <section className="card water-card" aria-labelledby="water-h">
      <h2 id="water-h" className="!mb-1 flex items-center justify-between">
        <span className="h-ic"><Icon name="glass" />{t('drinks.title')}</span>
        <Link href="/settings/notifications" className="hit text-acc-ink text-[0.8125rem] inline-flex items-center gap-1"><Icon name="bell" /> {t('drinks.reminders')}</Link>
      </h2>
      <div className="water-head">
        <b className="num">{fmt.litres(ml, ml % 1000 === 0 ? 0 : 2)}</b>
        <span className="num">{goal ? t('drinks.ofGoal', { goal: fmt.litres(goal) }) : t('drinks.noGoal')}</span>
      </div>
      <div className="wbar" role="progressbar" aria-valuenow={ml} aria-valuemin={0} aria-valuemax={goal ?? undefined} aria-label={t('drinks.water')}>
        <i style={{ width: `${goal ? Math.min(100, (ml / goal) * 100) : ml ? 100 : 0}%` }} />
      </div>
      <div className="water-actions">
        {fmt.glasses.map((g) => <button key={g} className="btn tinted" onClick={() => add(g)}>+{fmt.volume(g)}</button>)}
        <button className="btn" onClick={() => setSheet(true)}><Icon name="plus" /> {t('drinks.other')}</button>
      </div>
      {!!day?.drinks.mealMl && <p className="small muted mt-2">{t('drinks.fromMeals', { ml: fmt.volume(day.drinks.mealMl) })}</p>}
      {day && day.drinks.entries.length > 0 && (
        <div className="drink-chips">
          {/* one chip per kind of drink; × takes back the latest glass of it */}
          {groupDrinks(day.drinks.entries).map(({ name, list, ml }) => (
            <span key={name} className={'drink-chip' + (list.some((e) => e.pending) ? ' opacity-70' : '')}>
              {name}{list.length > 1 ? ` ${list.length}×` : ''}{ml ? ` · ${fmt.volume(ml)}` : ''}
              <button onClick={() => undo(list[list.length - 1])} aria-label={t('drinks.undoOne', { name })}><Icon name="xmark" /></button>
            </span>
          ))}
        </div>
      )}
      <DrinkSheet open={sheet} onClose={() => setSheet(false)} date={date} />
    </section>
  )
}

interface Training {
  linked: boolean
  workouts: { d: string; name: string; minutes: number | null; sets: number; prs: number; volumeKg?: number; endMs?: number }[]
  plan: Record<string, string>
}

/** What the day's targets are: training, rest, or (my own week) a high or low day. */
type DayKind = { training: boolean | null; delta: number; swapped?: boolean }

/**
 * The training or rest chip. With fixed days or openGym it is a switch for this one day (#91):
 * a tap makes it the other kind, a tap on a swapped day puts it back on the schedule.
 */
function DayKindChip({ date, day }: { date: string; day: DayKind }) {
  const { t, fmt } = useApp()
  const [busy, setBusy] = useState(false)
  const high = day.training ?? day.delta > 0
  const icon = day.training === null ? (high ? 'flame' : 'moon') : day.training ? 'dumbbell' : 'moon'
  const text =
    day.training === null
      ? t(high ? 'dayT.pillHigh' : 'dayT.pillLow', { kcal: fmt.num(Math.abs(day.delta)) })
      : day.training
        ? t('dayT.pillTrain', { kcal: fmt.num(day.delta) })
        : t('dayT.pillRest', { kcal: fmt.num(-day.delta) })
  const cls = 'train-chip' + (high ? ' done' : ' rest')
  if (day.training === null) return <span className={cls}><Icon name={icon} />{text}</span>
  const hint = t(day.swapped ? 'dayT.swapBack' : day.training ? 'dayT.swapToRest' : 'dayT.swapToTrain')
  async function swap() {
    setBusy(true)
    try {
      const kind = day.swapped ? null : day.training ? 'rest' : 'train'
      const r = await api<{ training: boolean; swapped: boolean }>('/api/v1/me/targets/swap', { method: 'PUT', body: { date, kind } })
      invalidate('/api/v1/me/targets', '/api/v1/analytics/')
      toast(t(!r.swapped ? 'dayT.swapUndone' : r.training ? 'dayT.swappedTrain' : 'dayT.swappedRest'))
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <button className={cls} onClick={() => void swap()} disabled={busy} aria-label={`${text} ${hint}`} title={hint}>
      <Icon name={icon} />
      {text}
      {day.swapped && <Icon name="arrowsCycle" />}
    </button>
  )
}

/** What openGym says about this day: the workout done, the one planned, or a rest day. */
function TrainingChip({ date, weightKg }: { date: string; weightKg: number | null }) {
  const { t, fmt } = useApp()
  const r = useApi<Training>(`/api/v1/integration/opengym/training?from=${addDays(date, -28)}&to=${date}`)
  if (!r.data?.linked) return null
  const done = r.data.workouts.filter((w) => w.d === date)
  const planned = r.data.plan[date]
  if (!done.length && !planned) return null
  // only today: "usually around 17:00" and the fuel hint make no sense for next Thursday
  const usual = date === localISO() ? usualStart(r.data.workouts, fmt) : null
  return (
    <>
      {done.map((w, i) => {
        const kcal = sessionKcal(w.minutes, weightKg)
        return (
          // a tap explains the number (a tooltip alone never reaches a phone)
          <button key={i} type="button" className="train-chip done" disabled={!kcal} onClick={() => toast(t('train.kcalTitle'))}>
            <Icon name="dumbbell" /> {w.name}
            {w.minutes ? ` · ${w.minutes} min` : ''}
            {kcal ? ` · ${t('train.kcal', { kcal: `${fmt.energyNum(kcal)} ${fmt.energyUnit}` })}` : ''}
            {w.prs ? ` · ${t('train.prs', { n: w.prs })}` : ''}
          </button>
        )
      })}
      {!done.length && planned && (
        <span className={'train-chip' + (planned === 'rest' ? ' rest' : '')}>
          <Icon name={planned === 'rest' ? 'moon' : 'dumbbell'} /> {planned === 'rest' ? t('train.rest') : usual ? t('train.plannedAt', { name: planned, time: usual }) : t('train.planned', { name: planned })}
        </span>
      )}
      {!done.length && planned && planned !== 'rest' && usual && <span className="train-chip"><Icon name="clock2" /> {t('train.fuel')}</span>}
    </>
  )
}

/** The usual start time (lib/training) as a local clock time. */
function usualStart(workouts: Training['workouts'], fmt: { time: (d: Date) => string }): string | null {
  const m = usualStartMinutes(workouts)
  return m === null ? null : fmt.time(new Date(2000, 0, 1, Math.floor(m / 60), m % 60))
}

