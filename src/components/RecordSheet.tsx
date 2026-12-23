'use client'
// The one way to log food. The blue button in the tab bar opens it empty; a meal on the calendar
// opens it with what that meal already holds. Foods picked go into a list at the top, with their
// portion; nothing is saved until "Add" / "Save", so a meal can be put together, changed and
// checked first. Edit mode saves the difference: changed portions, removed foods, new ones.
import { useRouter } from 'next/navigation'
import { useMemo, useRef, useState } from 'react'
import { useApp } from './AppProvider'
import Icon from './Icon'
import { FoodSheet, sheetFoodFromEntry, sheetFoodFromFood, type SheetFood } from './FoodSheet'
import { AverageSheet, FoodList, QuickSheet, SearchResults } from './FoodBrowser'
import { DescribeSheet } from './DescribeSheet'
import { defaultMeal } from './AddSheet'
import { Segmented, Sheet, Skeleton, toast, errorText } from './ui'
import { SwipeRow } from './SwipeRow'
import { portionFor, stepFor, unitOptions } from './units'
import { api, invalidate, useApi } from '@/lib/client/api'
import { backOutOfSheet, whenSettled } from '@/lib/client/sheetMotion'
import { closeRecord, parkRecord, useRecordRequest, type RecordRequest } from '@/lib/client/record'
import { bumpAmount, recordDiff } from '@/lib/client/recordDiff'
import { addDays, localISO, relDay } from '@/lib/client/format'
import { nutrientsFor } from '@/lib/nutrients/calc'
import type { Day, Entry, Food } from '@/lib/client/types'
import { foodName } from '@/lib/client/foodName'

interface Item {
  key: string
  /** the diary entry it already is (edit mode) */
  entry?: Entry
  food: SheetFood
  amount: number
  unit: string
  sourceKind: string
}

const energyOf = (i: Item): number | undefined => {
  try {
    return nutrientsFor(i.food.basis, { amount: i.amount, unit: i.unit }).nutrients.energy
  } catch {
    return undefined
  }
}

const fromEntry = (e: Entry): Item => ({ key: e.id, entry: e, food: sheetFoodFromEntry(e), amount: e.amount, unit: e.unit, sourceKind: e.sourceKind })

export function RecordSheet() {
  const req = useRecordRequest()
  return req ? <Record key={req.n} req={req} /> : null
}

