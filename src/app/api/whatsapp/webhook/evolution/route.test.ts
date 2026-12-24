import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  after: [] as (() => Promise<void>)[],
  linked: null as Record<string, unknown> | null,
  rows: [] as Record<string, unknown>[],
  payload: null as unknown,
  processMessage: vi.fn(),
  handleStatusUpdate: vi.fn(),
}))

vi.mock('next/server', () => ({
  after: (cb: () => Promise<void>) => h.after.push(cb),
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) =>
      Response.json(body, init),
  },
}))
vi.mock('@/lib/whatsapp/inbound', () => ({
  processMessage: h.processMessage,
  handleStatusUpdate: h.handleStatusUpdate,
  supabaseAdmin: () => ({
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        neq: () => chain,
        order: () => chain,
        limit: () =>
          table === 'messages'
            ? chain
            : Promise.resolve({ data: h.rows, error: null }),
        maybeSingle: async () => ({
          data:
            table === 'messages'
              ? { interactive_payload: h.payload }
              : h.linked,
          error: null,
        }),
      }
      return chain
    },
  }),
}))

import { POST } from './route'

const JID = '5511999990000@s.whatsapp.net'
const ACCOUNT = { account_id: 'acc-1', user_id: 'user-1' }

async function send(
  data: unknown,
  { event = 'messages.upsert', secret = 's3cret', instance = 'loja' } = {},
) {
  const res = await POST(
    new Request('http://localhost/api/whatsapp/webhook/evolution', {
      method: 'POST',
      headers: { 'x-webhook-secret': secret },
      body: JSON.stringify({ event, instance, data }),
    }),
  )
  for (const cb of h.after) await cb()
  return res
}

function upsert(message: unknown, key: Record<string, unknown> = {}, extra = {}) {
  return {
    key: { id: 'M1', remoteJid: JID, fromMe: false, ...key },
    pushName: 'Ana',
    message,
    messageTimestamp: 1700000000,
    ...extra,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubEnv('WHATSAPP_PROVIDER', 'evolution')
  vi.stubEnv('EVOLUTION_INSTANCE', 'loja')
  vi.stubEnv('EVOLUTION_WEBHOOK_SECRET', 's3cret')
  h.after = []
  h.linked = ACCOUNT
  h.rows = []
  h.payload = null
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('access', () => {
  it('rejects a wrong secret', async () => {
    expect((await send(upsert({ conversation: 'oi' }), { secret: 'x' })).status).toBe(401)
    expect(h.processMessage).not.toHaveBeenCalled()
  })

  it('refuses everything when no secret is configured', async () => {
    vi.stubEnv('EVOLUTION_WEBHOOK_SECRET', '')
    expect((await send(upsert({ conversation: 'oi' }), { secret: '' })).status).toBe(500)
  })

  it('is off with the Meta provider', async () => {
    vi.stubEnv('WHATSAPP_PROVIDER', 'meta')
    expect((await send(upsert({ conversation: 'oi' }))).status).toBe(404)
  })

  it('ignores another instance', async () => {
    await send(upsert({ conversation: 'oi' }), { instance: 'outra' })
    expect(h.processMessage).not.toHaveBeenCalled()
  })
})

describe('messages.upsert', () => {
  it('hands a text over in Meta shape', async () => {
    await send(upsert({ conversation: 'oi' }, {}, { contextInfo: { stanzaId: 'Q1' } }))
    const [message, contact, accountId, userId] = h.processMessage.mock.calls[0]
    expect(message).toEqual({
      id: 'M1',
      from: '5511999990000',
      timestamp: '1700000000',
      type: 'text',
      text: { body: 'oi' },
      context: { id: 'Q1' },
    })
    expect(contact).toEqual({ profile: { name: 'Ana' }, wa_id: '5511999990000' })
    expect([accountId, userId]).toEqual(['acc-1', 'user-1'])
  })

  it('converts media, reactions and @lid senders with a phone', async () => {
    await send(upsert({ documentMessage: { mimetype: 'application/pdf', fileName: 'a.pdf', caption: 'c' } }))
    expect(h.processMessage.mock.calls[0][0]).toMatchObject({
      type: 'document',
      document: { id: 'M1', mime_type: 'application/pdf', filename: 'a.pdf', caption: 'c' },
    })
    h.after = []
    await send(upsert({ reactionMessage: { key: { id: 'T1' }, text: '👍' } }, { remoteJid: '1@lid', remoteJidAlt: JID }))
    expect(h.processMessage.mock.calls[1][0]).toMatchObject({
      from: '5511999990000',
      reaction: { message_id: 'T1', emoji: '👍' },
    })
  })

  it.each([
    ['our own message', { fromMe: true }, { conversation: 'oi' }],
    ['a group', { remoteJid: '123@g.us' }, { conversation: 'oi' }],
    ['a status post', { remoteJid: 'status@broadcast' }, { conversation: 'oi' }],
    ['protocol traffic', {}, { protocolMessage: {} }],
  ])('ignores %s', async (_name, key, message) => {
    await send(upsert(message, key))
    expect(h.processMessage).not.toHaveBeenCalled()
  })

  it('uses the only configured account, but never guesses between two', async () => {
    h.linked = null
    h.rows = [ACCOUNT]
    await send(upsert({ conversation: 'oi' }))
    expect(h.processMessage).toHaveBeenCalledTimes(1)
    h.after = []
    h.rows = [ACCOUNT, { account_id: 'acc-2', user_id: 'user-2' }]
    await send(upsert({ conversation: 'oi' }))
    expect(h.processMessage).toHaveBeenCalledTimes(1)
  })

  it('reads a typed option as a tap on it', async () => {
    h.payload = { kind: 'buttons', body: '?', buttons: [{ id: 'yes', title: 'Sim' }] }
    await send(upsert({ conversation: '1' }))
    const [message, , , , , , hooks] = h.processMessage.mock.calls[0]
    expect(await hooks.prepareMessage(message, 'conv-1')).toMatchObject({
      type: 'interactive',
      interactive: { button_reply: { id: 'yes', title: 'Sim' } },
    })
    h.payload = null
    expect(await hooks.prepareMessage(message, 'conv-1')).toBe(message)
  })
})

describe('messages.update', () => {
  it('maps our delivery receipts and skips the rest', async () => {
    const event = 'messages.update'
    await send({ keyId: 'M9', remoteJid: JID, fromMe: true, status: 'READ' }, { event })
    expect(h.handleStatusUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'M9', status: 'read' }),
      'acc-1',
    )
    h.after = []
    await send({ keyId: 'M9', fromMe: false, status: 'READ' }, { event })
    await send({ keyId: 'M9', fromMe: true, status: 'PENDING' }, { event })
    expect(h.handleStatusUpdate).toHaveBeenCalledTimes(1)
  })
})
