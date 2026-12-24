import { NextResponse, after } from 'next/server'
import {
  evolutionInstance,
  isEvolutionProvider,
} from '@/lib/whatsapp/evolution-api'
import {
  processEvolutionEvent,
  type EvolutionEvent,
} from '@/lib/whatsapp/evolution-inbound'
import { readCappedBody } from '@/lib/whatsapp/webhook-body'
import { verifyTokenMatches } from '@/lib/whatsapp/webhook-signature'

export const maxDuration = 60

// Evolution sends no signature, so the instance's webhook is configured with
// this shared secret as a custom header.
const SECRET_HEADER = 'x-webhook-secret'

export async function POST(request: Request) {
  if (!isEvolutionProvider()) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const secret = process.env.EVOLUTION_WEBHOOK_SECRET?.trim()
  if (!secret) {
    console.error('[evolution] EVOLUTION_WEBHOOK_SECRET is not set')
    return NextResponse.json({ error: 'Not configured' }, { status: 500 })
  }
  if (!verifyTokenMatches(secret, request.headers.get(SECRET_HEADER) ?? '')) {
    console.warn('[evolution] rejected webhook with an invalid secret')
    return NextResponse.json({ error: 'Invalid secret' }, { status: 401 })
  }

  const rawBody = await readCappedBody(request)
  if (rawBody === null) {
    return NextResponse.json({ error: 'Payload too large' }, { status: 413 })
  }
  let event: EvolutionEvent | null
  try {
    event = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  if (event?.instance === evolutionInstance()) {
    const received = event
    after(async () => {
      try {
        await processEvolutionEvent(received)
      } catch (error) {
        console.error('[evolution] error processing webhook:', error)
      }
    })
  } else {
    console.warn('[evolution] ignored event from another instance')
  }

  return NextResponse.json({ status: 'received' })
}
