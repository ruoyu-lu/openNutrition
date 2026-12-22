// Settings is a sheet: from the top of its first page a pull down closes it, as on the iPhone. The
// page follows the finger; let go past a third of the way (or with a flick) and it goes on down
// (components/PageStack.tsx carries on from where the finger left it), else it springs back.
const START_MAX = 6 // px of scroll at which a pull still counts as "at the top"

export function installPullDown(page: () => HTMLElement | null, close: () => void, under?: () => () => void): () => void {
  let y0 = 0
  let x0 = 0
  let t0 = 0
  let on = false
  let dy = 0
  let drop: (() => void) | null = null
  const unpeek = (ms = 0) => {
    const f = drop
    drop = null
    if (f) window.setTimeout(f, ms)
  }
  const reset = (el: HTMLElement | null) => {
    if (!el) return
    el.classList.remove('dragging')
    el.classList.add('settle')
    el.style.transform = ''
    window.setTimeout(() => el.classList.remove('settle'), 320)
  }
  const down = (e: TouchEvent) => {
    if (e.touches.length !== 1 || window.scrollY > START_MAX) return
    const target = e.target as HTMLElement | null
    // a field, a slider or a horizontal scroller keeps its own drag
    if (target?.closest('input, textarea, select, [role="slider"], .no-pull')) return
    y0 = e.touches[0].clientY
    x0 = e.touches[0].clientX
    t0 = performance.now()
    dy = 0
    on = true
  }
  const move = (e: TouchEvent) => {
    if (!on) return
    const d = e.touches[0].clientY - y0
    const dx = Math.abs(e.touches[0].clientX - x0)
    if (dy === 0 && (d <= 0 || dx > d)) {
      // up, or more sideways than down: not ours
      if (Math.abs(d) > 8 || dx > 8) on = false
      return
    }
    const el = page()
    if (!el) return
    dy = Math.max(0, d)
    if (!drop && under) drop = under()
    if (e.cancelable) e.preventDefault()
    el.classList.add('dragging')
    el.style.transform = `translateY(${dy}px)`
  }
  const up = () => {
    if (!on) return
    on = false
    const el = page()
    if (!dy) return unpeek()
    const fast = dy / Math.max(1, performance.now() - t0) > 0.6
    if (dy > window.innerHeight / 3 || (fast && dy > 60)) {
      document.documentElement.style.setProperty('--drag-y', `${dy}px`)
      window.setTimeout(() => document.documentElement.style.removeProperty('--drag-y'), 600)
      close()
      unpeek(500)
    } else {
      reset(el)
      unpeek(320)
    }
  }
  window.addEventListener('touchstart', down, { passive: true })
  window.addEventListener('touchmove', move, { passive: false })
  window.addEventListener('touchend', up)
  window.addEventListener('touchcancel', up)
  return () => {
    window.removeEventListener('touchstart', down)
    window.removeEventListener('touchmove', move)
    window.removeEventListener('touchend', up)
    window.removeEventListener('touchcancel', up)
  }
}
