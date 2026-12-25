/**
 * Evolution API (v2) client, used instead of Meta's Cloud API when
 * WHATSAPP_PROVIDER=evolution. `meta-api.ts` routes its send helpers here,
 * so callers never pick a provider themselves.
 */

import type { MessageTemplate } from '@/types';
import type { InteractiveMessagePayload } from './interactive';
import type { SendTimeParams } from './template-send-builder';
import { isBusinessScopedUserId } from './wa-identity';
import { extractTemplateVariables } from './template-validators';
import { renderTemplateBody } from './template-body';

export function isEvolutionProvider(): boolean {
  // The NEXT_PUBLIC_ copy is what browser code sees; next.config.ts derives
  // it from WHATSAPP_PROVIDER.
  return (
    (process.env.WHATSAPP_PROVIDER ||
      process.env.NEXT_PUBLIC_WHATSAPP_PROVIDER) === 'evolution'
  );
}

export function evolutionInstance(): string {
  return requireEnv('EVOLUTION_INSTANCE');
}

/** `whatsapp_config.phone_number_id` of an account linked to this instance. */
export function evolutionPhoneNumberId(): string {
  return `evolution:${evolutionInstance()}`;
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required when WHATSAPP_PROVIDER=evolution`);
  }
  return value;
}

const REQUEST_TIMEOUT_MS = 60_000;

/**
 * Starts pairing: a QR (base64 PNG) or, when `number` is given, an 8-digit
 * code to type into WhatsApp > Linked devices > Link with phone number.
 */
export async function evolutionConnect(
  number?: string
): Promise<{ qr: string | null; pairingCode: string | null }> {
  const base = requireEnv('EVOLUTION_URL').replace(/\/+$/, '');
  const query = number ? `?number=${encodeURIComponent(number)}` : '';
  const response = await fetch(
    `${base}/instance/connect/${encodeURIComponent(evolutionInstance())}${query}`,
    {
      headers: { apikey: requireEnv('EVOLUTION_API_KEY') },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }
  );
  const data = (await response.json().catch(() => null)) as {
    base64?: string | null;
    pairingCode?: string | null;
  } | null;
  if (!response.ok) throw new Error(errorMessage(data, response.status));
  return { qr: data?.base64 ?? null, pairingCode: data?.pairingCode ?? null };
}

async function evolutionRequest(
  path: string,
  body?: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const base = requireEnv('EVOLUTION_URL').replace(/\/+$/, '');
  const instance = encodeURIComponent(evolutionInstance());
  const response = await fetch(`${base}/${path}/${instance}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      apikey: requireEnv('EVOLUTION_API_KEY'),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(errorMessage(data, response.status));
  return data ?? {};
}

function errorMessage(data: unknown, status: number): string {
  const detail = (data as { response?: { message?: unknown } } | null)?.response
    ?.message;
  const first = Array.isArray(detail) ? detail.flat()[0] : detail;
  if ((first as { exists?: boolean } | undefined)?.exists === false) {
    return 'This number is not on WhatsApp';
  }
  if (typeof first === 'string') return first;
  return `Evolution API error: ${status}`;
}

// ============================================================
// Sending
// ============================================================

interface SendArgs {
  to: string;
  contextMessageId?: string;
}

async function sendMessage(
  endpoint: string,
  { to, contextMessageId }: SendArgs,
  content: Record<string, unknown>
): Promise<{ messageId: string }> {
  if (isBusinessScopedUserId(to)) {
    throw new Error('Evolution API needs a phone number for this contact');
  }
  const data = await evolutionRequest(`message/${endpoint}`, {
    number: to,
    ...content,
    ...(contextMessageId ? { quoted: { key: { id: contextMessageId } } } : {}),
  });
  const messageId = (data.key as { id?: string } | undefined)?.id;
  if (!messageId) throw new Error('Evolution API returned no message id');
  return { messageId };
}

export function sendEvolutionText(args: SendArgs & { text: string }) {
  return sendMessage('sendText', args, { text: args.text });
}

export function sendEvolutionMedia(
  args: SendArgs & {
    kind: 'image' | 'video' | 'document' | 'audio';
    /** URL the Evolution server can download. */
    link: string;
    caption?: string;
    filename?: string;
  }
) {
  const { kind, link, caption, filename } = args;
  // Evolution types a document by its file name, so it always needs one.
  const fileName =
    kind === 'document' ? filename || fileNameFromUrl(link) : undefined;
  return sendMessage('sendMedia', args, {
    mediatype: kind,
    media: link,
    ...(caption && kind !== 'audio' ? { caption } : {}),
    ...(fileName ? { fileName } : {}),
  });
}

