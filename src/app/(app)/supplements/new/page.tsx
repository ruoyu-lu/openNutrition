'use client'
// Enter a supplement from its label. The user says what each amount means: the nutrient
// itself, the weight of a chemical form, or another ingredient. Compound weights are turned
// into elemental amounts only for exactly defined forms (server side, marked "calculated").
import { uuid } from '@/lib/client/uuid'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useApp } from '@/components/AppProvider'
import Icon from '@/components/Icon'
import { Header, NumberInput, toast, errorText } from '@/components/ui'
import { api, invalidate, useApi } from '@/lib/client/api'
import { NUTRIENTS, NUTRIENT_BY_CODE, type NutrientCode } from '@/lib/nutrients/registry'
import { kcalToKj, kjToKcal } from '@/lib/nutrients/units'
import { displayOrder } from '@/components/NutrientRows'
import { elementalFromCompoundPreview } from '@/components/compoundPreview'
import type { MessageKey } from '@/i18n'
import type { Supplement } from '@/lib/client/types'

interface IngRow {
  key: string
  name: string
  amount: number | null
  unit: string
  amountBasis: 'nutrient' | 'compound' | 'ingredient'
  nutrientCode: string
  compoundId: string
}
interface Compound {
  id: string
  name: string
  formula: string
  nutrient: string
  fraction: number
}

const CATS = ['creatine', 'protein', 'preworkout', 'electrolyte', 'vitamin', 'mineral', 'multivitamin', 'omega3', 'other'] as const
const FORMS = ['powder', 'capsule', 'tablet', 'softgel', 'liquid', 'gummy', 'other'] as const
const UNITS = ['g', 'mg', 'µg', 'IU', 'kcal']

const round = (v: number) => Math.round(v * 1000) / 1000
const blank = (): IngRow => ({ key: uuid(), name: '', amount: null, unit: 'mg', amountBasis: 'ingredient', nutrientCode: '', compoundId: '' })

// The nutrition table, like a food label: per serving, each nutrient in its own unit. Every value
// is sent as a declared nutrient row, so a dose adds exactly these numbers (times its servings).
const MAIN: NutrientCode[] = ['energy', 'protein', 'carbohydrate', 'sugars', 'fat', 'saturated_fat', 'fibre', 'sodium']
const MORE: NutrientCode[] = displayOrder(NUTRIENTS.map((n) => n.code as NutrientCode).filter((c) => !MAIN.includes(c) && c !== 'water' && c !== 'alcohol'))
const GRID = new Set<NutrientCode>([...MAIN, ...MORE])
const INDENTED = new Set<NutrientCode>(['sugars', 'saturated_fat', 'fibre', 'starch', 'monounsaturated_fat', 'polyunsaturated_fat', 'trans_fat', 'omega3_ala', 'omega3_epa', 'omega3_dha'])

