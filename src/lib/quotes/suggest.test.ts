import { describe, expect, it } from 'vitest'
import { matchPrices, parseSuggestion } from './suggest'

const prices = [
  { id: 'a', name: 'Higienização de sofá 2 lugares' },
  { id: 'b', name: 'Higienização de sofá 3 lugares' },
  { id: 'c', name: 'Higienização de colchão casal' },
  { id: 'd', name: 'Impermeabilização' },
]
const ids = (text: string) => matchPrices(prices, text).map((p) => p.id)

describe('matchPrices', () => {
  it('ignores accents and plurals', () => {
    expect(ids('Oi, vocês limpam colchoes?')).toEqual(['c'])
    expect(ids('quanto fica os SOFAS')).toEqual(['a', 'b'])
  })

  it('uses the number to break a tie, never alone', () => {
    expect(ids('sofá de 3 lugares')).toEqual(['b'])
    expect(ids('moro no apartamento 3')).toEqual([])
  })

  it('finds every service in the same message', () => {
    expect(ids('sofá de 3 lugares e um colchão')).toEqual(['b', 'c'])
  })

  it('matches nothing in small talk', () => {
    expect(ids('Bom dia, tudo bem?')).toEqual([])
  })
})

describe('parseSuggestion', () => {
  it('reads the array even inside a code fence', () => {
    expect(parseSuggestion('```json\n[{"n":2,"q":2}]\n```', prices)).toEqual([
      { priceId: 'b', quantity: 2 },
    ])
  })

  it('drops entries outside the list and fixes bad quantities', () => {
    expect(
      parseSuggestion('[{"n":9,"q":1},{"n":0},{"n":1,"q":-5},null,{"n":4,"q":"x"}]', prices),
    ).toEqual([
      { priceId: 'a', quantity: 1 },
      { priceId: 'd', quantity: 1 },
    ])
  })

  it('tells "nothing requested" from an unreadable answer', () => {
    expect(parseSuggestion('[]', prices)).toEqual([])
    expect(parseSuggestion('Sorry, I cannot', prices)).toBeNull()
  })
})
