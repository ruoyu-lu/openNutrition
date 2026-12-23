'use client'
// One nutrient on its own page, opened from a row of the nutrients page for the period shown there
// (?from=&to=): how much you had against the reference, what the nutrient does, what too little or
// too much of it can lead to and which kinds of food bring it (lib/nutrients/info.zh.ts, in Chinese),
// where yours came from, the foods that did not say, your own target, and plain foods rich in it.
// A page rather than a row that opens in place: the text is long, and the list stays easy to scan.
import { useParams, useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { defaultMeal } from '@/components/AddSheet'
import { useApp } from '@/components/AppProvider'
import { FoodSheet, sheetFoodFromFood, type SheetFood } from '@/components/FoodSheet'
import { Bar, ErrorBox, Header, NumberInput, Section, Segmented, Skeleton, errorText, toast } from '@/components/ui'
import { api, useApi } from '@/lib/client/api'
import { localISO } from '@/lib/client/format'
import { foodName } from '@/lib/client/foodName'
import { STATUS_COLOR, type NutrientItem, type NutrientReport } from '@/lib/client/nutrients'
import type { Food, User } from '@/lib/client/types'
import { NUTRIENT_INFO_ZH } from '@/lib/nutrients/info.zh'
import type { MessageKey } from '@/i18n'

interface Sources {
  unit: string
  reference: number
  mine: { name: string; foodId: string | null; perPortion: number; times: number }[]
  catalogue: { id: string; name: string; names: Partial<Record<string, string>>; source: string; basisUnit: string; amount: number; energy: number }[]
}

const ISO = /^\d{4}-\d{2}-\d{2}$/

export default function NutrientPage() {
  const { t, fmt, user } = useApp()
  const { code } = useParams<{ code: string }>()
  const params = useSearchParams()
  const today = localISO()
  const to = ISO.test(params.get('to') ?? '') ? params.get('to')! : today
  const from = ISO.test(params.get('from') ?? '') && params.get('from')! <= to ? params.get('from')! : to
  const r = useApi<NutrientReport>(`/api/v1/analytics/nutrients?from=${from}&to=${to}`)
  const item = r.data?.items.find((i) => i.code === code)
  const name = t(`nutrient.${code}` as MessageKey)
  const info = user.locale.startsWith('zh') ? NUTRIENT_INFO_ZH[code] : undefined
  const amount = (v: number, unit: string) => `${fmt.num(v, v < 10 ? 1 : 0)} ${unit}`
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1
  const period = days === 1 ? `${fmt.date(from, { month: 'long', day: 'numeric', weekday: 'long' })}${from === today ? ` · ${t('common.today')}` : ''}` : t(days <= 7 ? 'nutr.week' : 'nutr.month')
  const [food, setFood] = useState<SheetFood | null>(null)

  async function openFood(id: string) {
    try {
      const f = await api<{ food: Food }>(`/api/v1/foods/${id}`)
      setFood(sheetFoodFromFood(f.food))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }

  return (
    <>
      <Header title={name} sub={period} back={{ label: t('tab.nutrients'), to: '/nutrients' }} />
      {r.error && <ErrorBox error={r.error} onRetry={r.reload} t={t} />}
      {!r.data && !r.error && <><Skeleton h={140} /><Skeleton h={200} /></>}
      {r.data && r.data.days === 0 && <p className="muted small px-1 mb-3">{t('nutr.noDays')}</p>}
      {item && r.data && r.data.days > 0 && <Amount item={item} fatTotal={r.data.fat?.total ?? 0} days={r.data.days} />}

      {info && (
        <>
          <Section title={t('nutr.info.role')}><p className="lrow !block nutr-text">{info.role}</p></Section>
          <Section title={t('nutr.info.low')}><p className="lrow !block nutr-text">{info.low}</p></Section>
          {info.high && <Section title={t('nutr.info.high')}><p className="lrow !block nutr-text">{info.high}</p></Section>}
          <Section title={t(item?.limit ? 'nutr.info.mostlyFrom' : 'nutr.info.foods')}>
            <div className="lrow !block"><div className="nutr-chips">{info.foods.map((f) => <span key={f}>{f}</span>)}</div></div>
          </Section>
        </>
      )}

      {item && item.sources.length > 0 && (
        <Section title={t('nutr.info.yours')}>
          {item.sources.map((s) => (
            <div key={s.name} className="lrow">
              <span className="lrow-m"><span className="lrow-t clamp2">{s.name}</span></span>
              <span className="lrow-v num muted">{fmt.pct(s.share * 100)}</span>
            </div>
          ))}
        </Section>
      )}

      {item && item.missingCount > 0 && (
        <Section title={t('nutr.info.noData')} footer={item.incomplete ? t('nutr.info.noDataLow') : t('nutr.info.noDataSmall')}>
          {item.missing.map((m) => (
            <div key={m.name} className="lrow">
              <span className="lrow-m"><span className="lrow-t clamp2">{m.name}</span></span>
              {m.times > 1 && <span className="lrow-v num muted">×{m.times}</span>}
            </div>
          ))}
          {item.missingCount > item.missing.length && <div className="lrow"><span className="lrow-s">…</span></div>}
        </Section>
      )}

      {item?.adjustable && (
        <Section>
          <OwnReference key={`${item.code}-${item.reference}`} item={item} amount={amount} onSaved={r.reload} />
        </Section>
      )}

      {item?.adjustable && !item.limit && <RichIn code={code} name={name} onOpen={(id) => void openFood(id)} />}

      {info && <p className="small dim px-1 mt-2 mb-6">{t('nutr.info.source', { source: info.source })} {t('nutr.disclaimer')}</p>}
      <FoodSheet open={!!food} onClose={() => setFood(null)} food={food} date={localISO()} meal={defaultMeal(user.settings.mealSlots)} sourceKind="search" />
    </>
  )
}

/** The amount for the period, its verdict and the bar against the reference. */
function Amount({ item: i, fatTotal, days }: { item: NutrientItem; fatTotal: number; days: number }) {
  const { t, fmt } = useApp()
  const amount = (v: number) => `${fmt.num(v, v < 10 ? 1 : 0)} ${i.unit}`
  const color = STATUS_COLOR[i.status]
  return (
    <section className="card nutr-hero">
      <div className="nutr-hero-v num">
        {i.avg <= 0 && i.incomplete ? '–' : `${i.incomplete ? '≥ ' : ''}${amount(i.avg)}`}
        {days > 1 && <small> {t('nutr.info.perDay')}</small>}
      </div>
      {i.status === 'none' ? (
        fatTotal > 0 && i.avg > 0 && <div className="nutr-hero-s" style={{ color }}>{t('nutr.ofFat', { pct: `${i.incomplete ? '≥' : ''}${fmt.pct((i.avg / fatTotal) * 100)}` })}</div>
      ) : (
        <div className="nutr-hero-s" style={{ color }}>
          {t(`nutr.status.${i.status}` as MessageKey)}
          {(i.avg > 0 || !i.incomplete) && i.status !== 'unsure' && i.pct !== null ? ` ${i.incomplete ? '≥' : ''}${fmt.pct(i.pct)}` : ''}
        </div>
      )}
      {i.reference !== null && <Bar value={i.avg} max={i.status === 'good' ? Math.max(i.reference, i.avg) : i.reference} color={color} label={t(`nutrient.${i.code}` as MessageKey)} />}
      <div className="nutr-hero-f">
        {i.reference !== null && <span>{i.limit ? t('nutr.limit', { ref: amount(i.reference) }) : t('nutr.ref', { ref: amount(i.reference) })}{i.own ? ` (${t('nutr.ownShort')})` : ''}</span>}
        {i.ul !== null && <span>{t('nutr.ul', { ul: amount(i.ul) })}</span>}
        {i.avgSupp > 0 && <span>{t('nutr.fromSupp', { v: amount(i.avgSupp) })}</span>}
        {i.incomplete && <span>{t('nutr.missing', { n: i.missingCount })}</span>}
      </div>
    </section>
  )
}

/** Your own number for one nutrient (from a doctor or a dietitian), or back to the reference. */
function OwnReference({ item, amount, onSaved }: { item: NutrientItem; amount: (v: number, unit: string) => string; onSaved: () => void }) {
  const { t, user, setUser } = useApp()
  const [v, setV] = useState<number | null>(item.own ? item.reference : null)
  async function save(value: number | null) {
    const next = { ...(user.settings.nutrientRefs ?? {}) } as Record<string, number>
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
        <span className="lrow-s">{t('nutr.ownHint', { ref: amount(item.standard ?? 0, item.unit) })}</span>
      </span>
      <span className="flex items-center gap-2">
        <NumberInput className="field on2 !w-20 text-right" value={v} onChange={setV} placeholder={amount(item.standard ?? 0, item.unit).split(' ')[0]} ariaLabel={item.limit ? t('nutr.ownLimit') : t('nutr.own')} />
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

/** Plain foods rich in it, per 100 g or per 100 kcal, and what your usual portions bring. Tap one to log it. */
function RichIn({ code, name, onOpen }: { code: string; name: string; onOpen: (id: string) => void }) {
  const { t, fmt, user } = useApp()
  const [per, setPer] = useState<'100g' | '100kcal'>('100g')
  const r = useApi<Sources>(`/api/v1/analytics/sources?nutrient=${encodeURIComponent(code)}&per=${per}&date=${localISO()}`)
  const amount = (v: number) => `${fmt.num(v, v < 10 ? 1 : 0)} ${r.data?.unit ?? ''}`
  const pct = (v: number) => (r.data ? Math.round((v / r.data.reference) * 100) : 0)
  if (!r.data) return null
  return (
    <>
      {r.data.mine.length > 0 && (
        <Section title={t('nutr.mine')}>
          {r.data.mine.map((m) => (
            <button key={m.foodId ?? m.name} className="lrow tap w-full text-left" disabled={!m.foodId} onClick={() => m.foodId && onOpen(m.foodId)}>
              <span className="lrow-m">
                <span className="lrow-t">{m.name}</span>
                <span className="lrow-s">{t('nutr.perPortion', { n: m.times })}</span>
              </span>
              <span className="lrow-v num">
                {amount(m.perPortion)}
                <span className="block small dim">{fmt.pct(pct(m.perPortion))}</span>
              </span>
            </button>
          ))}
        </Section>
      )}
      {r.data.catalogue.length > 0 && (
        <>
          <div className="seg-range mb-2">
            <Segmented value={per} onChange={setPer} options={[{ value: '100g', label: t('nutr.per100g') }, { value: '100kcal', label: t('nutr.per100kcal') }]} />
          </div>
          <Section title={t('nutr.richIn', { name })} footer={per === '100kcal' ? t('nutr.per100kcalFoot') : t('nutr.per100gFoot')}>
            {r.data.catalogue.map((f) => {
              const v = per === '100kcal' && f.energy ? (f.amount / f.energy) * 100 : f.amount
              return (
                <button key={f.id} className="lrow tap w-full text-left" onClick={() => onOpen(f.id)}>
                  <span className="lrow-m">
                    <span className="lrow-t">{foodName(f, user.locale)}</span>
                    <span className="lrow-s">{per === '100kcal' ? t('nutr.per100kcal') : f.basisUnit === 'ml' ? t('nutr.per100ml') : t('nutr.per100g')}</span>
                  </span>
                  <span className="lrow-v num">
                    {amount(v)}
                    <span className="block small dim">{fmt.pct(pct(v))}</span>
                  </span>
                </button>
              )
            })}
          </Section>
        </>
      )}
    </>
  )
}
