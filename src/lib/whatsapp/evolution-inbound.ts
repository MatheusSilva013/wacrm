/**
 * Turns Evolution webhook events into the Meta-shaped messages and
 * statuses `inbound.ts` already processes.
 */

import {
  downloadEvolutionMedia,
  evolutionPhoneNumberId,
  matchInteractiveReply,
} from './evolution-api'
import {
  handleStatusUpdate,
  processMessage,
  supabaseAdmin,
  type WhatsAppMessage,
} from './inbound'
import type { InteractiveMessagePayload } from './interactive'
import { mirrorInboundMedia } from './mirror-inbound-media'

interface EvolutionKey {
  id?: string
  remoteJid?: string
  remoteJidAlt?: string
  fromMe?: boolean
}

export interface EvolutionMessage {
  key?: EvolutionKey
  pushName?: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  message?: Record<string, any>
  contextInfo?: { stanzaId?: string }
  messageType?: string
  messageTimestamp?: number | string
}

export interface EvolutionStatus {
  keyId?: string
  remoteJid?: string
  fromMe?: boolean
  status?: string
}

export interface EvolutionEvent {
  event?: string
  instance?: string
  data?: unknown
}

/** Protocol traffic: no content a person sent. */
const IGNORED_TYPES = new Set([
  'protocolMessage',
  'senderKeyDistributionMessage',
  'messageContextInfo',
  'editedMessage',
  'pollUpdateMessage',
])

const MEDIA_TYPES = {
  imageMessage: 'image',
  videoMessage: 'video',
  documentMessage: 'document',
  audioMessage: 'audio',
  stickerMessage: 'sticker',
} as const

const STATUSES: Record<string, string> = {
  SERVER_ACK: 'sent',
  DELIVERY_ACK: 'delivered',
  READ: 'read',
  PLAYED: 'read',
  ERROR: 'failed',
}

