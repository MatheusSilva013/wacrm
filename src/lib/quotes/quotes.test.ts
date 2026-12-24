import { describe, expect, it } from 'vitest'
import { isExpired, lineTotal, quoteTotals, type QuoteItem } from './quotes'

const item = (kind: QuoteItem['kind'], quantity: number, unit_price: number): QuoteItem => ({
  kind,
  name: 'x',
  description: '',
  quantity,
  unit_price,
})

describe('quoteTotals', () => {
  it('separates products from labor and applies the discount', () => {
    expect(
      quoteTotals([item('product', 1, 190), item('labor', 1, 170), item('labor', 1, 90)], 50),
    ).toEqual({ products: 190, labor: 260, total: 400 })
  })

  it('adds cents without floating-point drift', () => {
    expect(quoteTotals([item('labor', 3, 0.1), item('product', 1, 0.2)], 0).total).toBe(0.5)
    expect(lineTotal(item('labor', 1.5, 33.33))).toBe(50)
  })

  it('never goes below zero', () => {
    expect(quoteTotals([item('labor', 1, 10)], 25).total).toBe(0)
  })
})

it('expires only after the last day ended everywhere', () => {
  expect(isExpired(null)).toBe(false)
  expect(isExpired('2026-12-23', Date.parse('2026-12-24T02:00:00Z'))).toBe(false)
  expect(isExpired('2026-12-23', Date.parse('2026-12-24T12:00:00Z'))).toBe(true)
})
