'use client'
// The home screen of the 2026 redesign: the month, each day with its rings, and under it the day
// you picked: its rings and numbers, then its meals. A meal opens the one "log food" sheet right
// here, filled with what is in it; the day card opens the whole day (/day).
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { quickWater } from '@/components/DrinkSheet'
import { ActivityRings, ringProgress } from '@/components/ActivityRings'
import { useApp } from '@/components/AppProvider'
import Icon from '@/components/Icon'
import { Skeleton, toast } from '@/components/ui'
import { UpdateCard } from '@/components/UpdateCard'
import { useApi } from '@/lib/client/api'
import { addDays, dayHref, localISO, PLAN_DAYS, relDay } from '@/lib/client/format'
import { openRecord } from '@/lib/client/record'
import { ringColor, ringSpecs, userRings, type RingValues } from '@/lib/client/rings'
import { useSwipeNav } from '@/lib/client/useSwipeNav'
import type { Day, StackItem, Targets } from '@/lib/client/types'
import { intlLocale } from '@/i18n/locales'
import type { MessageKey } from '@/i18n'

type RingDay = RingValues & { date: string; logged: boolean }

const dow = (iso: string) => (new Date(iso + 'T12:00:00Z').getUTCDay() + 6) % 7 // Monday = 0
const monthStart = (iso: string) => iso.slice(0, 8) + '01'
const addMonths = (iso: string, n: number) => {
  const d = new Date(monthStart(iso) + 'T12:00:00Z')
  d.setUTCMonth(d.getUTCMonth() + n)
  return d.toISOString().slice(0, 10)
}

/** The weeks shown for a month: Monday of its first week to Sunday of its last. */
function monthGrid(anchor: string): string[] {
  const first = monthStart(anchor)
  const last = addDays(addMonths(anchor, 1), -1)
  const from = addDays(first, -dow(first))
  const to = addDays(last, 6 - dow(last))
  const n = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1
  return Array.from({ length: n }, (_, i) => addDays(from, i))
}

