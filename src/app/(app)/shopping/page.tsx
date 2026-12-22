// The old shopping list, reached from the old Today screen. The 2026 design has no such screen, so
// old links go to the calendar. (The list held no data of its own: it was worked out from the meals
// planned ahead, which are all still on the calendar.)
import { redirect } from 'next/navigation'

export default function OldShopping() {
  redirect('/')
}
