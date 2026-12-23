import { describe, expect, it } from 'vitest'
import { DRI_CODES } from '@/lib/nutrients/dri'
import { NUTRIENT_INFO_ZH } from '@/lib/nutrients/info.zh'

// every row of the nutrients page has its own page with the text: the reference intakes and the fats' rows
const FAT_ROWS = ['saturated_fat', 'trans_fat', 'monounsaturated_fat', 'polyunsaturated_fat', 'omega3_ala', 'omega3_epa_dha', 'cholesterol']

describe('nutrient pages (Chinese text)', () => {
  it('has what it does, too little, the foods and a source for every nutrient on the page', () => {
    for (const code of [...DRI_CODES, ...FAT_ROWS]) {
      const i = NUTRIENT_INFO_ZH[code]
      expect(i, code).toBeDefined()
      expect(i.role.length, code).toBeGreaterThan(5)
      expect(i.low.length, code).toBeGreaterThan(5)
      expect(i.foods.length, code).toBeGreaterThan(2)
      expect(i.source.length, code).toBeGreaterThan(5)
    }
  })
})
