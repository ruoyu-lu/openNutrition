'use client'
// The Food library tab: browse and search the catalogue, own products and recipes. Logging from here
// goes to the meal of the hour (changeable in the sheet). The menu at the top makes something new:
// a recipe, a packaged food, a food by its barcode. It is a menu and not a "+", so it is never
// mistaken for the log button in the tab bar.
import Link from 'next/link'
import { useState } from 'react'
import { useApp } from '@/components/AppProvider'
import { defaultMeal } from '@/components/AddSheet'
import { FoodBrowser } from '@/components/FoodBrowser'
import Icon from '@/components/Icon'
import { CancelBar, Header, Sheet } from '@/components/ui'
import { localISO } from '@/lib/client/format'

export default function FoodsPage() {
  const { t, user } = useApp()
  const [menu, setMenu] = useState(false)
  const item = (href: string, icon: string, tint: string, label: string) => (
    <Link href={href} className="lrow tap" onClick={() => setMenu(false)}>
      <span className="lrow-i" style={{ '--tint': tint } as React.CSSProperties}><Icon name={icon} /></span>
      <span className="lrow-m"><span className="lrow-t">{label}</span></span>
      <span className="lrow-c"><Icon name="chevronRight" /></span>
    </Link>
  )
  return (
    <>
      <Header
        title={t('tab.library')}
        right={<button type="button" className="iconbtn" onClick={() => setMenu(true)} aria-haspopup="dialog" aria-label={t('foods.menu')}><Icon name="more" /></button>}
      />
      <FoodBrowser mode="browse" date={localISO()} meal={defaultMeal(user.settings.mealSlots)} />
      <Sheet open={menu} onClose={() => setMenu(false)} labelledBy="foods-menu-t" head={<CancelBar id="foods-menu-t" title={t('foods.menu')} onCancel={() => setMenu(false)} cancel={t('common.cancel')} />}>
        <section className="sect-b">
          {item('/recipes/new', 'book', 'var(--orange)', t('recipe.new'))}
          {item('/contribute', 'bag', 'var(--blue)', t('foods.addPackaged'))}
          {item('/scan', 'barcode', 'var(--teal)', t('foods.scanAdd'))}
        </section>
      </Sheet>
    </>
  )
}
