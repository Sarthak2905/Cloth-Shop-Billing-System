import { describe, expect, it } from 'vitest'
import {
  lineTotalPaise,
  quantityToStored,
  storedToQuantity,
} from './purchaseUtils'

describe('purchaseUtils', () => {
  it('turns typed quantities into stored units', () => {
    expect(quantityToStored('piece', '12')).toBe(12)
    expect(quantityToStored('piece', '1.5')).toBeNull()
    expect(quantityToStored('piece', '0')).toBeNull()
    expect(quantityToStored('piece', 'abc')).toBeNull()
    expect(quantityToStored('meter', '2.5')).toBe(250)
    expect(quantityToStored('meter', '')).toBeNull()
  })
  it('shows stored units and prices a line like the server', () => {
    expect(storedToQuantity('meter', 250)).toBe('2.5 m')
    expect(storedToQuantity('piece', 7)).toBe('7')
    expect(lineTotalPaise('piece', 32000, 20)).toBe(640000)
    expect(lineTotalPaise('meter', 40000, 250)).toBe(100000)
  })
})
