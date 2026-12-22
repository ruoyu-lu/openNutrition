// The old calendar (week, month, year). The calendar is the home screen now: this address stays for
// old links and goes there, with the day it named still chosen.
import { redirect } from 'next/navigation'

export default async function OldCalendar({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams
  const d = typeof q.sel === 'string' ? q.sel : typeof q.d === 'string' ? q.d : ''
  redirect(/^\d{4}-\d{2}-\d{2}$/.test(d) ? `/?d=${d}` : '/')
}
