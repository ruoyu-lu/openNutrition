// Which cards Stats shows and in which order (Settings, Look & Today, Stats screen; #47).
// Stored per account in settings.stats = { order, hidden }; nothing stored means the default order below.
import { makeLayout } from './cardLayout'
import type { MessageKey } from '@/i18n'

/**
 * every block of Stats that can be moved, in the default order: first the two answers that steer a
 * diet, am I moving at the right pace (the weight and its trend) and how much do I eat on average,
 * then the detail (a lifter's review, Discord, Dec 2026). A saved order stays as it is. (The
 * drinks card went with the water tracking, Dec 2026: a saved layout that names it just drops it.)
 */
export const STATS_CARDS = ['weight', 'averages', 'calories', 'macros', 'links', 'tiles', 'heatmap', 'micros', 'supplements', 'patterns', 'measurements'] as const
export type StatsCard = (typeof STATS_CARDS)[number]
/** the cards that follow the period picker (7 days … a year): the picker sits right above the first of them */
export const STATS_RANGED: readonly StatsCard[] = ['calories', 'macros', 'averages', 'micros', 'supplements', 'weight']

const L = makeLayout<StatsCard>(STATS_CARDS)

export const statsOrder = L.order
export const statsHidden = L.hidden
export const statsVisible = L.visible
export const moveStatsCard = L.move
export const cleanStats = L.clean
export const isDefaultStats = L.isDefault

/** the existing heading of each Stats card, so the list says what the screen says */
export const STATS_NAME: Record<StatsCard, MessageKey> = {
  tiles: 'stats.custom.card.tiles',
  links: 'stats.custom.card.links',
  heatmap: 'insights.heatmap',
  calories: 'insights.calories',
  macros: 'insights.macros',
  averages: 'insights.weekly',
  micros: 'insights.micros',
  supplements: 'insights.supplements',
  patterns: 'pattern.title',
  weight: 'insights.weight',
  measurements: 'measure.title',
}

