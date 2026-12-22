'use client'
// The tab bar of the 2026 redesign, as the iOS 26 apps: a round "log food" button on its own at the
// left, in the tint colour, and the five tabs in a floating glass bar beside it. The button is the
// only "+" for food in the app: everything that logs food goes through the one sheet it opens.
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import Icon from './Icon'
import { useApp } from './AppProvider'
import { historyTracker, inModal, originTab, stepsToRoot, tabOf } from '@/lib/client/pageStack'
import { openRecord } from '@/lib/client/record'
import { addDays, localISO, PLAN_DAYS } from '@/lib/client/format'

/** The day on screen in the calendar tab (the calendar's chosen day, or the day opened from it): the
 *  log button logs to it there, as in the design. Elsewhere it logs to today. */
function shownDay(path: string): string | undefined {
  const q = new URLSearchParams(window.location.search)
  const d = path === '/' ? q.get('d') : path === '/day' ? q.get('date') : null
  return d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= addDays(localISO(), PLAN_DAYS) ? d : undefined
}

export function TabBar() {
  const { t } = useApp()
  const path = usePathname()
  // a screen without a tab of its own lights the one it was opened from (Settings from Stats: Stats)
  const from = originTab()
  const cur = tabOf(path, from)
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
        // deeper in the tab you are in (a day, a settings page): back to its top as it was left,
        // with the same slide as Back, rather than a new entry on top
        const t = historyTracker()
        const steps = cur === href && path !== href && t ? stepsToRoot(t.idx(), t.pathAt, href, from) : 0
        if (steps > 0) {
          e.preventDefault()
          window.history.go(-steps)
          return
        }
        if (path !== href || window.location.search) return
        e.preventDefault()
        window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
      }}
    >
      <Icon name={icon} />
      <span>{label}</span>
    </Link>
  )
  // Settings is a sheet over the app: it covers the tab bar, as on the iPhone
  if (inModal(path)) return null
  return (
    <div id="tabbar">
      <button type="button" className="tab-fab glass" data-tour="tab-add" onClick={() => openRecord({ date: shownDay(path) })} aria-haspopup="dialog" aria-label={t('tab.record')}>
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
