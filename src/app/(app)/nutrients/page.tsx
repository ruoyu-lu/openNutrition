'use client'
// Vitamins and minerals: your average over a week or a month against the reference for someone of
// your sex and age. A food that does not state a nutrient counts as 0; when such foods are more than a
// tenth of what you ate, the amount is a lower bound ("≥ 35 mg") and short of the reference it is
// "maybe low". The foods without it are named either way, when you open the row.
import Link from 'next/link'
import { Fragment, useState } from 'react'
import { useApp } from '@/components/AppProvider'
import Icon from '@/components/Icon'
import { Bar, ErrorBox, Header, NumberInput, Section, Segmented, Skeleton, errorText, toast } from '@/components/ui'
import { api, useApi } from '@/lib/client/api'
import type { User } from '@/lib/client/types'
import { addDays, dayHref, localISO } from '@/lib/client/format'
import { useSearchParams } from 'next/navigation'
import type { MessageKey } from '@/i18n'
import { NUTRIENT_BY_CODE, type NutrientCode, type NutrientGroup } from '@/lib/nutrients/registry'

type Status = 'low' | 'close' | 'good' | 'high' | 'maybe' | 'unsure'
interface Item {
  code: NutrientCode
  unit: string
  avg: number
  avgFood: number
  avgSupp: number
  reference: number
  standard: number
  own: boolean
  ul: number | null
  limit: boolean
  pct: number
  coverage: number
  status: Status
  sources: { name: string; share: number }[]
  /** foods without this nutrient brought over 10 % of the energy: the amount is "at least" */
  incomplete: boolean
  /** foods eaten in the range that do not state this nutrient (counted as 0), most often eaten first */
  missingCount: number
  missing: { name: string; times: number }[]
}

const ORDER: Status[] = ['low', 'high', 'close', 'maybe', 'unsure', 'good']
const COLOR: Record<Status, string> = { low: 'var(--orange)', close: 'var(--yellow)', good: 'var(--green)', high: 'var(--red)', maybe: 'var(--grey)', unsure: 'var(--grey)' }

const SECTIONS: { key: string; groups: NutrientGroup[] }[] = [
  { key: 'vitamin', groups: ['vitamin'] },
  { key: 'mineral', groups: ['mineral'] },
  { key: 'fat', groups: ['fat'] },
  { key: 'other', groups: ['energy', 'macro', 'carb', 'other'] },
]

