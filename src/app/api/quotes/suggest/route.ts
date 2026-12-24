import { NextResponse, after } from 'next/server'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { loadAiConfig } from '@/lib/ai/config'
import { buildConversationContext } from '@/lib/ai/context'
import { generateReply } from '@/lib/ai/generate'
import { AiError } from '@/lib/ai/types'
import { logAiUsage } from '@/lib/ai/usage'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { buildSuggestPrompt, parseSuggestion } from '@/lib/quotes/suggest'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

/**
 * POST { conversation_id } → { items: [{ priceId, quantity }] }: what the
 * customer is asking for, picked from the price list by the account's own AI
 * provider. Read-only; a person still reviews and sends the quote.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    // Same buckets as the reply drafts: it is the same provider key.
    const userLimit = checkRateLimit(`ai-draft:${userId}`, RATE_LIMITS.aiDraft)
    if (!userLimit.success) return rateLimitResponse(userLimit)
    const accountLimit = checkRateLimit(`ai-draft-acct:${accountId}`, RATE_LIMITS.aiDraftAccount)
    if (!accountLimit.success) return rateLimitResponse(accountLimit)

    const body = await request.json().catch(() => null)
    const conversationId = body?.conversation_id
    if (typeof conversationId !== 'string' || !conversationId) {
      return NextResponse.json({ error: 'conversation_id is required' }, { status: 400 })
    }

    const config = await loadAiConfig(accountId)
    if (!config) {
      return NextResponse.json(
        { error: 'AI is not configured', code: 'ai_not_configured' },
        { status: 400 },
      )
    }

    // RLS keeps both reads inside the caller's account.
    const [messages, priceRes] = await Promise.all([
      buildConversationContext(supabase, conversationId),
      supabase
        .from('quote_prices')
        .select('id, name, description')
        .eq('account_id', accountId)
        .order('name')
        // shortcut: first 200 entries go to the model, filter by words if a list outgrows it
        .limit(200),
    ])
    if (priceRes.error) throw new Error(priceRes.error.message)
    const prices = priceRes.data
    if (!messages.length || !prices.length) return NextResponse.json({ items: [] })

    const transcript = messages
      .map((m) => `${m.role === 'user' ? 'Customer' : 'Business'}: ${m.content}`)
      .join('\n')
    const { text, usage } = await generateReply({
      config,
      systemPrompt: buildSuggestPrompt(prices),
      messages: [{ role: 'user', content: transcript }],
    })

    after(async () => {
      try {
        await logAiUsage(supabaseAdmin(), {
          accountId,
          conversationId,
          mode: 'draft',
          provider: config.provider,
          model: config.model,
          usage,
        })
      } catch (err) {
        console.error('[quotes/suggest] usage log skipped:', err)
      }
    })

    const items = parseSuggestion(text, prices)
    if (!items) throw new AiError('Unreadable suggestion', { code: 'bad_output' })
    return NextResponse.json({ items })
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    }
    return toErrorResponse(err)
  }
}
