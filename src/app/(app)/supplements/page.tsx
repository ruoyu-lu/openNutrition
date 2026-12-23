'use client'
import { unitWord } from '@/components/units'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Fragment, useEffect, useRef, useState } from 'react'
import { useApp } from '@/components/AppProvider'
import { SwipeRow } from '@/components/SwipeRow'
import Icon from '@/components/Icon'
import { SupplementLabel } from '@/components/SupplementParts'
import { NutrientRows } from '@/components/NutrientRows'
import { CancelBar, Empty, ErrorBox, Header, Sheet, Skeleton, Stepper, Switch, toast, errorText, Tip } from '@/components/ui'
import { nativeRemindersAvailable, syncNativeReminders } from '@/lib/client/nativeReminders'
import { api, ApiError, invalidate, useApi } from '@/lib/client/api'
import { addDays, dayHref, localISO } from '@/lib/client/format'
import { repeatIntakePayload } from '@/lib/client/supplements'
import { doseNutrients, orderedCodes } from '@/lib/client/supplementNutrients'
import type { Intake, StackItem, Supplement } from '@/lib/client/types'
import type { NutrientMap } from '@/lib/nutrients/registry'
import { isProteinPowder } from '@/modules/supplements/normalize'
import type { MessageKey } from '@/i18n'

/** "100 kcal · Protein 24 g": the first few nutrients of a dose, for a list row. */
function useNutrientLine() {
  const { t, fmt } = useApp()
  return (n: NutrientMap, max = 2) =>
    orderedCodes(n)
      .slice(0, max)
      .map((c) => (c === 'energy' ? fmt.energy(n[c]!) : `${t(`nutrient.${c}` as MessageKey)} ${fmt.nutrient(c, n[c]!)}`))
      .join(' · ')
}

