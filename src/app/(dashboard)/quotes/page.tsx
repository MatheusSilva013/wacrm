'use client'

import { use, useEffect, useState } from 'react'
import Link from 'next/link'
import { useFormatter, useTranslations } from 'next-intl'
import { Plus } from 'lucide-react'
import { QuotePrices } from '@/components/quotes/quote-prices'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { useAuth } from '@/hooks/use-auth'
import { useCan } from '@/hooks/use-can'
import {
  formatMoney,
  QUOTE_STATUSES,
  quoteTotals,
  type Quote,
  type QuoteStatus,
} from '@/lib/quotes/quotes'
import { createClient } from '@/lib/supabase/client'

type View = QuoteStatus | 'all' | 'prices'

export default function QuotesPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>
}) {
  const t = useTranslations('Quotes')
  const format = useFormatter()
  const canEdit = useCan('send-messages')
  const { accountId, defaultCurrency } = useAuth()
  const [quotes, setQuotes] = useState<Quote[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [view, setView] = useState<View>(use(searchParams).view === 'prices' ? 'prices' : 'all')

  useEffect(() => {
    if (!accountId) return
    let cancelled = false
    void (async () => {
      const { data, error } = await createClient()
        .from('quotes')
        .select('*, contact:contacts(id, name, phone)')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        // shortcut: newest 500 only, add paging when an account gets there
        .limit(500)
      if (cancelled) return
      if (error) setFailed(true)
      else setQuotes(data as Quote[])
    })()
    return () => {
      cancelled = true
    }
  }, [accountId])

  const total = (quote: Quote) => quoteTotals(quote.items, quote.discount).total
  const month = new Date().toISOString().slice(0, 7)
  const thisMonth = (quotes ?? []).filter(
    (q) => q.created_at.startsWith(month) && q.currency === defaultCurrency,
  )
  const sum = (list: Quote[]) =>
    formatMoney(
      list.reduce((acc, quote) => acc + total(quote), 0),
      defaultCurrency,
    )
  const shown = (quotes ?? []).filter((q) => view === 'all' || q.status === view)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(['all', ...QUOTE_STATUSES, 'prices'] as View[]).map((option) => (
          <Button
            key={option}
            size="sm"
            variant={view === option ? 'default' : 'outline'}
            aria-pressed={view === option}
            onClick={() => setView(option)}
          >
            {option === 'all' || option === 'prices' ? t(option) : t(`status.${option}`)}
          </Button>
        ))}
        {canEdit && (
          <Link href="/quotes/new" className={buttonVariants({ size: 'sm', className: 'ml-auto' })}>
            <Plus className="size-4" /> {t('newQuote')}
          </Link>
        )}
      </div>

      {view === 'prices' ? (
        <QuotePrices />
      ) : failed ? (
        <p role="alert">{t('loadFailed')}</p>
      ) : !quotes ? (
        <p className="text-muted-foreground">{t('loading')}</p>
      ) : (
        <>
          <dl className="flex flex-wrap gap-6">
            {[
              [t('quotedThisMonth'), sum(thisMonth)],
              [t('approvedThisMonth'), sum(thisMonth.filter((q) => q.status === 'approved'))],
              [t('viewedNoAnswer'), String(quotes.filter((q) => q.status === 'viewed').length)],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="text-xl font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          {shown.length === 0 && <p className="text-muted-foreground">{t('empty')}</p>}
          <ul className="divide-y divide-border">
            {shown.map((quote) => (
              <li key={quote.id}>
                <Link href={`/quotes/${quote.id}`} className="flex items-center gap-4 py-3 hover:bg-muted">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">
                      {quote.contact?.name || quote.contact?.phone || t('noContact')}
                    </p>
                    <p className="truncate text-sm text-muted-foreground">
                      {t('quoteNumber', { number: quote.number })} · {quote.title} ·{' '}
                      {format.dateTime(new Date(quote.created_at), { dateStyle: 'short' })}
                    </p>
                  </div>
                  <span>{formatMoney(total(quote), quote.currency)}</span>
                  <Badge variant="outline">{t(`status.${quote.status}`)}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