function fileNameFromUrl(link: string): string {
  try {
    const name = new URL(link).pathname.split('/').pop();
    return name ? decodeURIComponent(name) : 'document';
  } catch {
    return 'document';
  }
}

export async function sendEvolutionReaction(args: {
  to: string;
  targetMessageId: string;
  targetFromMe: boolean;
  emoji: string;
}): Promise<{ messageId: string }> {
  return sendMessage(
    'sendReaction',
    { to: args.to },
    {
      key: {
        id: args.targetMessageId,
        remoteJid: `${args.to}@s.whatsapp.net`,
        fromMe: args.targetFromMe,
      },
      reaction: args.emoji,
    }
  );
}

/** `open` when the phone is linked; anything else means it can't send. */
export async function getEvolutionConnectionState(): Promise<string> {
  const data = await evolutionRequest('instance/connectionState');
  return (data.instance as { state?: string } | undefined)?.state ?? 'unknown';
}

/** `message` is the webhook's own `{ key, message }`, media keys included. */
export async function downloadEvolutionMedia(
  message: Record<string, unknown>
): Promise<{ buffer: Buffer; contentType: string }> {
  const data = await evolutionRequest('chat/getBase64FromMediaMessage', {
    message,
  });
  if (typeof data.base64 !== 'string' || !data.base64) {
    throw new Error('Evolution API returned no media');
  }
  return {
    buffer: Buffer.from(data.base64, 'base64'),
    contentType:
      typeof data.mimetype === 'string'
        ? data.mimetype
        : 'application/octet-stream',
  };
}

// ============================================================
// Plain-text stand-ins for Meta-only message types
// ============================================================

function interactiveOptions(payload: InteractiveMessagePayload) {
  return payload.kind === 'buttons'
    ? payload.buttons
    : payload.sections.flatMap((section) => section.rows);
}

/** Buttons / list as text, with numbered options the customer can type. */
export function interactiveAsText(payload: InteractiveMessagePayload): string {
  let n = 0;
  const line = (option: { title: string; description?: string }) =>
    `${++n}. ${option.title}${option.description ? ` - ${option.description}` : ''}`;
  const options =
    payload.kind === 'buttons'
      ? payload.buttons.map(line).join('\n')
      : payload.sections
          .map((s) => [s.title, ...s.rows.map(line)].filter(Boolean).join('\n'))
          .join('\n\n');
  return [payload.header, payload.body, options, payload.footer]
    .filter(Boolean)
    .join('\n\n');
}

/** The option a typed reply ("2" or its title) picks, or null. */
export function matchInteractiveReply(
  payload: InteractiveMessagePayload,
  text: string
): { id: string; title: string } | null {
  const options = interactiveOptions(payload);
  const typed = text.trim();
  const byTitle = options.find(
    (o) =>
      o.title.trim().localeCompare(typed, undefined, {
        sensitivity: 'base',
      }) === 0
  );
  const number = /^(\d{1,2})[.)]?$/.exec(typed);
  const option = byTitle ?? (number ? options[Number(number[1]) - 1] : null);
  return option ? { id: option.id, title: option.title } : null;
}

/** A template with its variables filled in. Media headers are separate. */
export function templateAsText(
  template: MessageTemplate,
  params: SendTimeParams
): string {
  const header =
    template.header_type === 'text' && template.header_content
      ? renderTemplateBody(
          template.header_content,
          params.headerText ? [params.headerText] : []
        )
      : null;
  const missing =
    extractTemplateVariables(template.body_text).length -
    (params.body?.length ?? 0);
  if (missing > 0) {
    throw new Error(`Template "${template.name}" is missing ${missing} value(s)`);
  }
  const buttons = (template.buttons ?? []).map((button, i) => {
    const value = params.buttonParams?.[i]?.trim();
    switch (button.type) {
      case 'URL':
        return `${button.text}: ${button.url.replace(/\{\{\w+\}\}/, value ?? '')}`;
      case 'PHONE_NUMBER':
        return `${button.text}: ${button.phone_number}`;
      case 'COPY_CODE':
        return `${button.text}: ${value || button.example}`;
      case 'QUICK_REPLY':
        return `- ${button.text}`;
    }
  });
  return [
    header,
    renderTemplateBody(template.body_text, params.body ?? []),
    buttons.join('\n'),
    template.footer_text,
  ]
    .filter(Boolean)
    .join('\n\n');
}
