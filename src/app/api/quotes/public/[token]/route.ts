import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { isExpired } from '@/lib/quotes/quotes'
import { checkRateLimit, getClientIp, rateLimitResponse } from '@/lib/rate-limit'

const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/**
 * What the customer does on the quote page. The token in the URL is the only
 * credential, so the one thing it can change is this quote's status.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const limit = checkRateLimit(`quote:${getClientIp(request)}`, {
    limit: 30,
    windowMs: 60_000,
  })
  if (!limit.success) return rateLimitResponse(limit)

  const { token } = await params
  const body = await request.json().catch(() => null)
  const action = body?.action
  const sentAt = body?.sent_at
  if (
    !UUID_RE.test(token) ||
    typeof sentAt !== 'string' ||
    !['view', 'approve', 'decline'].includes(action)
  ) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }

  const db = supabaseAdmin()
  const now = new Date().toISOString()

  if (action !== 'view') {
    const { data } = await db
      .from('quotes')
      .select('valid_until')
      .eq('public_token', token)
      .maybeSingle()
    if (!data || isExpired(data.valid_until)) {
      return NextResponse.json({ error: 'Not available' }, { status: 409 })
    }
  }

  // Matching sent_at means an answer only counts for the version on screen:
  // editing a quote puts it back to draft, and sending it again changes it.
  const { data, error } = await db
    .from('quotes')
    .update(
      action === 'view'
        ? { status: 'viewed', viewed_at: now }
        : {
            status: action === 'approve' ? 'approved' : 'declined',
            answered_at: now,
          },
    )
    .eq('public_token', token)
    .eq('sent_at', sentAt)
    .in('status', action === 'view' ? ['sent'] : ['sent', 'viewed'])
    .select('status')
  if (error) {
    console.error('[quotes] public update failed:', error.message)
    return NextResponse.json({ error: 'Update failed' }, { status: 500 })
  }
  if (!data?.length && action !== 'view') {
    return NextResponse.json({ error: 'Not available' }, { status: 409 })
  }
  return NextResponse.json({ success: true })
}
