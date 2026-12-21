'use client'
// The Food library tab: browse and search the catalogue, own products and recipes. Logging from here
// goes to the meal of the hour (changeable in the sheet); "+" makes a new food of your own.
import Link from 'next/link'
import { useApp } from '@/components/AppProvider'
import { defaultMeal } from '@/components/AddSheet'
import { FoodBrowser } from '@/components/FoodBrowser'
import Icon from '@/components/Icon'
import { Header } from '@/components/ui'
import { localISO } from '@/lib/client/format'

export default function FoodsPage() {
  const { t, user } = useApp()
  return (
    <>
      <Header
        title={t('tab.library')}
        right={<Link href="/contribute" className="iconbtn !bg-acc-soft !text-acc-ink" aria-label={t('foods.addProduct')}><Icon name="plus" /></Link>}
      />
      <FoodBrowser mode="browse" date={localISO()} meal={defaultMeal(user.settings.mealSlots)} />
    </>
  )
}
