import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
}))

// One-row table that applies the same filters the route asks for.
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    from: () => {
      const filters: ((row: Record<string, unknown>) => boolean)[] = []
      let patch: Record<string, unknown> | null = null
      const matches = () => !!h.row && filters.every((f) => f(h.row!))
      const chain = {
        select: () => chain,
        update: (value: Record<string, unknown>) => ((patch = value), chain),
        eq: (col: string, v: unknown) => (filters.push((r) => r[col] === v), chain),
        in: (col: string, v: unknown[]) => (filters.push((r) => v.includes(r[col])), chain),
        maybeSingle: async () => ({ data: matches() ? h.row : null, error: null }),
        then: (resolve: (r: unknown) => unknown) => {
          const hit = matches()
          if (hit && patch) Object.assign(h.row!, patch)
          return resolve({ data: hit ? [h.row] : [], error: null })
        },
      }
      return chain
    },
  }),
}))

import { __resetRateLimitForTests } from '@/lib/rate-limit'
import { POST } from './route'

const TOKEN = '6b24a802-48a0-476e-bebb-240e77ec9684'
const SENT_AT = '2026-12-23T10:00:00Z'

const post = (action: string, sent_at = SENT_AT, token = TOKEN) =>
  POST(
    new Request('http://localhost/api', {
      method: 'POST',
      body: JSON.stringify({ action, sent_at }),
    }),
    { params: Promise.resolve({ token }) },
  )

beforeEach(() => {
  __resetRateLimitForTests()
  h.row = { public_token: TOKEN, status: 'sent', sent_at: SENT_AT, valid_until: null }
})

describe('customer answers', () => {
  it('records the view, then the approval', async () => {
    expect((await post('view')).status).toBe(200)
    expect(h.row?.status).toBe('viewed')
    expect((await post('approve')).status).toBe(200)
    expect(h.row?.status).toBe('approved')
  })

  it('does not let an answer be changed', async () => {
    await post('approve')
    expect((await post('decline')).status).toBe(409)
    await post('view')
    expect(h.row?.status).toBe('approved')
  })

  it('refuses an old version, a draft and an expired quote', async () => {
    expect((await post('approve', '2026-12-01T00:00:00Z')).status).toBe(409)
    h.row!.status = 'draft'
    expect((await post('approve')).status).toBe(409)
    h.row!.status = 'sent'
    h.row!.valid_until = '2020-01-01'
    expect((await post('approve')).status).toBe(409)
    expect(h.row?.status).toBe('sent')
  })

  it('rejects unknown actions and malformed tokens', async () => {
    expect((await post('delete')).status).toBe(400)
    expect((await post('approve', SENT_AT, 'x')).status).toBe(400)
  })
})