export default function SupplementsPage() {
  const { t, fmt, user } = useApp()
  const params = useSearchParams()
  const router = useRouter()
  const date = params.get('date') ?? localISO()
  const stack = useApi<{ items: StackItem[] }>(`/api/v1/stack?date=${date}`)
  const history = useApi<{ items: Intake[] }>(`/api/v1/intakes?from=${addDays(date, -13)}&to=${date}`)
  const [finding, setFinding] = useState(false)
  const [open, setOpen] = useState<{ supplement: Supplement; item: StackItem | null; mode: 'log' | 'manage' } | null>(null)
  const [findMode, setFindMode] = useState<'log' | 'manage'>('manage')
  const productParam = params.get('product')
  const [picking, setPicking] = useState(params.get('log') === '1' && !productParam)
  const repeatingRef = useRef<Set<string>>(new Set())
  const [repeatingIds, setRepeatingIds] = useState<Set<string>>(() => new Set())
  // the iPhone app schedules dose reminders on the phone (no web push in a web view): rebuilt
  // from the stack every time it loads, so a changed schedule is what the phone has
  const remindersOn = !!user.settings.supplementReminders
  useEffect(() => {
    if (stack.data && nativeRemindersAvailable()) void syncNativeReminders(stack.data.items, t('tab.supplements'), remindersOn)
  }, [stack.data, remindersOn, t])

  useEffect(() => {
    if (!productParam) return
    let live = true
    api<{ supplement: Supplement }>(`/api/v1/supplements/${productParam}`)
      .then((r) => live && setOpen({ supplement: r.supplement, item: null, mode: 'manage' }))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [productParam])

  async function take(i: StackItem, time: string | null, servings: number) {
    try {
      await api('/api/v1/intakes', { body: { supplementId: i.supplementId, servings, date, scheduledTime: time } })
      refresh()
      toast(t('supp.taken'))
    } catch (e) {
      toast((e as ApiError).code === 'already_taken' ? t('supp.alreadyTaken') : errorText(e, t), true)
    }
  }
  const refresh = () => invalidate('/api/v1/stack', '/api/v1/intakes', '/api/v1/diary/', '/api/v1/analytics/')
  const nutrientLine = useNutrientLine()
  // one tap takes a planned dose, a second tap on a taken one takes it back
  const [toggling, setToggling] = useState<Set<string>>(() => new Set())
  async function toggleDose(i: StackItem, d: StackItem['today']['doses'][number]) {
    const key = i.id + d.time
    if (toggling.has(key)) return
    setToggling((x) => new Set(x).add(key))
    try {
      if (!d.taken) await take(i, d.time, d.servings)
      else if (d.intakeId) {
        await api(`/api/v1/intakes/${d.intakeId}`, { method: 'DELETE' })
        refresh()
        toast(t('supp.undone', { name: i.supplement.name }))
      }
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setToggling((x) => {
        const n = new Set(x)
        n.delete(key)
        return n
      })
    }
  }
  async function removeFromStack(i: StackItem) {
    try {
      await api(`/api/v1/stack/${i.id}`, { method: 'DELETE' })
      toast(t('supp.removed', { name: i.supplement.name }), false, {
        label: t('common.undo'),
        run: () =>
          void api('/api/v1/stack', { body: { supplementId: i.supplementId, schedule: i.schedule, countsTowardTotals: i.countsTowardTotals, favourite: i.favourite } })
            .then(refresh)
            .catch((e) => toast(errorText(e, t), true)),
      })
      refresh()
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  async function removeIntake(h: Intake) {
    try {
      await api(`/api/v1/intakes/${h.id}`, { method: 'DELETE' })
      toast(t('common.deleted'), false, {
        label: t('common.undo'),
        run: () =>
          void (h.supplementId
            ? api('/api/v1/intakes', { body: { supplementId: h.supplementId, servings: h.servings, date: h.date, scheduledTime: h.scheduledTime ?? undefined, countsTowardTotals: h.countsTowardTotals } })
                .then(refresh)
                .catch((e) => toast(errorText(e, t), true))
            : undefined),
      })
      refresh()
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  async function repeatIntake(h: Intake) {
    const payload = repeatIntakePayload(h, date, items)
    if (!payload || repeatingRef.current.has(h.id)) return
    repeatingRef.current.add(h.id)
    setRepeatingIds(new Set(repeatingRef.current))
    try {
      const r = await api<{ intake?: Intake; queued?: boolean }>('/api/v1/intakes', {
        body: payload,
        hint: { name: h.snapshot.name },
      })
      if (r.intake) {
        const added = r.intake
        history.setData((prev) => ({ items: [added, ...(prev?.items.filter((x) => x.id !== added.id) ?? [])] }))
      }
      refresh()
      toast(
        r.queued ? t('sync.pending') : t('supp.taken'),
        false,
        r.intake?.id
          ? {
              label: t('common.undo'),
              run: () =>
                void api(`/api/v1/intakes/${r.intake!.id}`, { method: 'DELETE' })
                  .then(refresh)
                  .catch((e) => toast(errorText(e, t), true)),
            }
          : undefined,
      )
    } catch (e) {
      toast((e as ApiError).code === 'already_taken' ? t('supp.alreadyTaken') : errorText(e, t), true)
    } finally {
      repeatingRef.current.delete(h.id)
      setRepeatingIds(new Set(repeatingRef.current))
    }
  }
  const items = stack.data?.items ?? []
  // as needed: in the stack with no times (a painkiller, an allergy tablet): taken when it is taken,
  // counted per day, one tap to log, one to take back (the design's "Medicine (as needed)")
  const asNeeded = items.filter((i) => !i.schedule?.times.length && i.active)
  const planned = items.filter((i) => !asNeeded.includes(i))
  const takenOn = (i: StackItem) => (history.data?.items ?? []).filter((h) => h.supplementId === i.supplementId && h.date === date && !h.scheduledTime)
  async function undoLast(i: StackItem) {
    const last = takenOn(i).sort((a, b) => b.takenAt.localeCompare(a.takenAt))[0]
    if (!last) return
    try {
      await api(`/api/v1/intakes/${last.id}`, { method: 'DELETE' })
      invalidate('/api/v1/stack', '/api/v1/diary/', '/api/v1/intakes', '/api/v1/analytics/')
      toast(t('supp.undone', { name: i.supplement.name }))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  const due = items.filter((i) => i.today.doses.length)
  const openItem = (i: StackItem, mode: 'log' | 'manage' = 'manage') => setOpen({ supplement: i.supplement, item: i, mode })

  return (
    <>
      <Header
        title={t('supp.titleFull')}
        sub={date === localISO() ? undefined : fmt.date(date)}
        // opened for one day (from that day in the calendar): back to it
        back={params.get('date') ? { label: t('common.back'), to: dayHref(date) } : undefined}
        // nothing to edit yet: the list's own "Find a product" is the way in
        right={items.length > 0 ? <button data-tour="supp-add" className="nav-text" onClick={() => { setFindMode('manage'); setFinding(true) }}>{t('common.edit')}</button> : undefined}
      />
      {stack.error && <ErrorBox error={stack.error} onRetry={stack.reload} t={t} stale={!!stack.data} />}

      {due.length > 0 && (() => {
        const doses = due.flatMap((i) => i.today.doses.map((d) => ({ i, d }))).sort((a, b) => a.d.time.localeCompare(b.d.time))
        const taken = doses.filter((x) => x.d.taken).length
        // morning, midday, evening: the times of the plan, in the words people use
        const part = (time: string) => (time < '11:00' ? 'morning' : time < '17:00' ? 'day' : 'evening')
        const parts = (['morning', 'day', 'evening'] as const).map((p) => ({ p, list: doses.filter((x) => part(x.d.time) === p) })).filter((g) => g.list.length)
        return (
          <>
            <div className="supp-prog">
              <span>{date === localISO() ? t('supp.takenToday') : t('supp.takenOn', { date: fmt.date(date) })}</span>
              <b className="num">{taken} / {doses.length}</b>
              <span className="bar"><i style={{ width: `${(taken / doses.length) * 100}%`, background: 'var(--green)' }} /></span>
            </div>
            {parts.map((g) => (
              <Fragment key={g.p}>
                <div className="sec-t"><span>{t(`supp.part.${g.p}` as MessageKey)}</span></div>
                <section className="sect-b mb-3">
                  {g.list.map(({ i, d }) => {
                    const n = doseNutrients(i.supplement, d.servings)
                    const what = Object.keys(n).length ? nutrientLine(n) : t('supp.noNutrients')
                    return (
                      <button
                        key={i.id + d.time}
                        type="button"
                        className="lrow tap"
                        role="checkbox"
                        aria-checked={d.taken}
                        aria-label={d.taken ? t('supp.undoOne', { name: i.supplement.name }) : t('supp.logOne', { name: i.supplement.name })}
                        aria-busy={toggling.has(i.id + d.time) || undefined}
                        onClick={() => void toggleDose(i, d)}
                      >
                        <span className={'supp-check' + (d.taken ? ' on' : '')} aria-hidden="true">{d.taken && <Icon name="check" />}</span>
                        <span className="lrow-m">
                          <span className="lrow-t clamp2">{i.supplement.name}</span>
                          <span className="lrow-s truncate">
                            {d.time} · {fmtNum(d.servings * i.supplement.servingQuantity)} {unitWord(i.supplement.servingUnit, t)} · {i.countsTowardTotals ? what : t('supp.notCounted')}
                          </span>
                        </span>
                        {d.taken && <span className="small dim">{t('supp.taken')}</span>}
                      </button>
                    )
                  })}
                </section>
              </Fragment>
            ))}
            <p className="small muted px-4 -mt-1 mb-3">{t('supp.tapHint')}</p>
          </>
        )
      })()}

      <div className="sec-t"><span>{t('supp.stack')}</span></div>
      {stack.loading && <Skeleton h={60} />}
      {stack.data && !items.length && (
        <Empty icon="pill" title={t('supp.stackEmpty')} action={<button data-tour={items.length ? undefined : 'supp-add'} className="btn tinted sm" onClick={() => { setFindMode('manage'); setFinding(true) }}>{t('supp.find')}</button>}>
          {t('supp.stackEmptyHint')}
        </Empty>
      )}
      {items.length > 0 && <Tip id="swipe-supp" icon="pill">{t('tip.swipeSupp')}</Tip>}
      {planned.length > 0 && (
        <section className="sect-b mb-3" data-tour="supp-stack">
          {planned.map((i, idx) => (
            <SwipeRow key={i.id} peek={idx === 0 ? 'supp' : undefined} onCopy={() => take(i, i.today.doses.find((d) => !d.taken)?.time ?? null, i.schedule?.servings ?? 1)} copyIcon="check" copyLabel={t('supp.take')} onDelete={() => removeFromStack(i)} deleteIcon="minus" deleteLabel={t('supp.removeShort')}>
            <button className="lrow tap" onClick={() => openItem(i)}>
              <span className="lrow-i" style={{ '--tint': CAT_TINT[i.supplement.category] ?? 'var(--green)' } as React.CSSProperties}><Icon name="pill" /></span>
              <span className="lrow-m">
                <span className="lrow-t flex items-center gap-1.5 min-w-0">{i.favourite && <Icon name="starFill" className="text-acc-ink flex-none text-[0.875rem]" label={t('supp.favourite')} />}<span className="truncate">{i.supplement.name}</span></span>
                <span className="lrow-s truncate">
                  {[i.schedule?.times.join(', '), (() => {
                    const n = doseNutrients(i.supplement, i.schedule?.servings ?? 1)
                    return Object.keys(n).length ? nutrientLine(n) : t('supp.noNutrients')
                  })()].filter(Boolean).join(' · ')}
                  {!i.active && ' · off'}
                </span>
              </span>
              <span className="lrow-c"><Icon name="chevronRight" /></span>
            </button>
            </SwipeRow>
          ))}
        </section>
      )}

      {asNeeded.length > 0 && (
        <>
          <div className="sec-t"><span>{t('supp.asNeeded')}</span></div>
          <section className="sect-b" aria-label={t('supp.asNeeded')}>
            {asNeeded.map((i) => {
              const n = takenOn(i).length
              return (
                <div key={i.id} className="lrow">
                  <button className="lrow-i" style={{ '--tint': CAT_TINT[i.supplement.category] ?? 'var(--green)' } as React.CSSProperties} onClick={() => openItem(i)} aria-label={i.supplement.name}><Icon name="pill" /></button>
                  <button className="lrow-m text-start" onClick={() => openItem(i)}>
                    <span className="lrow-t clamp2">{i.supplement.name}</span>
                    <span className="lrow-s truncate">{i.supplement.servingQuantity} {unitWord(i.supplement.servingUnit, t)} · {n ? t('supp.takenTimes', { n }) : t('supp.notTaken')}</span>
                  </button>
                  {n > 0 && <button className="btn plain xs" onClick={() => void undoLast(i)} aria-label={t('supp.undoOne', { name: i.supplement.name })}>{t('common.undo')}</button>}
                  <button className="btn tinted xs" onClick={() => void take(i, null, i.schedule?.servings ?? 1)} aria-label={t('supp.logOne', { name: i.supplement.name })}>{t('supp.logShort')}</button>
                </div>
              )
            })}
          </section>
          <p className="small muted px-4 mt-2 mb-3">{t('supp.asNeededHint')}</p>
        </>
      )}

      {planned.length > 0 && <ReminderRow />}

      <div className="sec-t"><span>{t('supp.history')}</span><span>{fmt.date(addDays(date, -13), { day: 'numeric', month: 'short' })} – {fmt.date(date, { day: 'numeric', month: 'short' })}</span></div>
      {history.data && !history.data.items.length && <p className="small muted px-1">{t('supp.noHistory')}</p>}
      {history.data && history.data.items.length > 0 && (
        <section className="sect-b mb-3">
          {history.data.items.slice(0, 40).map((h) => {
            const canRepeat = !!h.supplementId
            const busy = repeatingIds.has(h.id)
            return (
              <SwipeRow
                key={h.id}
                onCopy={canRepeat ? () => void repeatIntake(h) : undefined}
                copyIcon="repeat"
                copyLabel={t('supp.repeatShort')}
                onDelete={() => removeIntake(h)}
                deleteLabel={t('common.delete')}
              >
                <div className="lrow">
                  <span className="lrow-m">
                    <span className="lrow-t clamp2">{h.snapshot.name}</span>
                    <span className="lrow-s">{fmt.date(h.date)} {fmt.time(h.takenAt)} · {h.servings} × {h.snapshot.servingQuantity} {unitWord(h.snapshot.servingUnit, t)}{!h.countsTowardTotals ? ` · ${t('supp.notCounted')}` : ''}</span>
                  </span>
                  {canRepeat && (
                    <button
                      type="button"
                      className="iconbtn !bg-acc-soft !text-acc-ink"
                      aria-label={t('supp.repeat')}
                      title={t('supp.repeat')}
                      aria-busy={busy || undefined}
                      disabled={busy}
                      onClick={() => void repeatIntake(h)}
                    >
                      <Icon name="repeat" />
                    </button>
                  )}
                  <button type="button" className="iconbtn" aria-label={t('common.delete')} onClick={() => removeIntake(h)}><Icon name="trash" /></button>
                </div>
              </SwipeRow>
            )
          })}
        </section>
      )}

      <FindSheet open={finding} onClose={() => setFinding(false)} onOpen={(s) => { setFinding(false); setOpen({ supplement: s, item: items.find((i) => i.supplementId === s.id) ?? null, mode: findMode }) }} />
      <ProductSheet key={(open?.supplement.id ?? 'none') + (open?.mode ?? '')} data={open} date={date} onClose={() => { setOpen(null); if (productParam) router.replace('/supplements') }} onChanged={refresh} />
      <Sheet open={picking} onClose={() => setPicking(false)} labelledBy="supp-log-t" head={<CancelBar id="supp-log-t" title={t('supp.logIntake')} onCancel={() => setPicking(false)} cancel={t('common.cancel')} />}>
        {items.length > 0 && (
          <section className="sect-b mb-3">
            {items.map((i) => (
              <div key={i.id} className="lrow-quick">
                <button className="lrow tap" onClick={() => { setPicking(false); openItem(i, 'log') }}>
                  <span className="lrow-i" style={{ '--tint': CAT_TINT[i.supplement.category] ?? 'var(--green)' } as React.CSSProperties}><Icon name="pill" /></span>
                  <span className="lrow-m"><span className="lrow-t clamp2">{i.supplement.name}</span><span className="lrow-s truncate">{(i.schedule?.servings ?? 1)} × {i.supplement.servingQuantity} {unitWord(i.supplement.servingUnit, t)}</span></span>
                </button>
                {/* one tap: the usual servings, counted as the next open dose; the row opens the details */}
                <span className="grid place-items-center pe-3">
                  <button className="btn tinted xs" onClick={() => { setPicking(false); void take(i, i.today.doses.find((d) => !d.taken)?.time ?? null, i.schedule?.servings ?? 1) }}>{t('supp.take')}</button>
                </span>
              </div>
            ))}
          </section>
        )}
        {!items.length && <p className="small muted mb-3">{t('supp.stackEmptyHint')}</p>}
        <button className="btn tinted" onClick={() => { setPicking(false); setFindMode('log'); setFinding(true) }}><Icon name="magnifier" /> {t('supp.logOther')}</button>
      </Sheet>
    </>
  )
}

/** The dose reminder moved to Settings, Notifications (2026-11-17); this row says whether it is on and leads there. */
function ReminderRow() {
  const { t, user } = useApp()
  return (
    <section className="sect-b mb-3">
      <Link className="lrow tap" href="/settings/notifications">
        <span className="lrow-i" style={{ '--tint': 'var(--orange)' } as React.CSSProperties}><Icon name="bell" /></span>
        <span className="lrow-m"><span className="lrow-t">{t('supp.remind')}</span><span className="lrow-s">{t('notif.movedSub')}</span></span>
        <span className="lrow-v">{user.settings.supplementReminders ? t('settings.on') : t('settings.off')}</span>
        <span className="lrow-c"><Icon name="chevronRight" /></span>
      </Link>
    </section>
  )
}

function FindSheet({ open, onClose, onOpen }: { open: boolean; onClose: () => void; onOpen: (s: Supplement) => void }) {
  const { t } = useApp()
  const [q, setQ] = useState('')
  const [dq, setDq] = useState('')
  const [dsld, setDsld] = useState<{ id: string; brand: string; name: string; offMarket: boolean }[] | null>(null)
  const [dsldBusy, setDsldBusy] = useState(false)
  const [dsldErr, setDsldErr] = useState<ApiError | null>(null)
  useEffect(() => {
    const id = setTimeout(() => setDq(q.trim()), 250)
    return () => clearTimeout(id)
  }, [q])
  const r = useApi<{ items: Supplement[] }>(open ? `/api/v1/supplements?q=${encodeURIComponent(dq)}&pageSize=20` : null)
  async function searchDsld() {
    setDsldBusy(true)
    setDsldErr(null)
    try {
      setDsld((await api<{ items: { id: string; brand: string; name: string; offMarket: boolean }[] }>(`/api/v1/supplements/dsld?q=${encodeURIComponent(dq)}`)).items)
    } catch (e) {
      setDsldErr(e as ApiError)
    } finally {
      setDsldBusy(false)
    }
  }
  async function importLabel(id: string) {
    try {
      const res = await api<{ supplement: Supplement }>(`/api/v1/supplements/dsld/${id}`, { method: 'POST' })
      invalidate('/api/v1/supplements')
      onOpen(res.supplement)
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  return (
    <Sheet open={open} onClose={onClose} full labelledBy="supp-find-t" head={<CancelBar id="supp-find-t" title={t('supp.find')} onCancel={onClose} cancel={t('common.cancel')} />}>
      <input className="field on2 mb-3" type="search" enterKeyHint="search" autoFocus value={q} onChange={(e) => { setQ(e.target.value); setDsld(null) }} placeholder={t('supp.searchPlaceholder')} aria-label={t('supp.searchPlaceholder')} />
      {r.data && r.data.items.length > 0 && (
        <section className="sect-b mb-3">
          {r.data.items.map((s) => (
            <button key={s.id} className="lrow tap" onClick={() => onOpen(s)}>
              <span className="lrow-m"><span className="lrow-t clamp2">{s.name}</span><span className="lrow-s truncate">{[s.brand, t(`supp.cat.${s.category}` as MessageKey), t(`source.${s.source}` as MessageKey)].filter(Boolean).join(' · ')}</span></span>
              <span className="lrow-c"><Icon name="chevronRight" /></span>
            </button>
          ))}
        </section>
      )}
      {dq.length >= 2 && (
        <button className="btn mb-3" onClick={searchDsld} disabled={dsldBusy}><Icon name="globe" /> {dsldBusy ? t('common.loading') : t('supp.searchDsld')}</button>
      )}
      {dsldErr && <ErrorBox error={dsldErr} t={t} />}
      {dsld && (
        <section className="sect-b mb-3">
          {dsld.length === 0 && <div className="lrow muted">{t('add.noResults')}</div>}
          {dsld.map((d) => (
            <div key={d.id} className="lrow">
              <span className="lrow-m"><span className="lrow-t clamp2">{d.name}</span><span className="lrow-s truncate">{d.brand}{d.offMarket ? ` · ${t('supp.offMarket')}` : ''}</span></span>
              <button className="btn tinted xs" onClick={() => importLabel(d.id)}>{t('supp.import')}</button>
            </div>
          ))}
        </section>
      )}
      <Link href="/supplements/new" className="btn plain sm !w-full"><Icon name="pencil" /> {t('supp.addOwn')}</Link>
    </Sheet>
  )
}

const DAYS = [1, 2, 3, 4, 5, 6, 0]
const CAT_TINT: Record<string, string> = {
  creatine: 'var(--blue)',
  protein: 'var(--orange)',
  preworkout: 'var(--red)',
  electrolyte: 'var(--teal)',
  vitamin: 'var(--yellow)',
  mineral: 'var(--indigo)',
  multivitamin: 'var(--purple)',
  omega3: 'var(--teal)',
}

function ProductSheet({ data, date, onClose, onChanged }: { data: { supplement: Supplement; item: StackItem | null; mode: 'log' | 'manage' } | null; date: string; onClose: () => void; onChanged: () => void }) {
  const { t } = useApp()
  const item = data?.item ?? null
  const [servings, setServings] = useState<number | null>(item?.schedule?.servings ?? 1)
  const [times, setTimes] = useState<string[]>(item?.schedule?.times ?? [])
  const [days, setDays] = useState<number[]>(item?.schedule?.days ?? [])
  const [newTime, setNewTime] = useState('08:00')
  const [counts, setCounts] = useState(item?.countsTowardTotals ?? true)
  const [fav, setFav] = useState(item?.favourite ?? false)
  const [busy, setBusy] = useState(false)
  if (!data) return null
  const s = data.supplement
  const dayNames = t('weekday.short').split(',')
  const own = !!s.ownerId && s.source === 'user'
  const perDose = doseNutrients(s, servings ?? 1)
  const codes = orderedCodes(perDose)

  async function saveStack() {
    setBusy(true)
    const schedule = times.length ? { times: [...times].sort(), days, servings: servings ?? 1 } : null
    try {
      if (item) await api(`/api/v1/stack/${item.id}`, { method: 'PATCH', body: { schedule, countsTowardTotals: counts, favourite: fav } })
      else await api('/api/v1/stack', { body: { supplementId: s.id, schedule, countsTowardTotals: counts, favourite: fav } })
      onChanged()
      toast(t('common.saved'))
      onClose()
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }
  async function logNow() {
    if (!servings) return
    try {
      // counts as the next scheduled dose of the day that is still open
      const next = item?.today.doses.find((d) => !d.taken)?.time ?? null
      await api('/api/v1/intakes', { body: { supplementId: s.id, servings, date, countsTowardTotals: counts, scheduledTime: next } })
      onChanged()
      toast(t('supp.taken'))
      onClose()
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  async function remove() {
    if (!item) return
    await api(`/api/v1/stack/${item.id}`, { method: 'DELETE' })
    onChanged()
    onClose()
  }

  // Opened to log (from +, or a product that is not in the list yet): logging comes first.
  // Opened from the list: what a dose adds and the plan; the day's doses are ticked in the list itself.
  const logFirst = data.mode === 'log' || !item
  const servingsRow = (
    <div className="flex items-center justify-between gap-3 py-2">
      <div>
        <div className="text-[0.9375rem]">{t('supp.servingsPerDose')}</div>
        <div className="small muted">{servings ? `${fmtNum(servings * s.servingQuantity)} ${unitWord(s.servingUnit, t)}` : '–'}</div>
      </div>
      <div style={{ width: 150 }}><Stepper value={servings} onChange={setServings} step={1} min={0.5} max={50} ariaLabel={t('supp.servingsPerDose')} /></div>
    </div>
  )
  return (
    <Sheet open onClose={onClose} title={s.name}>
      <div className="small muted mb-3">{[s.brand, t(`supp.cat.${s.category}` as MessageKey), t(`supp.form.${s.form}` as MessageKey)].filter(Boolean).join(' · ')}</div>

      {logFirst && (
        <div className="card !bg-surface">
          {servingsRow}
          <button className="btn primary mt-2" onClick={logNow} disabled={!servings}><Icon name="check" /> {t('supp.logIntake')}</button>
        </div>
      )}

      {/* what one dose adds to the day: the whole point of ticking it off */}
      <div className="sec-t"><span>{t('supp.perDose')}</span>{servings && servings !== 1 ? <span className="num">{fmtNum(servings * s.servingQuantity)} {unitWord(s.servingUnit, t)}</span> : null}</div>
      <div className="card !bg-surface">
        {codes.length > 0 ? (
          <>
            <NutrientRows nutrients={perDose} showMissing={false} />
            {!counts && <p className="small miss mt-2">{t('supp.notCounted')}</p>}
          </>
        ) : (
          <p className="small muted">{t('supp.perDoseNone')}</p>
        )}
        {own && (
          <Link className="btn plain sm mt-2" href={`/supplements/new?edit=${s.id}`}><Icon name="pencil" /> {codes.length ? t('supp.editNutrients') : t('supp.fillNutrients')}</Link>
        )}
      </div>
      {isProteinPowder(s) && counts && <p className="small muted px-1 mt-2">{t('supp.doubleCountHint')}</p>}

      {/* to log, the plan folds away; from the list, it is open */}
      <details className="fold mt-3" open={!logFirst}>
      <summary>{item ? t('supp.planSection') : t('supp.addToStack')}</summary>
      <div className="card !bg-surface mt-2">
        {!logFirst && servingsRow}
        <div className="lbl mt-1">{t('supp.times')}</div>
        <div className="flex flex-wrap gap-2 mb-3">
          {times.map((tm) => (
            <button key={tm} className="chip on inline-flex items-center gap-1" onClick={() => setTimes((x) => x.filter((y) => y !== tm))} aria-label={`${tm} ×`}>{tm} <Icon name="xmark" /></button>
          ))}
          <span className="inline-flex gap-1">
            <input type="time" className="field on2 !py-1 !w-[110px]" value={newTime} onChange={(e) => setNewTime(e.target.value)} aria-label={t('supp.times')} />
            <button className="iconbtn" onClick={() => newTime && !times.includes(newTime) && setTimes((x) => [...x, newTime])} aria-label={t('common.add')}><Icon name="plus" /></button>
          </span>
        </div>
        {times.length === 0 && <p className="small muted -mt-1 mb-3">{t('supp.noTimesHint')}</p>}
        <div className="lbl">{t('supp.days')}</div>
        <div className="flex flex-wrap gap-1.5 mb-3">
          <button className={'chip' + (days.length === 0 ? ' on' : '')} onClick={() => setDays([])}>{t('supp.everyDay')}</button>
          {DAYS.map((d) => (
            <button key={d} className={'chip' + (days.includes(d) ? ' on' : '')} aria-pressed={days.includes(d)} onClick={() => setDays((x) => (x.includes(d) ? x.filter((y) => y !== d) : [...x, d]))}>{dayNames[d]}</button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-3 py-2">
          <div><div className="text-[0.9375rem]">{t('supp.counts')}</div><div className="small muted">{t('supp.countsHint')}</div></div>
          <Switch checked={counts} onChange={setCounts} label={t('supp.counts')} />
        </div>
        <div className="flex items-center justify-between gap-3 py-2">
          <div className="text-[0.9375rem]">{t('supp.favourite')}</div>
          <Switch checked={fav} onChange={setFav} label={t('supp.favourite')} />
        </div>
        <button className="btn tinted mt-2" onClick={saveStack} disabled={busy}>{item ? t('common.save') : t('supp.addToStack')}</button>
      </div>
      </details>

      {/* the label as entered: open for a product found in the catalogue, folded for one in the list */}
      <details className="fold" open={data.mode === 'manage' && !item}>
        <summary>{t('supp.label')}</summary>
        <div className="card !bg-surface mt-2"><SupplementLabel s={s} /></div>
      </details>

      {!logFirst && <button className="btn plain mt-2" onClick={logNow} disabled={!servings}><Icon name="plusCircle" /> {t('supp.extraDose')}</button>}
      {item && <button className="btn danger mt-2" onClick={remove}>{t('supp.remove')}</button>}
    </Sheet>
  )
}

const fmtNum = (v: number) => String(Math.round(v * 100) / 100)
