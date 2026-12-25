import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { evolutionConnect, isEvolutionProvider } from '@/lib/whatsapp/evolution-api'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

/**
 * POST { number? } → { qr, pairingCode }. Admin only: the QR and code both
 * link a WhatsApp account to the instance. Nothing here is logged.
 */
export async function POST(request: Request) {
  try {
    const { userId } = await requireRole('admin')
    if (!isEvolutionProvider()) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    const limit = checkRateLimit(`whatsapp-admin:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)

    const body = await request.json().catch(() => null)
    const raw = typeof body?.number === 'string' ? body.number : ''
    // Digits only, with country code: 55 + DDD + number, 10 to 15 digits.
    const number = raw ? raw.replace(/\D/g, '') : undefined
    if (number !== undefined && !/^\d{10,15}$/.test(number)) {
      return NextResponse.json({ error: 'Invalid phone number' }, { status: 400 })
    }

    const result = await evolutionConnect(number)
    if (!result.qr && !result.pairingCode) {
      return NextResponse.json({ error: 'No pairing data' }, { status: 502 })
    }
    return NextResponse.json(result)
  } catch (err) {
    return toErrorResponse(err)
  }
}
