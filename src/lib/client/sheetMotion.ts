// Bottom sheets the iPhone way: they slide down as they close, the shade fading with them, however
// they close (Cancel, Done, a tap on the shade, Escape, a saved form, the parent screen going away),
// and Back (Android's back button or gesture, the browser's Back) closes the sheet on top instead
// of leaving the screen under it.
//
// Closing: React takes a sheet's nodes out the moment it closes. They are put back for one last
// slide (inert, out of reach of focus, taps and the edge swipe), before the next paint and scrolled
// as they were, and then removed for good.
//
// Back: an open sheet has a history entry of its own (the same address, `__sheet` in its state).
// Back pops it and the sheet closes. A sheet closed any other way (Cancel, Save, a step that goes to
// another screen) leaves its entry where it is: taking it off with a Back of our own would race the
// navigation that closed it. Back later steps over such an entry by itself, so it costs no press.

export const CLOSE_MS = 300
/** a sheet let go of after a drag: the time it takes to slide off or spring back (.sheet.settle) */
export const SETTLE_MS = 260
/** a sheet swiped away is off the screen already: it only has to go */
export const DRAGGED_CLOSE_MS = 120

const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** The last slide of a sheet that has just closed: `sheet` and its shade, already out of the page, scrolled to `y`. */
export function slideOut(sheet: HTMLElement | null, scrim: HTMLElement | null, y = 0) {
  if (typeof document === 'undefined' || !sheet || sheet.isConnected || reduced()) return
  const dragged = !!sheet.style.transform // swiped away: it is off the screen already
  for (const el of [scrim, sheet]) {
    if (!el) continue
    el.removeAttribute('role')
    el.removeAttribute('aria-modal')
    el.setAttribute('aria-hidden', 'true')
    el.setAttribute('inert', '')
    // swiped away, sheet and shade stay where the swipe left them (off the screen, faded out): a
    // node put back into the page plays its CSS animation again, and the sheet's is the slide up,
    // so it came back up the screen and the shade went dark again for a moment (Dec 2026)
    el.classList.add('closing', ...(dragged ? ['off'] : []))
    document.body.appendChild(el)
  }
  if (!dragged) sheet.classList.add('slide-down')
  // a node taken out of the page forgets how far it was scrolled
  if (y) sheet.scrollTop = y
  window.setTimeout(() => {
    sheet.remove()
    scrim?.remove()
  }, dragged ? DRAGGED_CLOSE_MS : CLOSE_MS)
}

/* ---------- Back closes the sheet on top ---------- */

type Entry = { id: string; close: () => void }
const open: Entry[] = []
// sheets just closed whose entry is about to go: a sheet mounted again at once (React runs effects
// twice in development) keeps its entry instead
const leaving = new Map<string, number>()
let listening = false

const stateId = (): string | null => {
  const s = window.history.state as { __sheet?: unknown } | null
  return typeof s?.__sheet === 'string' ? s.__sheet : null
}

// what waits for Back to land (a screen to open once the sheet's entry is gone)
let waiting: (() => void)[] = []
const settle = () => {
  const w = waiting
  waiting = []
  w.forEach((f) => f())
}

function onPop() {
  const here = stateId()
  // every sheet above the entry we landed on closes (normally just the top one)
  for (let i = open.length - 1; i >= 0; i--) {
    if (open[i].id === here) break
    const [e] = open.splice(i, 1)
    e.close()
  }
  // an entry whose sheet is gone (closed by Cancel or Save): step over it
  if (here && !open.some((e) => e.id === here)) return window.history.back()
  settle()
}

/**
 * Runs `fn` once a Back under way has landed on an entry of a screen (past sheet entries), or at
 * once-ish when there is no Back to wait for. For a screen to open from a sheet, or a sheet to come
 * back to a screen, without racing the history.
 */
export function whenSettled(fn: () => void, ms = 700) {
  let done = false
  const run = () => {
    if (done) return
    done = true
    fn()
  }
  waiting.push(run)
  window.setTimeout(() => {
    waiting = waiting.filter((f) => f !== run)
    run()
  }, ms)
}

/** Closes the sheet on top the way Back does, taking its entry off. False when it has none to take. */
export function backOutOfSheet(): boolean {
  if (typeof window === 'undefined') return false
  const here = stateId()
  if (!here || !open.some((e) => e.id === here)) return false
  window.history.back()
  return true
}

/** A sheet opened: give it an entry, so Back closes it. Returns what to call when it closes. */
export function sheetOpened(id: string, close: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  if (!listening) {
    window.addEventListener('popstate', onPop)
    listening = true
  }
  const entry = { id, close }
  open.push(entry)
  const again = leaving.get(id)
  if (again !== undefined) {
    window.clearTimeout(again)
    leaving.delete(id)
  } else {
    try {
      window.history.pushState({ ...(window.history.state ?? {}), __sheet: id }, '')
    } catch {
      // a sandboxed frame: Back just is not the way to close it
    }
  }
  return () => {
    const i = open.indexOf(entry)
    if (i < 0) return // closed by Back: its entry is gone already
    open.splice(i, 1)
    // closed another way: the entry stays, and Back steps over it (onPop)
    leaving.set(
      id,
      window.setTimeout(() => leaving.delete(id), 0),
    )
  }
}