export default function NewSupplementPage() {
  const { t, fmt, user } = useApp()
  const router = useRouter()
  const compounds = useApi<{ items: Compound[] }>('/api/v1/supplements/compounds')
  // ?edit=<id>: the same form, filled with one of your own supplements (#16)
  const editId = useSearchParams().get('edit')
  const existing = useApi<{ supplement: Supplement }>(editId ? `/api/v1/supplements/${editId}` : null)
  const [filled, setFilled] = useState(false)
  const [brand, setBrand] = useState('')
  const [name, setName] = useState('')
  const [category, setCategory] = useState<(typeof CATS)[number]>('other')
  const [form, setForm] = useState<(typeof FORMS)[number]>('capsule')
  const [servingQty, setServingQty] = useState<number | null>(1)
  // the words for a serving in the person's language ("粒", "Kapsel"): typed in as they read
  const unitWords = t('supp.unitList').split(',')
  const [servingUnit, setServingUnit] = useState(unitWords[0])
  const [servingWeight, setServingWeight] = useState<number | null>(null)
  const [barcode, setBarcode] = useState('')
  const [ings, setIngs] = useState<IngRow[]>([])
  // the nutrition table as typed: canonical units, but energy in the person's own unit (kcal or kJ)
  const [grid, setGrid] = useState<Partial<Record<NutrientCode, number>>>({})
  const kj = user.energyUnit === 'kj'
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const e = existing.data?.supplement
    if (!e || filled || !compounds.data) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the form is filled once, after both loads
    setFilled(true)
    setBrand(e.brand ?? '')
    setName(e.name)
    if ((CATS as readonly string[]).includes(e.category)) setCategory(e.category as (typeof CATS)[number])
    if ((FORMS as readonly string[]).includes(e.form)) setForm(e.form as (typeof FORMS)[number])
    setServingQty(e.servingQuantity)
    setServingUnit(e.servingUnit)
    setServingWeight(e.servingWeightG)
    setBarcode(e.barcode ?? '')
    // a declared amount of one nutrient goes in the table; anything else (a compound weight,
    // an IU value, a second row for the same nutrient, a herb) stays a row of its own
    const table: Partial<Record<NutrientCode, number>> = {}
    const rest = e.ingredients.filter((i) => {
      const code = i.nutrientCode as NutrientCode | null
      if (i.amountBasis !== 'nutrient' || !code || !GRID.has(code) || i.elementalAmount === null || i.elementalSource !== 'declared' || table[code] !== undefined) return true
      if (e.ingredients.filter((x) => x.nutrientCode === code).length > 1) return true
      table[code] = code === 'energy' && kj ? Math.round(kcalToKj(i.elementalAmount)) : i.elementalAmount
      return false
    })
    setGrid(table)
    setIngs(
      rest.length
        ? rest.map((i) => ({
            key: uuid(),
            name: i.name,
            amount: i.amount,
            unit: i.unit ?? 'mg',
            amountBasis: i.amountBasis,
            nutrientCode: i.amountBasis === 'nutrient' ? (i.nutrientCode ?? '') : '',
            // the server keeps a chemical form by its name
            compoundId: i.amountBasis === 'compound' ? (compounds.data?.items.find((c) => c.name === i.form)?.id ?? '') : '',
          }))
        : [],
    )
  }, [existing.data, compounds.data, filled, kj])

  async function remove() {
    if (!editId || !window.confirm(t('common.confirmDelete'))) return
    setBusy(true)
    try {
      await api(`/api/v1/supplements/${editId}`, { method: 'DELETE' })
      invalidate('/api/v1/supplements')
      invalidate('/api/v1/stack')
      toast(t('common.deleted'))
      router.replace('/supplements')
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }

  const set = (key: string, patch: Partial<IngRow>) => setIngs((s) => s.map((x) => (x.key === key ? { ...x, ...patch } : x)))

  async function save() {
    setBusy(true)
    try {
      const r = await api<{ supplement: { id: string } }>(editId ? `/api/v1/supplements/${editId}` : '/api/v1/supplements', {
        method: editId ? 'PUT' : 'POST',
        body: {
          brand: brand.trim() || null,
          name: name.trim(),
          category,
          form,
          servingQuantity: servingQty,
          servingUnit: servingUnit.trim() || 'serving',
          servingWeightG: servingWeight,
          barcode: barcode.trim() || null,
          ingredients: [
            ...[...MAIN, ...MORE]
              .filter((c) => grid[c] !== undefined)
              .map((c) => ({ name: t(`nutrient.${c}` as MessageKey), amount: round(c === 'energy' && kj ? kjToKcal(grid[c]!) : grid[c]!), unit: NUTRIENT_BY_CODE[c].unit, amountBasis: 'nutrient' as const, nutrientCode: c, compoundId: null })),
            ...ings
              .filter((i) => i.name.trim())
              .map((i) => ({
                name: i.name.trim(),
                amount: i.amount,
                unit: i.amount === null ? null : i.unit,
                amountBasis: i.amountBasis,
                nutrientCode: i.amountBasis === 'nutrient' && i.nutrientCode ? i.nutrientCode : null,
                compoundId: i.amountBasis === 'compound' && i.compoundId ? i.compoundId : null,
              })),
          ],
        },
      })
      invalidate('/api/v1/supplements')
      invalidate('/api/v1/stack')
      toast(t('common.saved'))
      router.replace(`/supplements?product=${r.supplement.id}`)
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }

  // one line of the table: the nutrient, and its amount per serving in its unit
  // (a function, not a component: a component made here would be new on every render and lose the focus)
  const gridRow = (code: NutrientCode) => {
    const v = grid[code]
    const shown = v === undefined ? null : v
    const unit = code === 'energy' ? fmt.energyUnit : NUTRIENT_BY_CODE[code].unit === 'g' ? fmt.gramUnit : NUTRIENT_BY_CODE[code].unit
    const label = t(`nutrient.${code}` as MessageKey)
    return (
      <div key={code} className="flex items-center justify-between gap-3 py-1.5 hair">
        <label htmlFor={'n-' + code} className={'text-[0.9375rem] min-w-0' + (INDENTED.has(code) ? ' ps-3 muted' : '')}>{label}</label>
        <span className="flex items-center gap-2 flex-none">
          <NumberInput
            id={'n-' + code}
            className="field on2 !w-[96px] text-end"
            value={shown}
            onChange={(x) => setGrid((g) => {
              const n = { ...g }
              if (x === null) delete n[code]
              else n[code] = x
              return n
            })}
            placeholder="–"
            ariaLabel={label}
          />
          <span className="small muted w-[3.25rem]">{unit}</span>
        </span>
      </div>
    )
  }

  return (
    <>
      <Header title={editId ? t('supp.editOwn') : t('supp.addOwn')} back={{ label: t('common.back'), to: '/supplements' }} />
      <div className="banner info"><Icon name="info" /><span>{t('supp.labelNote')}</span></div>
      <div className="card">
        <div className="form-grid">
          <div>
            <label className="lbl" htmlFor="s-brand">{t('common.brand')}</label>
            <input id="s-brand" className="field on2" value={brand} onChange={(e) => setBrand(e.target.value)} />
          </div>
          <div>
            <label className="lbl" htmlFor="s-name">{t('common.name')}</label>
            <input id="s-name" className="field on2" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="lbl" htmlFor="s-cat">{t('supp.category')}</label>
            <select id="s-cat" className="field on2" value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
              {CATS.map((c) => <option key={c} value={c}>{t(`supp.cat.${c}` as MessageKey)}</option>)}
            </select>
          </div>
          <div>
            <label className="lbl" htmlFor="s-form">{t('supp.form')}</label>
            <select id="s-form" className="field on2" value={form} onChange={(e) => setForm(e.target.value as typeof form)}>
              {FORMS.map((c) => <option key={c} value={c}>{t(`supp.form.${c}` as MessageKey)}</option>)}
            </select>
          </div>
          <div>
            <label className="lbl" htmlFor="s-sq">{t('supp.servingSize')}</label>
            <NumberInput id="s-sq" className="field on2" value={servingQty} onChange={setServingQty} />
          </div>
          <div>
            <label className="lbl" htmlFor="s-su">{t('supp.servingUnit')}</label>
            <input id="s-su" className="field on2" value={servingUnit} onChange={(e) => setServingUnit(e.target.value)} list="serving-units" />
            <datalist id="serving-units">{unitWords.map((u) => <option key={u} value={u} />)}</datalist>
          </div>
          <div>
            <label className="lbl" htmlFor="s-sw">{t('supp.servingWeight')}</label>
            <NumberInput id="s-sw" className="field on2" value={servingWeight} onChange={setServingWeight} placeholder={t('common.optional')} />
          </div>
          <div>
            <label className="lbl" htmlFor="s-bc">{t('supp.barcode')}</label>
            <input id="s-bc" className="field on2" inputMode="numeric" value={barcode} onChange={(e) => setBarcode(e.target.value.replace(/[^\d]/g, ''))} placeholder={t('common.optional')} />
          </div>
        </div>
      </div>

      <div className="sec-t"><span>{t('supp.nutritionPerServing')}</span></div>
      <p className="small muted px-1 mb-2">{t('supp.nutritionHint')}</p>
      <div className="card">
        {MAIN.map(gridRow)}
      </div>
      <details className="fold" open={MORE.some((c) => grid[c] !== undefined)}>
        <summary>{t('supp.moreNutrients')}</summary>
        <div className="card mt-2">
          {MORE.map(gridRow)}
        </div>
      </details>

      <div className="sec-t"><span>{t('supp.otherIngredients')}</span></div>
      <p className="small muted px-1 mb-2">{t('supp.otherIngredientsHint')}</p>
      {ings.map((i) => {
        const compound = compounds.data?.items.find((c) => c.id === i.compoundId)
        const preview = i.amountBasis === 'compound' && compound && i.amount !== null ? elementalFromCompoundPreview(i.amount, i.unit, compound.fraction) : null
        return (
          <div key={i.key} className="card">
            <div className="flex gap-2 mb-2">
              <input className="field on2 flex-1" value={i.name} onChange={(e) => set(i.key, { name: e.target.value })} placeholder={t('supp.ingredientName')} aria-label={t('supp.ingredientName')} />
              <button className="iconbtn self-center" onClick={() => setIngs((s) => s.filter((x) => x.key !== i.key))} aria-label={t('common.delete')}><Icon name="trash" /></button>
            </div>
            <div className="flex gap-2 mb-2">
              <NumberInput className="field on2" value={i.amount} onChange={(v) => set(i.key, { amount: v })} ariaLabel={t('food.amount')} placeholder={t('food.amount')} />
              <select className="field on2" value={i.unit} onChange={(e) => set(i.key, { unit: e.target.value })} aria-label={t('food.unit')}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select>
            </div>
            <label className="lbl" htmlFor={'b-' + i.key}>{t('supp.basis')}</label>
            <select id={'b-' + i.key} className="field on2 mb-2" value={i.amountBasis} onChange={(e) => set(i.key, { amountBasis: e.target.value as IngRow['amountBasis'] })}>
              <option value="nutrient">{t('supp.basis.nutrient')}</option>
              <option value="compound">{t('supp.basis.compound')}</option>
              <option value="ingredient">{t('supp.basis.ingredient')}</option>
            </select>
            {i.amountBasis === 'nutrient' && (
              <select className="field on2" value={i.nutrientCode} onChange={(e) => set(i.key, { nutrientCode: e.target.value })} aria-label={t('supp.nutrient')}>
                <option value="">{t('supp.nutrient')}…</option>
                {NUTRIENTS.filter((n) => n.code !== 'water').map((n) => <option key={n.code} value={n.code}>{t(`nutrient.${n.code}` as MessageKey)} ({n.unit})</option>)}
              </select>
            )}
            {i.amountBasis === 'compound' && (
              <>
                <select className="field on2" value={i.compoundId} onChange={(e) => set(i.key, { compoundId: e.target.value })} aria-label={t('supp.chemicalForm')}>
                  <option value="">{t('supp.formUnknown')}</option>
                  {compounds.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.formula}</option>)}
                </select>
                {preview !== null && compound && (
                  <p className="small est mt-2">≈ {fmt.num(preview.value)} {preview.unit} {t(`nutrient.${compound.nutrient}` as MessageKey)} {t('supp.elemental')} · {t('supp.calculatedFrom', { formula: compound.formula })}</p>
                )}
                {!compound && <p className="small miss mt-2">{t('supp.noElemental')}</p>}
              </>
            )}
          </div>
        )
      })}
      <button className="btn plain mb-3" onClick={() => setIngs((s) => [...s, blank()])}><Icon name="plusCircle" /> {t('supp.addIngredient')}</button>
      <p className="small muted mb-3">{t('supp.noMedical')}</p>
      <button className="btn primary" onClick={save} disabled={busy || !name.trim() || !servingQty || (!!editId && !filled)}>{t('common.save')}</button>
      {editId && <button className="btn danger mt-2" onClick={remove} disabled={busy || !filled}><Icon name="trash" /> {t('common.delete')}</button>}
    </>
  )
}
