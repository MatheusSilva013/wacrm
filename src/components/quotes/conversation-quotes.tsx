'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { FileText } from 'lucide-react'
import { toast } from 'sonner'
import { ScheduleVisit } from '@/components/agenda/schedule-visit'
import { QuoteEditor } from '@/components/quotes/quote-editor'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useAuth } from '@/hooks/use-auth'
import { useCan } from '@/hooks/use-can'
import { formatMoney, quoteTotals, type Quote, type QuotePrice } from '@/lib/quotes/quotes'
import { matchPrices, type SuggestedItem } from '@/lib/quotes/suggest'
import { createClient } from '@/lib/supabase/client'
import type { Contact, Message } from '@/types'

const RECENT_MESSAGES = 15

/**
 * Bar inside a conversation: the price of what the customer mentioned, their
 * latest quote, and buttons to build one or book the visit from the chat.
 */
export function ConversationQuotes({
  conversationId,
  contact,
  messages,
}: {
  conversationId: string
  contact: Pick<Contact, 'id' | 'name' | 'phone'>
  messages: Message[]
}) {
  const contactId = contact.id
  const t = useTranslations('Quotes')
  const canEdit = useCan('send-messages')
  const { accountId, defaultCurrency } = useAuth()
  const [prices, setPrices] = useState<QuotePrice[] | null>(null)
  const [latest, setLatest] = useState<Quote | null>(null)
  const [reading, setReading] = useState(false)
  const [suggested, setSuggested] = useState<SuggestedItem[] | null>(null)
  const [editing, setEditing] = useState<{
    quoteId: string | null
    items: SuggestedItem[]
  } | null>(null)

  const load = useCallback(async () => {
    if (!accountId) return
    const db = createClient()
    const [priceRes, quoteRes] = await Promise.all([
      db.from('quote_prices').select('*').eq('account_id', accountId).order('name'),
      db
        .from('quotes')
        .select('*')
        .eq('contact_id', contactId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ])
    if (priceRes.data) setPrices(priceRes.data as QuotePrice[])
    if (!quoteRes.error) setLatest(quoteRes.data as Quote | null)
  }, [accountId, contactId])

  useEffect(() => {
    void load()
  }, [load])

  const mentioned = matchPrices(
    prices ?? [],
    messages
      .filter((m) => m.sender_type === 'customer' && m.content_text)
      .slice(-RECENT_MESSAGES)
      .map((m) => m.content_text)
      .join(' '),
  )

  // The AI reads the chat and picks price-list entries. Quiet on failure when
  // run automatically; the button reports the error.
  async function requestSuggestion(silent: boolean): Promise<SuggestedItem[]> {
    try {
      const res = await fetch('/api/quotes/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversation_id: conversationId }),
      })
      const body = await res.json()
      if (res.ok) return body.items
      if (!silent && body.code !== 'ai_not_configured') toast.error(t('aiFailed'))
    } catch {
      if (!silent) toast.error(t('aiFailed'))
    }
    return []
  }

  // Suggest once per conversation as soon as it opens, so the quote is ready.
  const autoFor = useRef<string | null>(null)
  useEffect(() => {
    if (!canEdit || !prices?.length || latest || autoFor.current === conversationId) return
    autoFor.current = conversationId
    let cancelled = false
    void requestSuggestion(true).then((items) => {
      if (!cancelled) setSuggested(items)
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, canEdit, prices, latest])

  async function buildQuote() {
    // Without AI, a single match is safe to add; several are a choice.
    let items = suggested ?? (mentioned.length === 1 ? [{ priceId: mentioned[0].id, quantity: 1 }] : [])
    setReading(true)
    try {
      if (!suggested) items = await requestSuggestion(false)
    } finally {
      setReading(false)
    }
    setSuggested(null)
    setEditing({ quoteId: null, items })
  }

  function close() {
    setEditing(null)
    void load()
  }

  return (
    <div className="flex flex-col gap-2 border-b border-border bg-card px-3 py-2 text-sm sm:flex-row sm:items-center sm:px-4">
      <div className="flex min-w-0 items-center gap-2 overflow-x-auto whitespace-nowrap empty:hidden sm:flex-1">
        {mentioned.slice(0, 4).map((price) => (
          <span key={price.id} className="rounded-full bg-muted px-3 py-1">
            <strong>{formatMoney(price.unit_price, defaultCurrency)}</strong> {price.name}
          </span>
        ))}
        {!latest && suggested && suggested.length > 0 && (
          <span className="rounded-full border border-dashed border-border px-3 py-1">
            {suggested.map((item) => {
              const price = prices?.find((p) => p.id === item.priceId)
              return price ? `${item.quantity}× ${price.name}` : null
            }).filter(Boolean).join(', ')}
          </span>
        )}
        {latest && (
          <button
            type="button"
            onClick={() => setEditing({ quoteId: latest.id, items: [] })}
            className="rounded-full border border-border px-3 py-1 hover:bg-muted"
          >
            {t('quoteNumber', { number: latest.number })}{' '}
            <strong>
              {formatMoney(quoteTotals(latest.items, latest.discount).total, latest.currency)}
            </strong>{' '}
            · {t(`status.${latest.status}`)}
          </button>
        )}
        {prices?.length === 0 && canEdit && (
          <Link href="/quotes?view=prices" className="text-primary hover:underline">
            {t('registerPrices')}
          </Link>
        )}
      </div>
      {canEdit && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:ml-auto">
          <ScheduleVisit contact={contact} messageCount={messages.length} />
          <Button size="sm" disabled={reading} onClick={buildQuote}>
            <FileText className="size-4" /> {reading ? t('readingChat') : t('buildQuote')}
          </Button>
        </div>
      )}

      <Sheet
        open={!!editing}
        onOpenChange={(open) => !open && close()}
        // A tap outside must not throw away a half-written quote.
        disablePointerDismissal
      >
        <SheetContent className="data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>{t('buildQuote')}</SheetTitle>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
            {editing && (
              <QuoteEditor
                quoteId={editing.quoteId}
                initialContactId={contactId}
                initialItems={editing.items}
                onClose={close}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}
