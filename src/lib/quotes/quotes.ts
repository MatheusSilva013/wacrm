import { APP_FORMAT_LOCALE } from '@/lib/i18n/format-locale'

export type QuoteItemKind = 'product' | 'labor'
export type QuoteStatus = 'draft' | 'sent' | 'viewed' | 'approved' | 'declined'

export const QUOTE_STATUSES: QuoteStatus[] = [
  'draft',
  'sent',
  'viewed',
  'approved',
  'declined',
]

export interface QuoteItem {
  kind: QuoteItemKind
  name: string
  description: string
  quantity: number
  unit_price: number
}

export interface QuotePrice {
  id: string
  kind: QuoteItemKind
  name: string
  description: string | null
  unit_price: number
}

export interface Quote {
  id: string
  account_id: string
  number: number
  contact_id: string | null
  title: string
  items: QuoteItem[]
  discount: number
  currency: string
  notes: string | null
  warranty: string | null
  payment_terms: string | null
  valid_until: string | null
  hide_prices: boolean
  status: QuoteStatus
  public_token: string
  sent_at: string | null
  viewed_at: string | null
  answered_at: string | null
  created_at: string
  contact?: { id: string; name: string | null; phone: string } | null
}

const cents = (value: unknown) => Math.round((Number(value) || 0) * 100)

export function lineTotal(item: Pick<QuoteItem, 'quantity' | 'unit_price'>): number {
  return Math.round((Number(item.quantity) || 0) * cents(item.unit_price)) / 100
}

/** Totals are summed in cents, and a discount never takes them below zero. */
export function quoteTotals(items: QuoteItem[], discount: number) {
  const sum = (kind: QuoteItemKind) =>
    items
      .filter((item) => item.kind === kind)
      .reduce((total, item) => total + cents(lineTotal(item)), 0)
  const products = sum('product')
  const labor = sum('labor')
  return {
    products: products / 100,
    labor: labor / 100,
    total: Math.max(0, products + labor - cents(discount)) / 100,
  }
}

/** Like formatCurrency, but with cents. */
export function formatMoney(value: number, currency: string): string {
  return new Intl.NumberFormat(APP_FORMAT_LOCALE, {
    style: 'currency',
    currency,
  }).format(value)
}

/** Valid through the end of its last day in every time zone. */
export function isExpired(validUntil: string | null, now = Date.now()): boolean {
  return !!validUntil && now > Date.parse(`${validUntil}T23:59:59-12:00`)
}
