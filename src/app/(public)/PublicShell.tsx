'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import Icon from '@/components/Icon'
import { goBack } from '@/lib/client/format'
import { useSyncExternalStore, type ReactNode } from 'react'
import type { T } from '@/i18n'
import { useT } from '@/i18n/client'
import { Mark } from '@/components/Logo'
import { browserLocale } from '@/i18n/locales'
import { DocTitle } from '@/components/DocTitle'

/** The language of the person who was signed in on this device (Settings, General), else the browser's. */
const shownLocale = (): string => {
  try {
    const last = localStorage.getItem('on-locale')
    if (last) return last
  } catch {
    // private mode: the browser's language
  }
  return browserLocale()
}

export function useBrowserT(): T {
  // "About and data sources" opened from Settings speaks the app's language, not the phone's
  const locale = useSyncExternalStore(() => () => {}, shownLocale, () => 'en')
  // the same function for the same language, so effects that use it do not re-run every render;
  // English until the browser's language has arrived
  return useT(locale)
}

export function PublicShell({ title, children }: { title: string; children: ReactNode }) {
  const t = useBrowserT()
  const router = useRouter()
  return (
    <main className="app">
      <div className="flex items-center justify-between mt-3 mb-2">
        <button className="btn plain sm !px-0" onClick={() => goBack(router, '/')}><Icon name="chevronLeft" /> {t('common.back')}</button>
        <Link href="/" className="inline-flex items-center gap-2"><Mark size={28} /><span className="font-semibold">openNutrition</span></Link>
      </div>
      <header className="hdr"><div><h1>{title}</h1></div></header>
      <div className="vfade">{children}</div>
      <p className="small dim mt-8">{t('app.tagline')}</p>
      <DocTitle />
    </main>
  )
}