/** Digits of a one-to-one chat; null for groups, status, newsletters, @lid. */
function phoneFromKey(key: EvolutionKey): string | null {
  for (const jid of [key.remoteJid, key.remoteJidAlt]) {
    const match = /^(\d+)(?::\d+)?@s\.whatsapp\.net$/.exec(jid ?? '')
    if (match) return match[1]
  }
  return null
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function unwrap(message: Record<string, any>): Record<string, any> {
  const inner =
    message.ephemeralMessage ??
    message.viewOnceMessage ??
    message.viewOnceMessageV2 ??
    message.documentWithCaptionMessage
  return inner?.message ? unwrap(inner.message) : message
}

/** The Meta-shaped message, or null when there is nothing for the inbox. */
export function toMetaMessage(data: EvolutionMessage): WhatsAppMessage | null {
  const { key } = data
  if (!key?.id || key.fromMe || !data.message) return null
  const from = phoneFromKey(key)
  if (!from) {
    if (key.remoteJid?.endsWith('@lid')) {
      console.error('[evolution] sender has no phone number; dropped', key.id)
    }
    return null
  }

  const content = unwrap(data.message)
  const seconds = Number(data.messageTimestamp)
  const base = {
    id: key.id,
    from,
    timestamp: String(
      Number.isFinite(seconds) && seconds > 0
        ? Math.floor(seconds)
        : Math.floor(Date.now() / 1000)
    ),
  }
  const quoted =
    data.contextInfo?.stanzaId ??
    Object.values(content).find((part) => part?.contextInfo?.stanzaId)
      ?.contextInfo.stanzaId
  const reply = quoted ? { context: { id: quoted as string } } : {}

  const text = content.conversation ?? content.extendedTextMessage?.text
  if (typeof text === 'string') {
    return { ...base, ...reply, type: 'text', text: { body: text } }
  }

  for (const [field, type] of Object.entries(MEDIA_TYPES)) {
    const media = content[field]
    if (!media) continue
    return {
      ...base,
      ...reply,
      type,
      [type]: {
        id: key.id,
        mime_type: media.mimetype,
        ...(media.caption ? { caption: media.caption } : {}),
        ...(media.fileName ? { filename: media.fileName } : {}),
      },
    }
  }

  if (content.reactionMessage) {
    return {
      ...base,
      type: 'reaction',
      reaction: {
        message_id: content.reactionMessage.key?.id,
        emoji: content.reactionMessage.text ?? '',
      },
    }
  }

  const location = content.locationMessage ?? content.liveLocationMessage
  if (location) {
    return {
      ...base,
      ...reply,
      type: 'location',
      location: {
        latitude: location.degreesLatitude,
        longitude: location.degreesLongitude,
        name: location.name,
        address: location.address,
      },
    }
  }

  const type = Object.keys(content).find((k) => k !== 'messageContextInfo')
  if (!type || IGNORED_TYPES.has(type)) return null
  return { ...base, ...reply, type }
}

interface EvolutionAccount {
  account_id: string
  user_id: string
}

/**
 * The account linked to this instance. A row saved for Meta keeps its own
 * phone_number_id, so it is used only when it is the single one installed.
 */
async function resolveAccount(): Promise<EvolutionAccount | null> {
  const linked = await supabaseAdmin()
    .from('whatsapp_config')
    .select('account_id, user_id')
    .eq('phone_number_id', evolutionPhoneNumberId())
    .maybeSingle()
  if (linked.error) throw new Error(linked.error.message)
  if (linked.data) return linked.data

  const all = await supabaseAdmin()
    .from('whatsapp_config')
    .select('account_id, user_id')
    .limit(2)
  if (all.error) throw new Error(all.error.message)
  return all.data?.length === 1 ? all.data[0] : null
}

/** A typed "1" or "Yes" counts as tapping the option we just offered. */
async function asInteractiveReply(
  message: WhatsAppMessage,
  conversationId: string
): Promise<WhatsAppMessage> {
  if (message.type !== 'text' || !message.text) return message
  const { data } = await supabaseAdmin()
    .from('messages')
    .select('interactive_payload')
    .eq('conversation_id', conversationId)
    .neq('sender_type', 'customer')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  const payload = data?.interactive_payload as
    | InteractiveMessagePayload
    | null
    | undefined
  const option = payload && matchInteractiveReply(payload, message.text.body)
  if (!option) return message
  return {
    ...message,
    type: 'interactive',
    interactive: { type: 'button_reply', button_reply: option },
  }
}

export async function processEvolutionEvent(
  event: EvolutionEvent
): Promise<void> {
  const items = Array.isArray(event.data) ? event.data : [event.data]

  if (event.event === 'messages.upsert') {
    for (const data of items as EvolutionMessage[]) {
      const message = data && toMetaMessage(data)
      if (!message) continue
      const account = await resolveAccount()
      if (!account) {
        console.error(
          '[evolution] no account is linked to this instance; message dropped'
        )
        return
      }
      await receiveMessage(data, message, account)
    }
    return
  }

  if (event.event === 'messages.update') {
    for (const data of items as EvolutionStatus[]) {
      const status = STATUSES[data?.status ?? '']
      if (!status || !data.keyId || !data.fromMe) continue
      const account = await resolveAccount()
      if (!account) return
      await handleStatusUpdate(
        {
          id: data.keyId,
          status,
          // The event carries no time of its own.
          timestamp: String(Math.floor(Date.now() / 1000)),
          recipient_id: data.remoteJid ?? '',
        },
        account.account_id
      )
    }
  }
}

async function receiveMessage(
  data: EvolutionMessage,
  message: WhatsAppMessage,
  account: EvolutionAccount
) {
  const media =
    message.image ??
    message.video ??
    message.document ??
    message.audio ??
    message.sticker
  await processMessage(
    message,
    { profile: { name: data.pushName }, wa_id: message.from },
    account.account_id,
    account.user_id,
    '',
    true,
    {
      prepareMessage: asInteractiveReply,
      // There is no provider URL to fall back to, so media is always stored.
      fetchMedia: (mediaId, fileName) =>
        mirrorInboundMedia({
          storage: supabaseAdmin().storage,
          accountId: account.account_id,
          mediaId,
          downloadUrl: '',
          accessToken: '',
          mimeType: media?.mime_type,
          fileName,
          messageTimestamp: message.timestamp,
          download: () =>
            downloadEvolutionMedia({ key: data.key, message: data.message }),
        }),
    }
  )
}
