import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { encrypt } from '@/lib/whatsapp/encryption'
import {
  evolutionInstance,
  evolutionPhoneNumberId,
  getEvolutionConnectionState,
  isEvolutionProvider,
} from '@/lib/whatsapp/evolution-api'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

/** Instance state plus whether this account is the one that receives from it. */
export async function GET() {
  try {
    const { accountId } = await getCurrentAccount()
    if (!isEvolutionProvider()) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }

    const { data, error } = await supabaseAdmin()
      .from('whatsapp_config')
      .select('phone_number_id')
      .eq('account_id', accountId)
      .maybeSingle()
    if (error) throw new Error(error.message)

    let state = 'unreachable'
    try {
      state = await getEvolutionConnectionState()
    } catch (err) {
      console.error('[evolution] state lookup failed:', err)
    }
    return NextResponse.json({
      instance: evolutionInstance(),
      state,
      linked: !!data,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** Link this account to the instance. Never overwrites an existing row. */
export async function POST() {
  try {
    const { accountId, userId } = await requireRole('admin')
    if (!isEvolutionProvider()) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    const limit = checkRateLimit(`whatsapp-admin:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)

    const now = new Date().toISOString()
    const { error } = await supabaseAdmin()
      .from('whatsapp_config')
      .insert({
        account_id: accountId,
        user_id: userId,
        phone_number_id: evolutionPhoneNumberId(),
        // Senders decrypt this column before they reach the provider.
        access_token: encrypt('evolution'),
        status: 'connected',
        connected_at: now,
        registered_at: now,
      })
    if (error) {
      console.error('[evolution] linking the account failed:', error.message)
      // 23505: this account, or another one with this instance, has a row.
      return NextResponse.json(
        { error: 'Could not link the account' },
        { status: error.code === '23505' ? 409 : 500 }
      )
    }
    return NextResponse.json({ linked: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
