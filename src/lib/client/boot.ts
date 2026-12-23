// Takes the boot screen (lib/bootScreen.ts) away once the first real screen can draw, at once: it
// used to wait for the kiwi to finish building (900 ms) or for the end of a wave, which held every
// start of the app for most of a second after the screen was ready (Dec 2026: ready at 0.3 to 0.6 s,
// shown at 1.2 s). The fade covers a kiwi that is still building. While the on-phone app unpacks
// its catalogue (first start, can take half a minute) it stays, with a line saying what is happening.

const el = () => (typeof document === 'undefined' ? null : document.getElementById('boot'))

/** Fades the boot screen out and removes it. */
export function hideBoot(): void {
  const b = el()
  if (!b || b.dataset.leaving) return
  b.dataset.leaving = '1'
  b.classList.add('out')
  setTimeout(() => b.remove(), 260)
}

/** Keep the boot screen up past the usual time limit (the on-phone app's first start). */
export function holdBoot(text: string): void {
  const b = el()
  if (!b || b.dataset.leaving) return
  b.dataset.hold = '1'
  const p = document.getElementById('boot-text')
  if (p) p.textContent = text
}

export function bootIsHeld(): boolean {
  return !!el()?.dataset.hold
}
