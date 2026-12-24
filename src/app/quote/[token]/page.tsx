import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { BrandLogo } from '@/components/layout/brand-logo'
import { QuoteAnswer } from '@/components/quotes/quote-answer'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import {
  formatMoney,
  isExpired,
  lineTotal,
  quoteTotals,
  type Quote,
  type QuoteItemKind,
} from '@/lib/quotes/quotes'

// The token is in the URL, so it must not leak through Referer.
export const metadata: Metadata = {
  title: { absolute: 'SuperClean' },
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
}

const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** The quote as the customer sees it. Everything rendered here is public. */
export default async function PublicQuotePage({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  const { token } = await params
  if (!UUID_RE.test(token)) notFound()
  const { data, error } = await supabaseAdmin()
    .from('quotes')
    .select(
      'number, title, items, discount, currency, hide_prices, notes, warranty, payment_terms, valid_until, status, sent_at, public_token, contact:contacts(name)',
    )
    .eq('public_token', token)
    .neq('status', 'draft')
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) notFound()

  const quote = data as unknown as Quote
  const t = await getTranslations('Quotes')
  const totals = quoteTotals(quote.items, quote.discount)
  const money = (value: number) => formatMoney(value, quote.currency)

  const section = (kind: QuoteItemKind, total: number) => {
    const items = quote.items.filter((item) => item.kind === kind)
    if (!items.length) return null
    return (
      <section className="mt-6">
        <h2 className="flex justify-between border-b border-[#d3e3e7] pb-1 font-semibold">
          {t(kind)}
          {!quote.hide_prices && <span>{money(total)}</span>}
        </h2>
        {items.map((item, i) => (
          <div key={i} className="flex justify-between gap-4 py-2">
            <div className="min-w-0">
              <p>
                {Number(item.quantity) !== 1 && `${item.quantity} × `}
                {item.name}
              </p>
              {item.description && (
                <p className="text-sm text-[#4c6a72]">{item.description}</p>
              )}
            </div>
            {!quote.hide_prices && <span>{money(lineTotal(item))}</span>}
          </div>
        ))}
      </section>
    )
  }

  return (
    <main className="min-h-screen bg-[#edf5f7] p-4 text-[#0b3b45] print:bg-white print:p-0">
      <article className="mx-auto max-w-xl overflow-hidden rounded-3xl border border-[#d3e3e7] bg-white print:border-0">
        <header className="border-b-4 border-[#0f4b55] px-6 py-4">
          <BrandLogo />
        </header>
        <div className="p-6">
          <h1 className="text-2xl font-bold">
            {t('quoteNumber', { number: quote.number })}
          </h1>
          <p>{quote.title}</p>
          {quote.contact?.name && (
            <p className="text-sm text-[#4c6a72]">
              {t('forCustomer', { name: quote.contact.name })}
            </p>
          )}

          {section('product', totals.products)}
          {section('labor', totals.labor)}

          <div className="mt-6 border-t border-[#d3e3e7] pt-3">
            {quote.discount > 0 && (
              <p className="flex justify-between">
                {t('discount')} <span>- {money(quote.discount)}</span>
              </p>
            )}
            <p className="flex justify-between text-xl font-bold">
              {t('total')} <span>{money(totals.total)}</span>
            </p>
          </div>

          <dl className="mt-6 space-y-2 text-sm">
            {[
              [t('notes'), quote.notes],
              [t('warranty'), quote.warranty],
              [t('paymentTerms'), quote.payment_terms],
              [
                t('validUntil'),
                quote.valid_until?.split('-').reverse().join('/') ?? null,
              ],
            ].map(
              ([label, value]) =>
                value && (
                  <div key={label}>
                    <dt className="font-semibold">{label}</dt>
                    <dd className="whitespace-pre-wrap">{value}</dd>
                  </div>
                ),
            )}
          </dl>

          <QuoteAnswer
            token={token}
            sentAt={quote.sent_at ?? ''}
            status={quote.status}
            expired={isExpired(quote.valid_until)}
          />
        </div>
      </article>
    </main>
  )
}
