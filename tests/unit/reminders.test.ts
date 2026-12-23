import { describe, expect, it } from 'vitest'
import { dueDoses, isPushEndpoint, localNow } from '@/modules/push/service'

describe('local time', () => {
  it('reads local date and time in a time zone', () => {
    const d = new Date('2026-10-10T22:30:00Z')
    expect(localNow(d, 'Europe/Zurich')).toEqual({ date: '2026-10-11', minutes: 30 })
    expect(localNow(d, 'America/New_York')).toEqual({ date: '2026-10-10', minutes: 18 * 60 + 30 })
  })

  it('keeps the day before until the person\'s day start, the clock stays the clock', () => {
    const d = new Date('2026-10-10T23:30:00Z') // 01:30 in Zurich on the 11th
    expect(localNow(d, 'Europe/Zurich', 4)).toEqual({ date: '2026-10-10', minutes: 90 })
    expect(localNow(d, 'Europe/Zurich', 1)).toEqual({ date: '2026-10-11', minutes: 90 })
    expect(localNow(d, 'Europe/Zurich', 0)).toEqual({ date: '2026-10-11', minutes: 90 })
    // nonsense is ignored
    expect(localNow(d, 'Europe/Zurich', 12).date).toBe('2026-10-11')
  })
})

describe('push endpoints', () => {
  it('accepts the browsers push services over https and nothing else', () => {
    expect(isPushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true)
    expect(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true)
    expect(isPushEndpoint('https://web.push.apple.com/QAbc')).toBe(true)
    expect(isPushEndpoint('http://fcm.googleapis.com/x')).toBe(false)
    expect(isPushEndpoint('https://10.0.0.5/x')).toBe(false)
    expect(isPushEndpoint('https://evil.example/fcm.googleapis.com')).toBe(false)
  })
})

describe('supplement reminders', () => {
  const items = [
    { supplementId: 'a', name: 'Kreatin', doses: [{ time: '08:00', servings: 1, taken: false }, { time: '20:00', servings: 1, taken: false }] },
    { supplementId: 'b', name: 'Vitamin D', doses: [{ time: '08:00', servings: 2, taken: false }] },
    { supplementId: 'c', name: 'Omega 3', doses: [{ time: '08:00', servings: 1, taken: true }] },
  ]
  it('groups the open doses of one time into one reminder, only in the minutes after it', () => {
    expect(dueDoses(items, 8 * 60 + 3)).toEqual([['08:00', [{ supplementId: 'a', name: 'Kreatin', servings: 1, time: '08:00' }, { supplementId: 'b', name: 'Vitamin D', servings: 2, time: '08:00' }]]])
    expect(dueDoses(items, 7 * 60 + 59)).toEqual([])
    expect(dueDoses(items, 8 * 60 + 10)).toEqual([]) // past the window: no late nagging
  })
})