export default function CalendarHome() {
  const { t, fmt, user } = useApp()
  const params = useSearchParams()
  const today = localISO()
  const asked = params.get('d')
  const sel = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= addDays(today, PLAN_DAYS) ? asked : today
  const anchor = /^\d{4}-\d{2}$/.test(params.get('m') ?? '') ? `${params.get('m')}-01` : monthStart(sel)
  const cells = monthGrid(anchor)
  const rings = useApi<{ days: RingDay[] }>(`/api/v1/analytics/rings?from=${cells[0]}&to=${cells[cells.length - 1]}`)
  const byDate = new Map((rings.data?.days ?? []).map((d) => [d.date, d]))
  const conf = userRings(user)
  const locale = intlLocale(user.locale)

  // the home-screen shortcut "Glass of water" opens /?water=250: log it once, then drop the query
  const shortcutMl = Number(params.get('water')) || 0
  const shortcutDone = useRef(false)
  useEffect(() => {
    if (!shortcutMl || shortcutMl > 2000 || shortcutDone.current) return
    shortcutDone.current = true
    window.history.replaceState(null, '', '/')
    quickWater(shortcutMl, localISO(), t).then(
      () => toast(t('drinks.logged', { ml: fmt.volume(shortcutMl), name: t('drinks.kind.water') })),
      (e: Error) => toast(e.message, true),
    )
  }, [shortcutMl, t, fmt])

  // the choice lives in the URL, changed in place: Back from a day lands on the same month and day
  const go = (d: string, m?: string) => window.history.replaceState(null, '', `/?${new URLSearchParams({ ...(d !== today ? { d } : {}), ...(m && m !== sel.slice(0, 7) ? { m } : {}) })}`.replace(/\?$/, ''))
  const lastDay = addDays(today, PLAN_DAYS)
  const lastMonth = monthStart(lastDay)
  // another month: a day in it is chosen with it (today in this month, else its first day), so the
  // card under the month is always one of its days
  const step = (n: number) => {
    const m = addMonths(anchor, n)
    if (m > lastMonth) return
    go(m.slice(0, 7) === today.slice(0, 7) ? today : m)
  }
  const pager = useRef<HTMLDivElement>(null)
  useSwipeNav(pager, { onPrev: () => step(-1), onNext: () => step(1), canNext: addMonths(anchor, 1) <= lastMonth })

  const monthTitle = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(anchor + 'T12:00:00Z'))
  const weekdays = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(locale, { weekday: 'narrow', timeZone: 'UTC' }).format(new Date(addDays('2026-10-05', i) + 'T12:00:00Z')))
  const initial = (user.displayName || user.email || '?').trim().charAt(0).toUpperCase()

  return (
    <div className="home">
      <header className="home-hdr">
        <h1>{t('tab.calendar')}</h1>
        <Link href="/settings" className="avatar" aria-label={t('home.profile')} data-tour="home-avatar">
          {initial}
        </Link>
      </header>

      <div className="home-month">
        <h2 aria-live="polite">{monthTitle}</h2>
        <span className="home-arrows">
          <button className="iconbtn plain" onClick={() => step(-1)} aria-label={t('cal.prev')}><Icon name="chevronLeft" /></button>
          <button className="iconbtn plain" onClick={() => step(1)} disabled={addMonths(anchor, 1) > lastMonth} aria-label={t('cal.next')}><Icon name="chevronRight" /></button>
        </span>
      </div>
      <div ref={pager} className="home-grid" role="grid" aria-label={monthTitle} data-tour="home-grid">
        <div className="home-wk" role="row">
          {weekdays.map((w, i) => (
            <span key={i} role="columnheader" className="home-wd">{w}</span>
          ))}
        </div>
        {Array.from({ length: cells.length / 7 }, (_, w) => (
          <div key={w} className="home-wk" role="row">
            {cells.slice(w * 7, w * 7 + 7).map((d) => {
              const day = byDate.get(d)
              const out = d.slice(0, 7) !== anchor.slice(0, 7)
              // beyond a week ahead: no planning there, and the day says so when tapped
              const far = d > lastDay
              const label = [fmt.date(d, { weekday: 'long', day: 'numeric', month: 'long' }), ...(day?.logged ? conf.map((r) => `${t(`ring.short.${r.metric}` as MessageKey)} ${Math.round(ringProgress(day.values[r.metric], day.targets[r.metric]) * 100)} %`) : [t('cal.nothingLogged')])].join(', ')
              return (
                <button
                  key={d}
                  role="gridcell"
                  aria-selected={d === sel}
                  aria-disabled={far || undefined}
                  aria-label={label}
                  className={'home-day' + (out ? ' out' : '') + (d === today ? ' today' : '') + (d === sel ? ' sel' : '') + (d > today ? ' future' : '') + (far ? ' far' : '')}
                  onClick={() => (far ? toast(t('cal.planLimit', { n: PLAN_DAYS })) : d === sel ? undefined : go(d, anchor.slice(0, 7)))}
                >
                  <span className="home-n">{Number(d.slice(8))}</span>
                  {far ? <span className="home-far" aria-hidden="true" /> : <ActivityRings rings={ringSpecs(conf, day)} size={30} animate={false} />}
                </button>
              )
            })}
          </div>
        ))}
      </div>

      <DayCard date={sel} today={today} />
      <UpdateCard />
    </div>
  )
}

