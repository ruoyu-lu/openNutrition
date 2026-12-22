'use client'
// The tab bar of the 2026 redesign, as the iOS 26 apps: a round "log food" button on its own at the
// left, in the tint colour, and the five tabs in a floating glass bar beside it. The button is the
// only "+" for food in the app: everything that logs food goes through the one sheet it opens.
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import Icon from './Icon'
import { useApp } from './AppProvider'
import { tabOf } from '@/lib/client/pageStack'
import { openRecord } from '@/lib/client/record'

export function TabBar() {
  const { t } = useApp()
  const path = usePathname()
  // a screen without a tab of its own lights the one it is opened from (Settings under Calendar)
  const cur = tabOf(path)
  const tab = (href: string, icon: string, label: string, tour: string) => (
    // Tabs are peers, not levels: switching replaces the entry, so Back never walks through every
    // tab visited. The tab you are on takes you to the top of its page instead.
    <Link
      href={href}
      replace
      data-tour={tour}
      className={cur === href ? 'on' : ''}
      aria-current={path === href ? 'page' : undefined}
      onClick={(e) => {
        if (path !== href || window.location.search) return
        e.preventDefault()
        window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
      }}
    >
      <Icon name={icon} />
      <span>{label}</span>
    </Link>
  )
  return (
    <div id="tabbar">
      <button type="button" className="tab-fab glass" data-tour="tab-add" onClick={() => openRecord()} aria-haspopup="dialog" aria-label={t('tab.record')}>
        <Icon name="plus" />
      </button>
      <nav className="tab-pill glass" aria-label={t('a11y.mainNav')} data-tour="tab-pill">
        {tab('/', 'calendar', t('tab.calendar'), 'tab-today')}
        {tab('/nutrients', 'leaf', t('tab.nutrients'), 'tab-nutrients')}
        {tab('/stats', 'chart', t('tab.insights'), 'tab-stats')}
        {tab('/supplements', 'pill', t('tab.supps'), 'tab-supps')}
        {tab('/foods', 'utensils', t('tab.library'), 'tab-foods')}
      </nav>
    </div>
  )
}
