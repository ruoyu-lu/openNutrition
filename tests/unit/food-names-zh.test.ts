import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { translator } from '@/i18n'
import { localName } from '@/i18n/locales'
import { servingLabel, unitName, unitOptions } from '@/components/units'
import { zhPortion } from '@/components/units.zh'
import { catLabel } from '@/lib/client/categories'
import { CAT_ZH, categoryZh } from '@/lib/client/categories.zh'
import { foodName } from '@/lib/client/foodName'
import type { Serving } from '@/lib/nutrients/calc'
import { loadTranslations, translateFood, translatePortion } from '@/modules/foods/translations'

const zh = translator('zh-Hans')

function tables() {
  const dir = mkdtempSync(path.join(tmpdir(), 'names-'))
  writeFileSync(path.join(dir, 'zh-Hans.tsv'), '# comment\nusda\t2646170\tChicken, breast, boneless, skinless, raw\t鸡胸肉，去骨去皮，生\nswiss\tg123\t\t苹果，生\n')
  writeFileSync(path.join(dir, 'portions.zh-Hans.tsv'), 'cup, chopped\t杯（切碎）\nreference serving\t参考份量\nquantity not specified\t未注明份量\n')
  return loadTranslations('zh-Hans', dir)
}

describe('catalogue names in Chinese', () => {
  it('finds a food by source and id, and a USDA food also by its English name (new FNDDS ids)', () => {
    const t = tables()
    const f: { source: string; sourceId: string; name: string; names: Partial<Record<string, string>>; servings: Serving[] } = { source: 'usda', sourceId: '1', name: 'Chicken, breast, boneless, skinless, raw', names: {}, servings: [] }
    expect(translateFood(f, t).names['zh-Hans']).toBe('鸡胸肉，去骨去皮，生')
    expect(translateFood({ ...f, source: 'swiss', sourceId: 'g123', name: 'Apfel, roh' }, t).names['zh-Hans']).toBe('苹果，生')
    expect(translateFood({ ...f, source: 'off', name: 'Chicken, breast, boneless, skinless, raw' }, t)).toEqual({ ...f, source: 'off' })
  })
  it('keeps a name the source already has in that language', () => {
    const t = tables()
    const f = { source: 'usda', sourceId: '2646170', name: 'x', names: { 'zh-Hans': '自己的名字' } }
    expect(translateFood(f, t).names['zh-Hans']).toBe('自己的名字')
  })
  it('translates portion labels after their number, and whole labels', () => {
    const t = tables()
    expect(translatePortion('1 cup, chopped', t)).toBe('1 杯（切碎）')
    expect(translatePortion('0.5 Cup, Chopped', t)).toBe('0.5 杯（切碎）')
    expect(translatePortion('1 1/2 cup, chopped', t)).toBe('1 1/2 杯（切碎）')
    expect(translatePortion('Quantity not specified', t)).toBe('未注明份量')
    expect(translatePortion('1 slice', t)).toBeUndefined()
    const f = translateFood({ source: 'usda', sourceId: '9', name: 'y', servings: [{ id: 'p1', label: '1 reference serving', quantity: 100, unit: 'g' }] as Serving[] }, t)
    expect(f.servings[0].names?.['zh-Hans']).toBe('1 参考份量')
  })
  it('shows the Chinese name and portion, and the original elsewhere', () => {
    const f = { name: 'Chicken, breast, boneless, skinless, raw', source: 'usda', names: { 'zh-Hans': '鸡胸肉，去骨去皮，生' } }
    expect(foodName(f, 'zh-Hans')).toBe('鸡胸肉，去骨去皮，生')
    expect(foodName(f, 'zh-Hant')).toBe('鸡胸肉，去骨去皮，生')
    expect(foodName(f, 'en')).toBe('Chicken, breast, boneless, skinless, raw')
    expect(localName({ 'zh-TW': '雞胸肉', 'zh-Hans': '鸡胸肉' }, 'zh-Hant')).toBe('雞胸肉')
    const s = { label: '1 cup, chopped', names: { 'zh-Hans': '1 杯（切碎）' } }
    expect(servingLabel(s, zh)).toBe('1 杯（切碎）')
    expect(servingLabel(s, translator('en'))).toBe('1 cup, chopped')
    const opts = unitOptions({ basisUnit: 'g', nutrients: {}, density: 1, servings: [{ id: 'p1', label: '1 cup, chopped', quantity: 91, unit: 'g', names: { 'zh-Hans': '1 杯（切碎）' } }] }, zh, false)
    expect(opts.map((o) => o.label)).toEqual(['g', 'kg', '盎司', 'ml', 'L', '杯', '汤匙', '茶匙', '液量盎司', '1 杯（切碎）（91 g）'])
    expect(unitName('fl_oz', zh)).toBe('液量盎司')
  })
})

describe('zhPortion: portion words without a stored translation', () => {
  it('translates the words it knows', () => {
    expect(zhPortion('1 cup, chopped')).toBe('1 杯，切碎')
    expect(zhPortion('2 softgels')).toBe('2 粒软胶囊')
    expect(zhPortion('1 tablet')).toBe('1 片')
    expect(zhPortion('1 scoop (30 g)')).toBe('1 勺（30 g）')
    expect(zhPortion('1 package (10 oz)')).toBe('1 包（10 盎司）')
    expect(zhPortion('serving')).toBe('份')
    expect(zhPortion('1 fl oz')).toBe('1 液量盎司')
  })
  it('leaves a label it only half understands as it was', () => {
    expect(zhPortion('1 roast cooked')).toBe('1 roast cooked')
    expect(zhPortion('Packung')).toBe('Packung')
    expect(zhPortion('1 杯')).toBe('1 杯')
  })
})

describe('categories in Chinese', () => {
  it('names USDA groups without a key in every language, and leaves others alone in other languages', () => {
    expect(catLabel(zh, 'Breakfast Cereals')).toBe('早餐谷物')
    expect(catLabel(zh, 'Vegetables and Vegetable Products')).toBe('蔬菜')
    expect(catLabel(translator('en'), 'Breakfast Cereals')).toBe('Breakfast Cereals')
    for (const v of Object.values(CAT_ZH)) expect(v).toMatch(/\p{Script=Han}/u)
    expect(catLabel(zh, 'Gemüse/Gemüse frisch')).toBe('蔬菜/新鲜蔬菜')
    expect(categoryZh('Gerichte/Sonstige salzige/rezente Gerichte')).toBe('菜肴/其他咸味菜肴')
    expect(categoryZh('Früchte/Fruchtsäfte;Alkoholfreie Getränke/Frucht- und Gemüsesäfte')).toBe('水果/果汁；无酒精饮品/果蔬汁')
    expect(categoryZh('Unbekannt/Etwas')).toBeUndefined()
  })
})
