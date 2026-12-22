'use client'
// The tab bar of the 2026 redesign, as the iOS 26 apps: a round "log food" button on its own at the
// left, in the tint colour, and the five tabs in a floating glass bar beside it. The button is the
// only "+" for food in the app: everything that logs food goes through the one sheet it opens.
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useSyncExternalStore } from 'react'
import Icon from './Icon'
import { useApp } from './AppProvider'
import { historyTracker, inModal, originTab, stepsToRoot, tabOf } from '@/lib/client/pageStack'
import { openRecord } from '@/lib/client/record'
import { addDays, localISO, PLAN_DAYS } from '@/lib/client/format'
import { useApi } from '@/lib/client/api'
import { ringColor, userRings, type RingValues } from '@/lib/client/rings'
import type { MessageKey } from '@/i18n'

/** At a computer's width (web.html): the tabs become a sidebar on the left, with today's numbers and
 *  Settings under them, and the round button becomes "Log food" at its top. */
export const WIDE = '(min-width: 1024px)'
const sub = (f: () => void) => {
  const m = window.matchMedia(WIDE)
  m.addEventListener('change', f)
  return () => m.removeEventListener('change', f)
}
export const useWide = () => useSyncExternalStore(sub, () => window.matchMedia(WIDE).matches, () => false)

function SideToday() {
  const { t, fmt, user } = useApp()
  const day = localISO()
  const r = useApi<{ days: (RingValues & { date: string })[] }>(`/api/v1/analytics/rings?from=${day}&to=${day}`)
  const d = r.data?.days[0]
  return (
    <div className="side-today" aria-label={t('tab.today')}>
      <div className="side-h">{t('tab.today')}</div>
      {userRings(user).map((c) => {
        const v = d?.values[c.metric]
        const g = d?.targets[c.metric]
        const show = (x: number) => (c.metric === 'energy' ? fmt.energyNum(x) : fmt.num(x, 0))
        return (
          <div key={c.metric} className="side-row">
            <span style={{ color: ringColor(c.color) }}>{c.metric === 'supplements' ? t('tab.supps') : c.metric === 'energy' ? t('insights.calories') : t(`nutrient.${c.metric}` as MessageKey)}</span>
            <span className="tabular-nums">{v === undefined ? '–' : show(v)}{g ? ` / ${show(g)}` : ''}</span>
          </div>
        )
      })}
    </div>
  )
}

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
      className={cur === href && !inModal(path) ? 'on' : ''}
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
  const wide = useWide()
  const modal = inModal(path)
  // on a phone Settings is a sheet over the app and covers the tab bar, as on the iPhone; at a
  // computer it is one more place in the sidebar
  if (modal && !wide) return null
  return (
    <div id="tabbar">
      {wide && <div className="side-brand">OpenNutri</div>}
      <button type="button" className="tab-fab glass" data-tour="tab-add" onClick={() => openRecord({ date: shownDay(path) })} aria-haspopup="dialog" aria-label={t('tab.record')}>
        <Icon name="plus" />
        {wide && <span>{t('side.log')}</span>}
      </button>
      <nav className="tab-pill glass" aria-label={t('a11y.mainNav')} data-tour="tab-pill">
        {tab('/', 'calendar', t('tab.calendar'), 'tab-today')}
        {tab('/nutrients', 'leaf', t('tab.nutrients'), 'tab-nutrients')}
        {tab('/stats', 'chart', t('tab.insights'), 'tab-stats')}
        {tab('/supplements', 'pill', t('tab.supps'), 'tab-supps')}
        {tab('/foods', 'utensils', t('tab.library'), 'tab-foods')}
      </nav>
      {wide && <SideToday />}
      {wide && (
        <Link href="/settings" className={modal ? 'side-set on' : 'side-set'} aria-current={path === '/settings' ? 'page' : undefined}>
          <Icon name="gear" />
          <span>{t('settings.title')}</span>
        </Link>
      )}
    </div>
  )
}
