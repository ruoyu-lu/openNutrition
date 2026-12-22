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
  /** what the sheet held when it was left for the scanner or the camera: it comes back with it */
  resume?: unknown[]
  /** a food found on the way (a scanned barcode), added to the list */
  add?: unknown
  /** a number that changes with each request, so the same meal opened twice starts afresh */
  n: number
}

/** The sheet, set aside while the scanner or the photo screen is up (RecordSheet's own items). */
export interface Parked {
  date: string
  meal: string
  edit?: boolean
  items: unknown[]
}
let parked: Parked | null = null

/** The sheet leaves for a screen of its own (scan, photo) and is to come back to where it was. */
export function parkRecord(p: Parked) {
  parked = p
}

/** Whether a sheet with foods in its list is waiting for the scanner or the camera to come back. */
export const hasParked = () => !!parked?.items.length

/** The parked sheet is not coming back (its foods were logged another way). */
export function dropParked() {
  parked = null
}

/**
 * Back from the scanner or the camera: the same sheet, the same day, meal and list, plus what was
 * found. Without a parked sheet (the scanner opened from the home screen) a fresh one for `fallback`.
 */
export function resumeRecord(fallback: Omit<RecordRequest, 'n'>, add?: unknown) {
  const p = parked
  parked = null
  openRecord(p ? { date: p.date, meal: p.meal, edit: p.edit, resume: p.items, add } : { ...fallback, add })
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