/** The chosen day: its rings and the three numbers, then a line of the rest, then the meals. */
function DayCard({ date, today }: { date: string; today: string }) {
  const { t, fmt, user } = useApp()
  const day = useApi<Day>(`/api/v1/diary/${date}`)
  const targets = useApi<{ current: Targets | null }>(`/api/v1/me/targets?date=${date}`)
  const stack = useApi<{ items: StackItem[] }>(`/api/v1/stack?date=${date}`)
  const micro = useApi<{ days: number; items: { status: string }[] }>(date <= today ? `/api/v1/analytics/nutrients?from=${date}&to=${date}` : null)
  const conf = userRings(user)
  const totals = day.data?.totals.combined.totals ?? {}
  const tg = targets.data?.current ?? {}
  const doses = (stack.data?.items ?? []).flatMap((i) => i.today.doses)
  const values: RingValues = {
    values: { energy: totals.energy, protein: totals.protein, carbohydrate: totals.carbohydrate, fat: totals.fat, fibre: totals.fibre, water: day.data?.drinks.ml, supplements: doses.length ? doses.filter((d) => d.taken).length : undefined },
    targets: { energy: tg.energy, protein: tg.protein, carbohydrate: tg.carbohydrate, fat: tg.fat, fibre: tg.fibre, water: tg.water, supplements: doses.length || undefined },
  }
  const logged = !!day.data && (day.data.meals.some((m) => m.entries.length) || day.data.drinks.entries.length > 0)
  const future = date > today
  const title = `${fmt.date(date, { month: 'long', day: 'numeric', weekday: 'long' })}${date === today || Math.abs(Date.parse(date) - Date.parse(today)) <= 86_400_000 ? ` · ${relDay(date, t, fmt.date)}` : ''}`
  const microItems = micro.data?.days ? micro.data.items.filter((i) => i.status !== 'unknown') : []
  const big = conf.slice(0, 3)
  const amount = (metric: string, v: number | undefined, goal: number | undefined) => {
    const unit = metric === 'energy' ? fmt.energyUnit : metric === 'water' || metric === 'supplements' ? '' : fmt.gramUnit
    const n = metric === 'energy' ? fmt.energyNum(v ?? 0) : metric === 'water' ? fmt.litres(v ?? 0) : fmt.num(Math.round(v ?? 0), 0)
    return { n, goal: goal ? `/ ${metric === 'energy' ? fmt.energyNum(goal) : metric === 'water' ? fmt.litres(goal) : fmt.num(Math.round(goal), 0)} ${unit}`.trimEnd() : '' }
  }

  return (
    <>
      <Link href={dayHref(date)} className="card home-sum tap" data-tour="home-sum">
        <div className="home-sum-t">
          <span>{title}</span>
          <Icon name="chevronRight" />
        </div>
        {!day.data && !day.error && <Skeleton h={104} />}
        {day.data && logged && (
          <>
            <div className="home-sum-b">
              <ActivityRings rings={ringSpecs(conf, values)} size={104} />
              <div className="home-stats">
                {big.map((r) => {
                  const a = amount(r.metric, values.values[r.metric], values.targets[r.metric])
                  return (
                    <div key={r.metric}>
                      <div className="home-stat-l" style={{ color: ringColor(r.color) }}>{t(`ring.short.${r.metric}` as MessageKey)}</div>
                      <div className="home-stat-v">{a.n}<span> {a.goal}</span></div>
                    </div>
                  )
                })}
              </div>
            </div>
            <div className="home-sum-foot">
              <div>{t('nutrient.fat')}<b>{fmt.num(Math.round((totals.fat ?? 0) * 10) / 10)}{tg.fat ? ` / ${fmt.num(Math.round(tg.fat), 0)}` : ''} {fmt.gramUnit}</b></div>
              <div>{t('home.supps')}<b className={doses.length ? undefined : 'none'}>{doses.length ? `${doses.filter((d) => d.taken).length} / ${doses.length}` : t('common.notLogged')}</b></div>
              <div>{t('home.micro')}<b className={microItems.length ? undefined : 'none'}>{microItems.length ? t('home.microOk', { n: microItems.filter((i) => i.status === 'good').length, total: microItems.length }) : t('common.notLogged')}</b></div>
            </div>
          </>
        )}
        {day.data && !logged && <p className="home-empty">{future ? t('home.future') : t('home.nothing')}</p>}
      </Link>

      {day.data && (
        <div className="card home-meals" data-tour="home-meals">
          {day.data.meals.map((m) => {
            const kcal = m.subtotal.totals.energy
            const names = m.entries.map((e) => e.name)
            const empty = names.length === 0
            return (
              <button
                key={m.id}
                className="home-meal tap"
                onClick={() => openRecord({ date, meal: m.id, edit: !empty })}
                aria-label={empty ? t('home.logMeal', { meal: m.name }) : `${m.name}, ${fmt.energy(kcal ?? 0)}: ${names.join(', ')}`}
              >
                <span className="home-meal-m">
                  <span className="home-meal-top">
                    <b>{m.name}</b>
                    {!empty && <span className="home-meal-k">{fmt.energy(kcal ?? 0)}</span>}
                  </span>
                  <span className={'home-meal-n' + (empty ? ' is-none' : '')}>{empty ? t('home.mealEmpty') : names.join(fmt.listSep)}</span>
                </span>
                <Icon name={empty ? 'plusCircle' : 'chevronRight'} className={empty ? 'home-meal-add' : 'home-chev'} />
              </button>
            )
          })}
        </div>
      )}
    </>
  )
}
