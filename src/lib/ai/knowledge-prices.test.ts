import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { retrieveKnowledge } from './knowledge'

function db(rows: unknown[]) {
  const results: Record<string, unknown> = {
    quote_prices: { data: rows, error: null },
    accounts: { data: { default_currency: 'BRL' }, error: null },
    ai_knowledge_chunks: { count: 0, error: null },
  }
  return {
    from: (table: string) => {
      const query: Record<string, unknown> = {
        then: (done: (value: unknown) => void) => done(results[table]),
      }
      for (const method of ['select', 'eq', 'order', 'limit', 'maybeSingle']) {
        query[method] = () => query
      }
      return query
    },
  } as unknown as SupabaseClient
}

const ask = (rows: unknown[]) => retrieveKnowledge(db(rows), 'acct', { embeddingsApiKey: null }, 'oi')

describe('retrieveKnowledge price list', () => {
  it('gives the AI the registered prices even without documents', async () => {
    const [prices] = await ask([{ name: 'Sofá 2 lugares', description: null, unit_price: 185 }])
    expect(prices).toContain('Sofá 2 lugares')
    expect(prices).toContain('185')
  })

  it('adds nothing when no price is registered', async () => {
    expect(await ask([])).toEqual([])
  })
})
