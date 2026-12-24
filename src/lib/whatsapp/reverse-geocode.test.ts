import { afterEach, describe, expect, it, vi } from 'vitest'
import { reverseGeocode } from './reverse-geocode'

afterEach(() => vi.unstubAllGlobals())
const answer = (body: unknown, status = 200) => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('reverseGeocode', () => {
  it('builds a readable address, with or without the house number', async () => {
    const address = { road: 'Rua Azul', suburb: 'Centro', city: 'Bauru', state: 'São Paulo', postcode: '17010-000' }
    answer({ address })
    expect(await reverseGeocode(-22.3, -49)).toBe('Rua Azul - Centro - Bauru - São Paulo - 17010-000')
    answer({ address: { ...address, house_number: '12' } })
    expect(await reverseGeocode(-22.3, -49)).toContain('Rua Azul, 12 - Centro')
  })

  it('returns null when the lookup fails', async () => {
    answer({}, 500)
    expect(await reverseGeocode(-22.3, -49)).toBeNull()
    answer({ error: 'Unable to geocode' })
    expect(await reverseGeocode(0, 0)).toBeNull()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    expect(await reverseGeocode(-22.3, -49)).toBeNull()
  })

  it('sends nothing for coordinates that are not numbers', async () => {
    const fetchMock = answer({})
    expect(await reverseGeocode('x&q=1' as never, -49)).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