export default function NutrientsPage() {
  const { t, fmt } = useApp()
  const params = useSearchParams()
  const today = localISO()
  // opened for one day (from that day in the calendar): that day, and Back returns to it
  const asked = params.get('date')
  const forDay = !!asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today ? asked : null
  const [range, setRange] = useState<'1' | '7' | '30'>(forDay ? '1' : '7')
  // the day shown under "Day": today, or any day before it with the arrows
  const [day, setDay] = useState(forDay ?? today)
  // a day is that day; a week or a month stops at yesterday, as today is not over yet
  const to = range === '1' ? day : addDays(today, -1)
  const from = addDays(to, -(Number(range) - 1))
  const r = useApi<{ days: number; items: Item[] }>(`/api/v1/analytics/nutrients?from=${from}&to=${to}`)
  const [open, setOpen] = useState<string | null>(null)
  const items = r.data?.items ?? []
  // known first, worst first: what needs doing is at the top of each group
  const rank = (i: Item) => ORDER.indexOf(i.status)
  const groups = SECTIONS.map((g) => ({ s: g.key, items: items.filter((i) => g.groups.includes(NUTRIENT_BY_CODE[i.code as NutrientCode]?.group ?? 'other')).sort((a, b) => rank(a) - rank(b)) })).filter((g) => g.items.length)
  const count = (st: Status[]) => items.filter((i) => st.includes(i.status)).length
  const amount = (v: number, unit: string) => `${fmt.num(v, v < 10 ? 1 : 0)} ${unit === 'µg' ? 'µg' : unit}`

  return (
    <>
      <Header title={t('tab.nutrients')} back={forDay ? { label: t('common.back'), to: dayHref(forDay) } : undefined} />
      <div className="mb-3">
        <Segmented value={range} onChange={setRange} options={[{ value: '1', label: t('nutr.day') }, { value: '7', label: t('nutr.weekShort') }, { value: '30', label: t('nutr.monthShort') }]} />
      </div>
      {range === '1' && (
        <div className="day-pager">
          <button type="button" className="iconbtn plain" onClick={() => setDay(addDays(day, -1))} aria-label={t('nutr.prevDay')}><Icon name="chevronLeft" /></button>
          <span className="num" aria-live="polite">{fmt.date(day, { month: 'long', day: 'numeric', weekday: 'long' })}{day === today ? ` · ${t('common.today')}` : ''}</span>
          <button type="button" className="iconbtn plain" onClick={() => setDay(addDays(day, 1))} disabled={day >= today} aria-label={t('nutr.nextDay')}><Icon name="chevronRight" /></button>
        </div>
      )}
      {r.error && <ErrorBox error={r.error} onRetry={r.reload} t={t} />}
      {!r.data && !r.error && <><Skeleton h={80} /><Skeleton h={200} /></>}
      {r.data && r.data.days === 0 && <p className="muted small px-1">{t('nutr.noDays')}</p>}
      {r.data && r.data.days > 0 && (
        <>
          <div className="nutr-counts">
            <div style={{ '--c': 'var(--orange)' } as React.CSSProperties}><b className="num">{count(['low', 'close'])}</b>{t('nutr.count.low')}</div>
            <div style={{ '--c': 'var(--grey)' } as React.CSSProperties}><b className="num">{count(['maybe'])}</b>{t('nutr.count.maybe')}</div>
            <div style={{ '--c': 'var(--green)' } as React.CSSProperties}><b className="num">{count(['good'])}</b>{t('nutr.count.good')}</div>
            <div style={{ '--c': 'var(--red)' } as React.CSSProperties}><b className="num">{count(['high'])}</b>{t('nutr.count.high')}</div>
          </div>
          {groups.map((g) => (
            <Section key={g.s} title={t(`nutr.group.${g.s}` as MessageKey)}>
              {g.items.map((i) => (
                <Fragment key={i.code}>
                <button className="lrow tap nutr-row" aria-expanded={open === i.code} onClick={() => setOpen(open === i.code ? null : i.code)}>
                  <span className="lrow-m">
                    <span className="lrow-t">{t(`nutrient.${i.code}` as MessageKey)}</span>
                    <Bar value={i.avg} max={i.status === 'good' ? Math.max(i.reference, i.avg) : i.reference} color={COLOR[i.status]} label={t(`nutrient.${i.code}` as MessageKey)} />
                    {i.incomplete && <span className="lrow-s">{t('nutr.missing', { n: i.missingCount })}</span>}
                    {open === i.code && (
                      <span className="lrow-s nutr-more">
                        {i.limit ? t('nutr.limit', { ref: amount(i.reference, i.unit) }) : t('nutr.ref', { ref: amount(i.reference, i.unit) })}
                        {i.own && ` (${t('nutr.ownShort')})`}
                        {i.ul !== null && ` · ${t('nutr.ul', { ul: amount(i.ul, i.unit) })}`}
                        {i.avgSupp > 0 && ` · ${t('nutr.fromSupp', { v: amount(i.avgSupp, i.unit) })}`}
                        {i.sources.length > 0 && <><br />{t('nutr.sources')}: {i.sources.map((s) => `${s.name} ${Math.round(s.share * 100)} %`).join(', ')}</>}
                        {i.missingCount > 0 && <><br />{t('nutr.missingList', { list: i.missing.map((m) => (m.times > 1 ? `${m.name} ×${m.times}` : m.name)).join(', ') + (i.missingCount > i.missing.length ? ' …' : '') })}</>}
                      </span>
                    )}
                  </span>
                  <span className="lrow-v num">
                    {/* nothing stated it: a dash, not "≥ 0 µg" */}
                    {i.avg <= 0 && i.incomplete ? <span className="dim">–</span> : `${i.incomplete ? '≥ ' : ''}${amount(i.avg, i.unit)}`}
                    <span className="block small" style={{ color: COLOR[i.status] }}>{t(`nutr.status.${i.status}` as MessageKey)}{(i.avg > 0 || !i.incomplete) && i.status !== 'unsure' ? ` ${i.incomplete ? '≥' : ''}${fmt.pct(i.pct)}` : ''}</span>
                  </span>
                </button>
                {open === i.code && <OwnReference key={`${i.code}-${i.reference}`} item={i} amount={amount} onSaved={r.reload} />}
                {open === i.code && !i.limit && (i.status === 'low' || i.status === 'close' || i.status === 'maybe') && (
                  <Link href={`/nutrients/${i.code}`} className="lrow tap text-acc-ink">
                    <span className="lrow-m"><span className="lrow-t">{t('nutr.findSources', { name: t(`nutrient.${i.code}` as MessageKey) })}</span></span>
                    <span className="lrow-c"><Icon name="chevronRight" /></span>
                  </Link>
                )}
                </Fragment>
              ))}
            </Section>
          ))}
          <p className="small dim px-1 mt-2">{t('nutr.intro', { n: r.data.days })} {t('nutr.disclaimer')}</p>
        </>
      )}
    </>
  )
}

/** Your own number for one nutrient (from a doctor or a dietitian), or back to the reference. */
function OwnReference({ item, amount, onSaved }: { item: Item; amount: (v: number, unit: string) => string; onSaved: () => void }) {
  const { t, user, setUser } = useApp()
  const [v, setV] = useState<number | null>(item.own ? item.reference : null)
  async function save(value: number | null) {
    const next = { ...(user.settings.nutrientRefs ?? {}) }
    if (value) next[item.code] = value
    else delete next[item.code]
    try {
      const r = await api<{ user: User }>('/api/v1/me', { method: 'PATCH', body: { settings: { nutrientRefs: next } } })
      setUser(r.user)
      onSaved()
      toast(t('common.saved'))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  return (
    <div className="lrow">
      <span className="lrow-m">
        <span className="lrow-t">{item.limit ? t('nutr.ownLimit') : t('nutr.own')}</span>
        <span className="lrow-s">{t('nutr.ownHint', { ref: amount(item.standard, item.unit) })}</span>
      </span>
      <span className="flex items-center gap-2">
        <NumberInput className="field on2 !w-20 text-right" value={v} onChange={setV} placeholder={amount(item.standard, item.unit).split(' ')[0]} ariaLabel={item.limit ? t('nutr.ownLimit') : t('nutr.own')} />
        <span className="small dim">{item.unit}</span>
        {item.own && v === item.reference ? (
          <button className="btn sm" onClick={() => save(null)}>{t('nutr.ownReset')}</button>
        ) : (
          <button className="btn sm tinted" disabled={!v || v === item.reference} onClick={() => save(v)}>{t('common.save')}</button>
        )}
      </span>
    </div>
  )
}
