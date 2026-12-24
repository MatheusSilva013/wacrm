import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MessageTemplate } from '@/types'
import {
  interactiveAsText,
  isEvolutionProvider,
  matchInteractiveReply,
} from './evolution-api'
import type { InteractiveMessagePayload } from './interactive'
import {
  sendInteractiveButtons,
  sendMediaMessage,
  sendReactionMessage,
  sendTemplateMessage,
  sendTextMessage,
  sendTypingIndicator,
} from './meta-api'

const fetchMock = vi.fn()
const creds = { phoneNumberId: 'pn', accessToken: 'token', to: '5511999990000' }

function lastCall() {
  const [url, init] = fetchMock.mock.calls.at(-1)!
  return { url, headers: init.headers, body: JSON.parse(init.body) }
}

const template = {
  name: 'promo',
  body_text: 'Oi {{1}}, desconto de {{2}}',
  footer_text: 'Loja',
  buttons: [
    { type: 'URL', text: 'Ver', url: 'https://loja.test/{{1}}' },
    { type: 'QUICK_REPLY', text: 'Quero' },
  ],
} as MessageTemplate

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('WHATSAPP_PROVIDER', 'evolution')
  vi.stubEnv('EVOLUTION_URL', 'http://evo.test/')
  vi.stubEnv('EVOLUTION_API_KEY', 'key')
  vi.stubEnv('EVOLUTION_INSTANCE', 'loja 1')
  fetchMock.mockReset()
  fetchMock.mockImplementation(async () =>
    Response.json({ key: { id: 'EVO1' } }, { status: 201 }),
  )
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('sending with WHATSAPP_PROVIDER=evolution', () => {
  it('sends text, with the quoted message', async () => {
    const result = await sendTextMessage({ ...creds, text: 'oi', contextMessageId: 'Q1' })
    expect(result).toEqual({ messageId: 'EVO1' })
    expect(lastCall()).toMatchObject({
      url: 'http://evo.test/message/sendText/loja%201',
      headers: { apikey: 'key' },
      body: { number: '5511999990000', text: 'oi', quoted: { key: { id: 'Q1' } } },
    })
  })

  it('sends a document with caption and file name', async () => {
    await sendMediaMessage({
      ...creds,
      accountId: 'a',
      kind: 'document',
      link: 'https://files.test/x/orcamento.pdf?token=1',
      caption: 'Segue',
    })
    expect(lastCall()).toMatchObject({
      url: 'http://evo.test/message/sendMedia/loja%201',
      body: {
        number: '5511999990000',
        mediatype: 'document',
        media: 'https://files.test/x/orcamento.pdf?token=1',
        caption: 'Segue',
        fileName: 'orcamento.pdf',
      },
    })
  })

  it('sends a template as filled-in text', async () => {
    await sendTemplateMessage({
      ...creds,
      accountId: 'a',
      templateName: 'promo',
      template,
      messageParams: { body: ['Ana', '10%'], buttonParams: { 0: 'ana' } },
    })
    expect(lastCall().body.text).toBe(
      'Oi Ana, desconto de 10%\n\nVer: https://loja.test/ana\n- Quero\n\nLoja',
    )
  })

  it('refuses a template with missing values or no local copy', async () => {
    const base = { ...creds, accountId: 'a', templateName: 'promo' }
    await expect(sendTemplateMessage({ ...base, template, params: ['Ana'] })).rejects.toThrow(/missing/)
    await expect(sendTemplateMessage(base)).rejects.toThrow(/not found/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends buttons as numbered options', async () => {
    await sendInteractiveButtons({
      ...creds,
      bodyText: 'Confirma?',
      buttons: [{ id: 'y', title: 'Sim' }, { id: 'n', title: 'Não' }],
    })
    expect(lastCall().body.text).toBe('Confirma?\n\n1. Sim\n2. Não')
  })

  it('reacts with the target key', async () => {
    await sendReactionMessage({ ...creds, targetMessageId: 'M1', targetFromMe: true, emoji: '👍' })
    expect(lastCall().body).toMatchObject({
      key: { id: 'M1', remoteJid: '5511999990000@s.whatsapp.net', fromMe: true },
      reaction: '👍',
    })
  })

  it('skips the typing indicator', async () => {
    await sendTypingIndicator({ phoneNumberId: 'pn', accessToken: 't', messageId: 'M1' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('explains a number that is not on WhatsApp', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ response: { message: [{ exists: false }] } }, { status: 400 }),
    )
    await expect(sendTextMessage({ ...creds, text: 'oi' })).rejects.toThrow(/not on WhatsApp/)
  })
})

it('keeps using Meta unless the provider is evolution', async () => {
  vi.stubEnv('WHATSAPP_PROVIDER', '')
  expect(isEvolutionProvider()).toBe(false)
  fetchMock.mockResolvedValueOnce(Response.json({ messages: [{ id: 'wamid.1' }] }))
  await sendTextMessage({ ...creds, text: 'oi' })
  expect(lastCall().url).toContain('graph.facebook.com')
})

describe('typed replies to options', () => {
  const list: InteractiveMessagePayload = {
    kind: 'list',
    body: 'Menu',
    button_label: 'Abrir',
    sections: [
      { title: 'A', rows: [{ id: 'a1', title: 'Preços' }] },
      { title: 'B', rows: [{ id: 'b1', title: 'Horário', description: 'dias úteis' }] },
    ],
  }

  it('numbers rows across sections', () => {
    expect(interactiveAsText(list)).toBe('Menu\n\nA\n1. Preços\n\nB\n2. Horário - dias úteis')
  })

  it.each([
    ['2', 'b1'],
    [' 1. ', 'a1'],
    ['precos', 'a1'],
    ['3', undefined],
    ['0', undefined],
    ['quero 2', undefined],
  ])('%j picks %s', (text, id) => {
    expect(matchInteractiveReply(list, text)?.id).toBe(id)
  })
})
