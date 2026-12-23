'use client'
// Fat in three parts, so the healthy share is plain to see (the day page's nutrition facts and the
// fats on the nutrients page): unsaturated (mono + poly) in a light green, saturated and trans in a
// dark red, and a faint grey for what the foods did not break down (a food you added with only the
// total fat). The green and the red are far apart in lightness as well, and the legend names each
// part, so red-green colour blindness still reads it. Over the target, the bar spans the total and a
// tick marks the target.
import { useApp } from './AppProvider'

export function FatBar({ total, unsaturated, saturated, trans = 0, goal }: { total: number; unsaturated: number; saturated: number; trans?: number; goal?: number | null }) {
  const { t, fmt } = useApp()
  const rest = Math.max(0, total - unsaturated - saturated)
  const span = Math.max(total, goal ?? 0, unsaturated + saturated) || 1
  const g = (x: number) => fmt.num(Math.round(x))
  const parts = [
    { key: 'unsat', v: unsaturated, color: 'var(--fat-good)', label: t('day.fat.unsat') },
    { key: 'sat', v: saturated, color: 'var(--fat-bad)', label: t(trans > 0 ? 'day.fat.satTrans' : 'day.fat.saturated_fat') },
    { key: 'rest', v: rest, color: 'var(--fat-rest)', label: t('day.fat.rest') },
  ]
  return (
    <>
      <div className="bar fatbar goalbar" role="img" aria-label={`${t('nutrient.fat')}: ${parts.map((p) => `${p.label} ${g(p.v)} ${fmt.gramUnit}`).join(', ')}`}>
        {parts.map((p) => p.v > 0 && <i key={p.key} style={{ width: `${(p.v / span) * 100}%`, background: p.color }} />)}
        {goal && total > goal ? <b style={{ left: `${(goal / span) * 100}%` }} /> : null}
      </div>
      {total > 0 && (
        <div className="day-fact-s fat-legend num">
          {parts.filter((p) => p.v >= 0.5).map((p) => (
            <span key={p.key}><i style={{ background: p.color }} />{p.label} {g(p.v)} {fmt.gramUnit}</span>
          ))}
        </div>
      )}
    </>
  )
}
