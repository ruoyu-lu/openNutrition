'use client'
import { notFound, redirect, useParams } from 'next/navigation'
import { useSyncExternalStore } from 'react'
import { useApp } from '@/components/AppProvider'
import { Header } from '@/components/ui'
import { backPath } from '@/lib/client/pageStack'
import type { MessageKey } from '@/i18n'
import { PAGES, SettingsPageBody, type PageId } from '../sections'

// a page of Settings opened straight from a tab ("Edit" on Stats, "Reminders" on a day): Back says
// where it goes, and goes there
const FROM: Record<string, MessageKey> = { '/': 'tab.calendar', '/nutrients': 'tab.nutrients', '/stats': 'tab.insights', '/supplements': 'tab.supps', '/foods': 'tab.library', '/day': 'common.back' }
const noop = () => () => {}

export default function SettingsSubPage() {
  const { t } = useApp()
  const { page } = useParams<{ page: string }>()
  const prev = useSyncExternalStore(noop, () => backPath(null), () => null)
  // the old "Today screen" page: the day's layout is fixed now
  if (page === 'today') redirect('/settings/look')
  // the old Drinks page: only fasting is left of it
  if (page === 'drinks') redirect('/settings/fasting')
  if (!(page in PAGES)) notFound()
  const id = page as PageId
  const up = 'parent' in PAGES[id] ? (PAGES[id] as { parent: string }).parent : null
  const parent = up && up in PAGES ? (up as PageId) : null
  const back = prev && prev in FROM ? { label: t(FROM[prev]), to: prev } : parent ? { label: t(PAGES[parent].title), to: `/settings/${parent}` } : { label: t('settings.title'), to: '/settings' }
  return (
    <div key={id}>
      <Header title={t(PAGES[id].title)} back={back} />
      <SettingsPageBody page={id} />
    </div>
  )
}