function Record({ req }: { req: RecordRequest }) {
  const { t, fmt, user } = useApp()
  const date = req.date ?? localISO()
  const slots = user.settings.mealSlots
  const [meal, setMeal] = useState(req.meal ?? defaultMeal(slots))
  const day = useApi<Day>(req.edit ? `/api/v1/diary/${date}` : null)
  // edit mode starts from what the meal holds, once the day has loaded
  const original = useMemo(() => (req.edit ? day.data?.meals.find((m) => m.id === req.meal)?.entries ?? null : []), [req.edit, req.meal, day.data])
  // back from the scanner or the camera: the list it was left with, and what the scanner found
  const [items, setItems] = useState<Item[] | null>(() => {
    const found = req.add as { food: SheetFood; sourceKind: string } | undefined
    const back = (req.resume as Item[] | undefined) ?? null
    if (!found) return back
    const p = portionFor(found.food.basis, null, user.unitSystem === 'imperial')
    return [...(back ?? []), { key: `n-scan-${Date.now()}`, food: found.food, amount: p.amount, unit: p.unit, sourceKind: found.sourceKind }]
  })
  const list = items ?? original?.map(fromEntry) ?? null
  const set = (f: (l: Item[]) => Item[]) => setItems((s) => f(s ?? original?.map(fromEntry) ?? []))
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(true)

  const dirty = items !== null || (!req.edit ? false : meal !== req.meal)
  // left for the scanner or the camera with its list kept aside: nothing to confirm
  const parked = useRef(false)
  const close = () => {
    if (dirty && !parked.current && !window.confirm(t('record.discard'))) return
    setOpen(false)
    closeRecord()
  }

  async function save() {
    if (!list || !original) return
    const diff = recordDiff(original, list, meal)
    if (req.edit && !list.length && diff.remove.length && !window.confirm(t('record.clearConfirm'))) return
    setBusy(true)
    try {
      for (const id of diff.remove) await api(`/api/v1/diary/entries/${id}`, { method: 'DELETE' })
      for (const p of diff.patch) await api(`/api/v1/diary/entries/${p.id}`, { method: 'PATCH', body: { amount: p.amount, unit: p.unit, mealSlot: p.mealSlot } })
      for (const i of diff.create as Item[]) {
        const f = i.food
        await api('/api/v1/diary/entries', {
          hint: { name: foodName(f, user.locale), nutrients: (() => { try { return nutrientsFor(f.basis, i).nutrients } catch { return undefined } })() },
          body: {
            date,
            mealSlot: meal,
            amount: i.amount,
            unit: i.unit,
            sourceKind: i.sourceKind,
            ...(f.recipeId ? { recipeId: f.recipeId } : f.foodId ? { foodId: f.foodId } : { snapshot: { name: f.name, brand: f.brand, source: f.source, basisUnit: f.basis.basisUnit, nutrients: f.basis.nutrients, servings: f.basis.servings, defaultServingId: f.basis.defaultServingId, license: f.license, attribution: f.attribution } }),
          },
        })
      }
      invalidate('/api/v1/diary/', '/api/v1/foods/recent', '/api/v1/foods/frequent', '/api/v1/analytics/')
      toast(req.edit ? t('common.saved') : t('record.added', { n: list.length }))
      setOpen(false)
      closeRecord()
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }

  const mealName = slots.find((m) => m.id === meal)?.name ?? meal
  const total = (list ?? []).reduce((a, i) => a + (energyOf(i) ?? 0), 0)
  const canSave = !!list && !busy && (req.edit ? dirty : list.length > 0)
  const title = req.edit ? t('record.editTitle', { meal: slots.find((m) => m.id === req.meal)?.name ?? req.meal ?? '' }) : t('record.title')

  return (
    <Sheet
      open={open}
      onClose={close}
      full
      labelledBy="rs-title"
      head={
        <>
          <button className="sheet-bar-b" onClick={close}>{t('common.cancel')}</button>
          <span className="sheet-bar-t">
            <span id="rs-title">{title}</span>
            <span className="sheet-bar-s">{relDay(date, t, fmt.date)}{req.edit ? ` · ${t('record.editHint')}` : ''}</span>
          </span>
          <button className="sheet-bar-b strong" onClick={() => void save()} disabled={!canSave} data-tour="rec-save">{req.edit ? t('common.save') : t('record.add')}</button>
        </>
      }
    >
      <Segmented label={t('food.meal')} value={meal} onChange={setMeal} options={slots.slice(0, 5).map((m) => ({ value: m.id, label: m.name }))} />
      {req.edit && !list ? (
        <div className="mt-4"><Skeleton h={56} /><Skeleton h={56} /></div>
      ) : (
        <Body list={list ?? []} set={set} date={date} meal={meal} mealName={mealName} edit={!!req.edit} close={() => { setOpen(false); closeRecord() }} park={() => {
            parked.current = true
            parkRecord({ date, meal, edit: req.edit ? true : undefined, items: list ?? [] })
          }} />
      )}
      {list && list.length > 0 && (
        <div className="rs-foot">
          <span className="rs-foot-t num">{t('record.total', { n: list.length, energy: fmt.energy(total) })}</span>
          {/* editing: Save is up in the bar, once is enough (the design); adding: "Add to dinner" here too */}
          {!req.edit && <button className="btn primary sm" disabled={!canSave} onClick={() => void save()}>{t('record.addTo', { meal: mealName })}</button>}
        </div>
      )}
    </Sheet>
  )
}

function Body({ list, set, date, meal, mealName, edit, close, park }: { list: Item[]; set: (f: (l: Item[]) => Item[]) => void; date: string; meal: string; mealName: string; edit: boolean; close: () => void; park: () => void }) {
  const { t, fmt, user } = useApp()
  const router = useRouter()
  const imperial = user.unitSystem === 'imperial'
  const [q, setQ] = useState('')
  const [view, setView] = useState<'recent' | 'favourites' | 'mine'>('recent')
  const [detail, setDetail] = useState<Item | null>(null)
  const [quick, setQuick] = useState(false)
  const [usual, setUsual] = useState(false)
  const [describe, setDescribe] = useState(false)
  const prev = useApi<Day>(edit ? null : `/api/v1/diary/${addDays(date, -1)}`)
  const prevMeal = prev.data?.meals.find((m) => m.id === meal)?.entries.length ?? 0
  const picked = useMemo(() => new Set(list.filter((i) => !i.entry && i.food.foodId).map((i) => i.food.foodId!)), [list])

  function pick(f: Food, sourceKind: string) {
    if (picked.has(f.id)) return set((l) => l.filter((i) => i.entry || i.food.foodId !== f.id))
    const food = sheetFoodFromFood(f)
    const p = portionFor(food.basis, f.last, imperial)
    set((l) => [...l, { key: `n-${f.id}-${Date.now()}`, food, amount: p.amount, unit: p.unit, sourceKind: f.last ? 'recent' : sourceKind }])
  }
  const bump = (key: string, dir: 1 | -1) => set((l) => l.map((i) => (i.key === key ? { ...i, amount: bumpAmount(i.amount, i.unit, dir, stepFor(i.unit)) } : i)))
  const remove = (key: string) => set((l) => l.filter((i) => i.key !== key))
  const unitLabel = (i: Item) => {
    const o = unitOptions(i.food.basis, t, imperial).find((x) => x.value === i.unit)
    return o?.label ?? (i.unit === 'serving' ? t('common.serving') : i.unit)
  }
  // a portion's name may carry its own count ("1 颗坚果（1.2 g）", "1 cup"): six of them read
  // "6 × 1 颗坚果（1.2 g）", as in the recent list, not "6 1 颗坚果"
  const amountLabel = (i: Item) => {
    const u = unitLabel(i)
    return `${fmt.num(i.amount, 2)}${/^\d/.test(u) ? ' × ' : ' '}${u}`
  }
  async function copyYesterday() {
    try {
      const r = await api<{ entries?: unknown[]; queued?: boolean }>('/api/v1/diary/copy', { body: { fromDate: addDays(date, -1), toDate: date, fromMeal: meal, toMeal: meal } })
      invalidate('/api/v1/diary/', '/api/v1/analytics/')
      toast(r.queued ? t('sync.pending') : t('meal.copied', { n: r.entries?.length ?? 0 }))
      close()
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  // the scanner and the camera are screens of their own: the sheet waits, with its list, and comes
  // back when they are done (lib/client/record.ts)
  const go = (path: string) => {
    park()
    const to = () => router.push(`${path}?date=${date}&meal=${meal}&from=record`)
    // the sheet goes the way Back takes it, so its entry is gone before the next screen's comes
    if (backOutOfSheet()) return whenSettled(to)
    close()
    to()
  }

  return (
    <>
      {list.length > 0 && (
        <>
          <div className="sec-t">{t('record.inMeal', { meal: mealName })} · {t('record.count', { n: list.length })}</div>
          <section className="sect-b" data-tour="rec-list">
            {list.map((i) => {
              const e = energyOf(i)
              return (
                // the red minus only shows Delete (as in Reminders and every iOS list in edit
                // mode); the food goes with a tap on Delete, or a long swipe toward the start
                <SwipeRow key={i.key} onDelete={() => remove(i.key)} deleteLabel={t('common.delete')} closeKey={list.length}>
                  {({ revealDelete, deleteShown }) => (
                    <div className="lrow rs-item">
                      <button className={'rs-rm' + (deleteShown ? ' on' : '')} onClick={revealDelete} aria-expanded={deleteShown} aria-label={t('record.remove', { name: foodName(i.food, user.locale) })}><Icon name="minus" /></button>
                      <button className="lrow-m text-start" onClick={() => setDetail(i)}>
                        <span className="lrow-t clamp2">{foodName(i.food, user.locale)}</span>
                        <span className="lrow-s num">{amountLabel(i)}{e !== undefined ? ` · ${fmt.energy(e)}` : ''}</span>
                      </button>
                      <span className="rs-step">
                        <button onClick={() => bump(i.key, -1)} aria-label={`− ${foodName(i.food, user.locale)}`}><Icon name="minus" /></button>
                        <button onClick={() => bump(i.key, 1)} aria-label={`+ ${foodName(i.food, user.locale)}`}><Icon name="plus" /></button>
                      </span>
                    </div>
                  )}
                </SwipeRow>
              )
            })}
          </section>
        </>
      )}

      <div className="rs-search">
        <span className="rs-search-f" data-tour="rec-search">
          <Icon name="magnifier" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('record.search')} aria-label={t('record.search')} enterKeyHint="search" />
          {q && <button onClick={() => setQ('')} aria-label={t('common.clear')}><Icon name="xmark" /></button>}
        </span>
        <button className="rs-search-b" onClick={() => go('/scan')} aria-label={t('dash.quick.scan')}><Icon name="barcode" /></button>
        <button className="rs-search-b" onClick={() => go('/photo')} aria-label={t('dash.quick.photo')}><Icon name="camera" /></button>
      </div>
      {q.trim().length >= 2 && (
        <button className="rs-ai press" onClick={() => setDescribe(true)}>
          <Icon name="sparkles" /> <span className="truncate">{t('record.ai', { text: q.trim() })}</span>
        </button>
      )}

      {q.trim() ? (
        <div className="mt-3"><SearchResults q={q.trim()} category={null} onPick={(f) => pick(f, 'search')} pickedIds={picked} /></div>
      ) : (
        <>
          {prevMeal > 0 && (
            <>
              <div className="sec-t">{t('record.quick')}</div>
              <section className="sect-b">
                <button className="lrow tap" onClick={() => void copyYesterday()}>
                  <span className="lrow-i" style={{ '--tint': 'var(--indigo)' } as React.CSSProperties}><Icon name="repeat" /></span>
                  <span className="lrow-m"><span className="lrow-t">{t('record.copyMeal', { meal: mealName })}</span><span className="lrow-s">{t('record.foods', { n: prevMeal })}</span></span>
                </button>
              </section>
            </>
          )}
          <div className="mt-4 mb-2">
            <Segmented
              label={t('record.lists')}
              value={view}
              onChange={setView}
              options={[
                { value: 'recent', label: t('add.tab.recent') },
                { value: 'favourites', label: t('add.tab.favourites') },
                { value: 'mine', label: t('record.mine') },
              ]}
            />
          </div>
          {view === 'recent' && <FoodList path="/api/v1/foods/recent" empty={t('add.noRecent')} icon="history" onPick={(f) => pick(f, 'recent')} pickedIds={picked} />}
          {view === 'favourites' && <FoodList path="/api/v1/favourites" empty={t('add.noFavourites')} icon="star" onPick={(f) => pick(f, 'favourite')} pickedIds={picked} />}
          {view === 'mine' && <FoodList path="/api/v1/foods?mine=true&pageSize=50" empty={t('foods.noMine')} icon="plusCircle" onPick={(f) => pick(f, 'search')} pickedIds={picked} />}

          <div className="sec-t">{t('record.noFood')}</div>
          <section className="sect-b">
            <button className="lrow tap" onClick={() => setQuick(true)}>
              <span className="lrow-i" style={{ '--tint': 'var(--orange)' } as React.CSSProperties}><Icon name="pencil" /></span>
              <span className="lrow-m"><span className="lrow-t">{t('add.quickTitle')}</span><span className="lrow-s">{t('record.quickHint')}</span></span>
            </button>
            <button className="lrow tap" onClick={() => setUsual(true)}>
              <span className="lrow-i" style={{ '--tint': 'var(--teal)' } as React.CSSProperties}><Icon name="history" /></span>
              <span className="lrow-m"><span className="lrow-t">{t('record.usual')}</span><span className="lrow-s">{t('record.usualHint', { meal: mealName })}</span></span>
            </button>
          </section>
        </>
      )}

      <FoodSheet
        open={!!detail}
        onClose={() => setDetail(null)}
        food={detail?.food ?? null}
        date={date}
        meal={meal}
        entry={detail?.entry}
        portion={detail ? { amount: detail.amount, unit: detail.unit } : undefined}
        onPick={(p) => detail && set((l) => l.map((i) => (i.key === detail.key ? { ...i, ...p } : i)))}
        onRemove={() => detail && remove(detail.key)}
      />
      <QuickSheet open={quick} onClose={() => setQuick(false)} date={date} meal={meal} onDone={close} />
      <AverageSheet open={usual} onClose={() => setUsual(false)} date={date} meal={meal} onDone={close} />
      <DescribeSheet open={describe} onClose={() => setDescribe(false)} date={date} meal={meal} initial={q.trim()} onDone={close} />
    </>
  )
}
