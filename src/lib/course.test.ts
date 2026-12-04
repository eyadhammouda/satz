import { describe, expect, it } from 'vitest'
import { coverageAt, type Coverage } from './course'

describe('share of spoken German understood', () => {
  const table: Coverage = [
    [0, 0.8],
    [100, 57.4],
    [200, 65.5],
  ]

  it('reads between the rows, so the first sentences count', () => {
    expect(coverageAt(table, 0)).toBe(1)
    expect(coverageAt(table, 55)).toBe(32)
    expect(coverageAt(table, 100)).toBe(57)
    expect(coverageAt(table, 150)).toBe(61)
  })

  it('stays at the last row past the end, and is unknown without a table', () => {
    expect(coverageAt(table, 5000)).toBe(66)
    expect(coverageAt([], 10)).toBeNull()
  })
})
