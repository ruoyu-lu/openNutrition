'use client'
// The one "log food" sheet (components/RecordSheet.tsx) is opened from anywhere: the blue button in
// the tab bar, a meal on the calendar, a meal's "Log …" row. A tiny store holds what it was opened
// for, so the sheet itself lives once, in the app layout.
import { useSyncExternalStore } from 'react'

export interface RecordRequest {
  /** the day to log to; today when left out */
  date?: string
  /** the meal slot; the sheet picks the usual one for the time of day when left out */
  meal?: string
  /** edit that meal of that day: the sheet starts with what is in it and saves the changes */
  edit?: boolean
  /** a number that changes with each request, so the same meal opened twice starts afresh */
  n: number
}

let current: RecordRequest | null = null
let n = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((f) => f())

export function openRecord(req: Omit<RecordRequest, 'n'> = {}) {
  current = { ...req, n: ++n }
  emit()
}

export function closeRecord() {
  current = null
  emit()
}

const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => {
    listeners.delete(f)
  }
}

export function useRecordRequest(): RecordRequest | null {
  return useSyncExternalStore(subscribe, () => current, () => null)
}
