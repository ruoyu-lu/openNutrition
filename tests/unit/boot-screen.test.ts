// The boot screen (src/lib/bootScreen.ts) and when it may leave (src/lib/client/boot.ts).
import { describe, expect, it, vi } from 'vitest'
import { BOOT_CSS, BOOT_MARKUP } from '../../src/lib/bootScreen'
import { hideBoot } from '../../src/lib/client/boot'

describe('boot screen', () => {
  it('has the kiwi, twelve seeds and a line for text', () => {
    expect(BOOT_MARKUP).toContain('id="boot"')
    expect(BOOT_MARKUP).toContain('id="boot-text"')
    expect(BOOT_MARKUP.match(/class="s s\d+"/g)).toHaveLength(12)
    expect(BOOT_CSS).toContain('prefers-reduced-motion')
    expect(BOOT_CSS).toContain('.reduce-motion #boot')
  })

  it('leaves as soon as the screen can draw, without waiting for the kiwi', async () => {
    vi.useFakeTimers()
    const boot = { dataset: {} as Record<string, string>, classList: { add: vi.fn() }, remove: vi.fn() }
    vi.stubGlobal('document', { getElementById: (id: string) => (id === 'boot' ? boot : null) })
    try {
      hideBoot()
      expect(boot.classList.add).toHaveBeenCalledWith('out')
      expect(boot.remove).not.toHaveBeenCalled()
      vi.advanceTimersByTime(260)
      expect(boot.remove).toHaveBeenCalledOnce()
      hideBoot()
      expect(boot.classList.add).toHaveBeenCalledOnce()
    } finally {
      vi.unstubAllGlobals()
      vi.useRealTimers()
    }
  })
})
