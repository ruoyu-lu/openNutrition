'use client'
import { useEffect } from 'react'
import { IS_LOCAL } from '@/lib/client/local'

const WARM_AFTER_MS = 4000

export function RegisterSW() {
  useEffect(() => {
    // the on-phone app has its files in the app itself: nothing to cache, nothing to warm
    if (IS_LOCAL) return
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return
    let timer = 0
    navigator.serviceWorker
      .register('/sw.js')
      .then(() => navigator.serviceWorker.ready)
      // warm the main screens so the app opens offline on any tab (only once signed in). Not while
      // this screen is still loading: warming asks the server for a dozen screens and four API
      // answers, and they queued in front of the ones this screen was waiting for (one PGlite
      // process answers them one at a time). A few seconds later, when the browser is idle.
      .then((reg) => {
        if (location.pathname.startsWith('/login') || location.pathname.startsWith('/register')) return
        const warm = () => reg.active?.postMessage({ type: 'warm' })
        timer = window.setTimeout(() => (window.requestIdleCallback ? window.requestIdleCallback(warm, { timeout: 5000 }) : warm()), WARM_AFTER_MS)
      })
      .catch(() => {})
    return () => window.clearTimeout(timer)
  }, [])
  return null
}
