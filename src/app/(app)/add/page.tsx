'use client'
// The old full-screen "Add food" page. Food is logged in one place now, the log sheet over the
// calendar (components/RecordSheet.tsx); this address stays for the home-screen shortcut, the
// "log your meal" reminder and old links: it opens the sheet for that day and meal on the calendar.
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { addDays, homeHref, localISO, PLAN_DAYS } from '@/lib/client/format'
import { openRecord } from '@/lib/client/record'

export default function AddPage() {
  const router = useRouter()
  const params = useSearchParams()
  const done = useRef(false)
  useEffect(() => {
    if (done.current) return
    done.current = true
    const d = params.get('date')
    const date = d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= addDays(localISO(), PLAN_DAYS) ? d : undefined
    const meal = params.get('meal') ?? undefined
    router.replace(homeHref(date ?? localISO()))
    openRecord({ date, meal })
  }, [params, router])
  return null
}
