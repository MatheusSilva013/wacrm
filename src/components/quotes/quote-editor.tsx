'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/hooks/use-auth'
import { useCan } from '@/hooks/use-can'
import { CONTACT_PICKER_LIMIT, withSelectedContact } from '@/lib/contacts/contact-picker'
import { contactSearchFilter } from '@/lib/contacts/search-filter'
import {
  formatMoney,
  quoteTotals,
  type Quote,
  type QuoteItemKind,
  type QuotePrice,
  type QuoteStatus,
} from '@/lib/quotes/quotes'
import type { SuggestedItem } from '@/lib/quotes/suggest'
import { createClient } from '@/lib/supabase/client'

type ContactOption = { id: string; name: string | null; phone: string }

/** Numbers stay as typed until they are saved. */
interface DraftItem {
  key: string
  kind: QuoteItemKind
  name: string
  description: string
  quantity: string
  unit_price: string
}

interface Draft {
  contact_id: string
  title: string
  items: DraftItem[]
  discount: string
  notes: string
  warranty: string
  payment_terms: string
  valid_until: string
  hide_prices: boolean
}

const QUOTE_COLUMNS = '*, contact:contacts(id, name, phone)'
const DEFAULT_VALID_DAYS = 7

function newItem(kind: QuoteItemKind, price?: QuotePrice): DraftItem {
  return {
    key: crypto.randomUUID(),
    kind,
    name: price?.name ?? '',
    description: price?.description ?? '',
    quantity: '1',
    unit_price: price ? String(price.unit_price) : '',
  }
}

function toDraft(quote: Quote): Draft {
  return {
    contact_id: quote.contact_id ?? '',
    title: quote.title,
    items: quote.items.map((item) => ({
      ...item,
      key: crypto.randomUUID(),
      quantity: String(item.quantity),
      unit_price: String(item.unit_price),
    })),
    discount: quote.discount ? String(quote.discount) : '',
    notes: quote.notes ?? '',
    warranty: quote.warranty ?? '',
    payment_terms: quote.payment_terms ?? '',
    valid_until: quote.valid_until ?? '',
    hide_prices: quote.hide_prices,
  }
}

function toItems(items: DraftItem[]) {
  return items.map(({ kind, name, description, quantity, unit_price }) => ({
    kind,
    name: name.trim(),
    description: description.trim(),
    quantity: Number(quantity) || 0,
    unit_price: Number(unit_price) || 0,
  }))
}

export function QuoteEditor({
  quoteId,
  initialContactId,
  initialItems,
  onClose,
}: {
  quoteId: string | null
  initialContactId: string
  /** Price-list entries a new quote starts with. */
  initialItems?: SuggestedItem[]
  /** Set when the editor is a side sheet, not a page of its own. */
  onClose?: () => void
}) {
  const t = useTranslations('Quotes')
  const router = useRouter()
  const canEdit = useCan('send-messages')
  const { accountId, user, defaultCurrency } = useAuth()
  const [quote, setQuote] = useState<Quote | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [prices, setPrices] = useState<QuotePrice[]>([])
  const [contacts, setContacts] = useState<ContactOption[]>([])
  const [picked, setPicked] = useState<ContactOption | null>(null)
  const [search, setSearch] = useState('')

  useEffect(() => {
    if (!accountId) return
    let cancelled = false
    void (async () => {
      const db = createClient()
      const [priceRes, quoteRes, contactRes] = await Promise.all([
        db.from('quote_prices').select('*').eq('account_id', accountId).order('name'),
        // A new quote starts from the last one's terms, which rarely change.
        quoteId
          ? db.from('quotes').select(QUOTE_COLUMNS).eq('id', quoteId).maybeSingle()
          : db
              .from('quotes')
              .select(QUOTE_COLUMNS)
              .eq('account_id', accountId)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle(),
        !quoteId && initialContactId
          ? db.from('contacts').select('id, name, phone').eq('id', initialContactId).maybeSingle()
          : null,
      ])
      if (cancelled) return
      const found = quoteRes.data as Quote | null
      if (priceRes.error || quoteRes.error || (quoteId && !found)) {
        setFailed(true)
        return
      }
      setPrices(priceRes.data as QuotePrice[])
      if (quoteId && found) {
        setQuote(found)
        setDraft(toDraft(found))
        setPicked(found.contact ?? null)
        return
      }
      const validUntil = new Date()
      validUntil.setDate(validUntil.getDate() + DEFAULT_VALID_DAYS)
      setPicked(contactRes?.data ?? null)
      const suggested = (initialItems ?? []).flatMap(({ priceId, quantity }) => {
        const price = (priceRes.data as QuotePrice[]).find((p) => p.id === priceId)
        return price ? [{ ...newItem(price.kind, price), quantity: String(quantity) }] : []
      })
      setDraft({
        contact_id: contactRes?.data?.id ?? '',
        title: suggested.map((item) => item.name).join(', ').slice(0, 200),
        items: suggested,
        discount: '',
        notes: '',
        warranty: found?.warranty ?? '',
        payment_terms: found?.payment_terms ?? '',
        // sv-SE formats a local date as YYYY-MM-DD.
        valid_until: validUntil.toLocaleDateString('sv-SE'),
        hide_prices: found?.hide_prices ?? false,
      })
    })()
    return () => {
      cancelled = true
    }
  }, [accountId, quoteId, initialContactId, initialItems])

  useEffect(() => {
    if (!accountId) return
    let cancelled = false
    const timer = setTimeout(
      async () => {
        let query = createClient()
          .from('contacts')
          .select('id, name, phone')
          .eq('account_id', accountId)
          .order('name')
          .limit(CONTACT_PICKER_LIMIT)
        const filter = contactSearchFilter(search)
        if (filter) query = query.or(filter)
        const { data } = await query
        if (!cancelled && data) setContacts(data)
      },
      search ? 250 : 0,
    )
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [accountId, search])

  if (failed) return <p role="alert">{t('loadFailed')}</p>
  if (!draft) return <p className="text-muted-foreground">{t('loading')}</p>

  const status: QuoteStatus = quote?.status ?? 'draft'
  const answered = status === 'approved' || status === 'declined'
  const locked = !canEdit || busy || answered
  const currency = quote?.currency ?? defaultCurrency
  const totals = quoteTotals(toItems(draft.items), Number(draft.discount) || 0)
  const money = (value: number) => formatMoney(value, currency)
  const link = quote
    ? `${process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, '') || window.location.origin}/quote/${quote.public_token}`
    : ''
  const localLink = /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(link || `${window.location.origin}/`)

  const change = (patch: Partial<Draft>) => {
    setDraft({ ...draft, ...patch })
    setDirty(true)
  }
  const changeItem = (key: string, patch: Partial<DraftItem>) =>
    change({ items: draft.items.map((item) => (item.key === key ? { ...item, ...patch } : item)) })

  async function update(patch: Record<string, unknown>): Promise<Quote | null> {
    const { data, error } = await createClient()
      .from('quotes')
      .update(patch)
      .eq('id', quote!.id)
      // The customer may have answered since this page loaded.
      .eq('status', status)
      .select(QUOTE_COLUMNS)
      .maybeSingle()
    if (error || !data) {
      toast.error(t(error ? 'saveFailed' : 'changedMeanwhile'))
      return null
    }
    setQuote(data as Quote)
    return data as Quote
  }

  async function save(): Promise<Quote | null> {
    if (!draft || !draft.title.trim() || !draft.items.length || draft.items.some((i) => !i.name.trim())) {
      toast.error(t('incomplete'))
      return null
    }
    const row = {
      contact_id: draft.contact_id || null,
      title: draft.title.trim(),
      items: toItems(draft.items),
      discount: Number(draft.discount) || 0,
      notes: draft.notes.trim() || null,
      warranty: draft.warranty.trim() || null,
      payment_terms: draft.payment_terms.trim() || null,
      valid_until: draft.valid_until || null,
      hide_prices: draft.hide_prices,
      // An edited quote has to be sent again before it can be approved.
      status: 'draft',
    }
    let saved: Quote | null
    if (quote) {
      saved = await update(row)
    } else {
      const { data, error } = await createClient()
        .from('quotes')
        .insert({ ...row, account_id: accountId, user_id: user?.id, currency })
        .select(QUOTE_COLUMNS)
        .single()
      if (error) toast.error(t('saveFailed'))
      saved = data as Quote | null
      if (saved) setQuote(saved)
    }
    if (saved) setDirty(false)
    return saved
  }

  async function run(action: () => Promise<void>) {
    setBusy(true)
    try {
      await action()
    } catch {
      toast.error(t('saveFailed'))
    } finally {
      setBusy(false)
    }
  }

  const handleSave = () =>
    run(async () => {
      const saved = await save()
      if (!saved) return
      toast.success(t('saved'))
      if (!quoteId && !onClose) router.replace(`/quotes/${saved.id}`)
    })

  const handleSend = () =>
    run(async () => {
      if (!quote) return
      // The link must already work when the message arrives.
      const before = { status, sent_at: quote.sent_at, viewed_at: quote.viewed_at }
      const sent = await update({
        status: 'sent',
        sent_at: new Date().toISOString(),
        viewed_at: null,
      })
      if (!sent) return
      const res = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contact_id: sent.contact_id,
          message_type: 'text',
          content_text: t('whatsappMessage', {
            name: sent.contact?.name ?? '',
            number: sent.number,
            total: money(totals.total),
            link,
          }),
        }),
      }).catch(() => null)
      if (res?.ok) {
        toast.success(t('sentToast'))
        return
      }
      const body = await res?.json().catch(() => null)
      toast.error(body?.error ?? t('sendFailed'))
      const { data } = await createClient()
        .from('quotes')
        .update(before)
        .eq('id', quote.id)
        .eq('status', 'sent')
        .select(QUOTE_COLUMNS)
        .maybeSingle()
      if (data) setQuote(data as Quote)
    })

  const setStatus = (next: QuoteStatus) =>
    run(async () => {
      await update({
        status: next,
        answered_at: next === 'draft' ? null : new Date().toISOString(),
      })
    })

  const handleDelete = () =>
    run(async () => {
      if (!quote || !window.confirm(t('confirmDelete'))) return
      const { error } = await createClient()
        .from('quotes')
        .delete()
        .eq('id', quote.id)
        .select('id')
        .single()
      if (error) toast.error(t('saveFailed'))
      else if (onClose) onClose()
      else router.push('/quotes')
    })

  const items = (kind: QuoteItemKind) => (
    <section className="space-y-2">
      <h2 className="flex justify-between font-semibold">
        {t(kind)} <span>{money(kind === 'product' ? totals.products : totals.labor)}</span>
      </h2>
      {draft.items
        .filter((item) => item.kind === kind)
        .map((item) => (
          <div key={item.key} className="flex flex-wrap items-center gap-2">
            <Input
              className="min-w-52 flex-1"
              maxLength={200}
              aria-label={t('itemName')}
              placeholder={t('itemName')}
              value={item.name}
              onChange={(e) => changeItem(item.key, { name: e.target.value })}
            />
            <Input
              className="min-w-52 flex-1"
              maxLength={500}
              aria-label={t('itemDescription')}
              placeholder={t('itemDescription')}
              value={item.description}
              onChange={(e) => changeItem(item.key, { description: e.target.value })}
            />
            <Input
              className="w-20"
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              aria-label={t('quantity')}
              value={item.quantity}
              onChange={(e) => changeItem(item.key, { quantity: e.target.value })}
            />
            <Input
              className="w-28"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              aria-label={t('unitPrice')}
              placeholder={t('unitPrice')}
              value={item.unit_price}
              onChange={(e) => changeItem(item.key, { unit_price: e.target.value })}
            />
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('removeItem', { name: item.name })}
              onClick={() => change({ items: draft.items.filter((i) => i.key !== item.key) })}
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
      <div className="flex flex-wrap gap-2">
        <select
          aria-label={t('addFromPrices')}
          value=""
          onChange={(e) => {
            const price = prices.find((p) => p.id === e.target.value)
            if (price) change({ items: [...draft.items, newItem(kind, price)] })
          }}
          className="h-8 rounded-lg border border-border bg-muted px-2 text-sm"
        >
          <option value="">{t('addFromPrices')}</option>
          {prices
            .filter((price) => price.kind === kind)
            .map((price) => (
              <option key={price.id} value={price.id}>
                {price.name} · {money(price.unit_price)}
              </option>
            ))}
        </select>
        <Button
          size="sm"
          variant="outline"
          onClick={() => change({ items: [...draft.items, newItem(kind)] })}
        >
          {t('addItem')}
        </Button>
      </div>
    </section>
  )

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        {!onClose && (
          <Link href="/quotes" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            {t('back')}
          </Link>
        )}
        <h1 className="text-lg font-semibold">
          {quote ? t('quoteNumber', { number: quote.number }) : t('newQuote')}
        </h1>
        <Badge variant="outline">{t(`status.${status}`)}</Badge>
      </div>

      <fieldset disabled={locked} className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="quote-contact">{t('contact')}</Label>
            <Input
              aria-label={t('searchContact')}
              placeholder={t('searchContact')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              id="quote-contact"
              value={draft.contact_id}
              onChange={(e) => {
                setPicked(contacts.find((c) => c.id === e.target.value) ?? null)
                change({ contact_id: e.target.value })
              }}
              className="h-9 rounded-lg border border-border bg-muted px-2 text-sm"
            >
              <option value="">{t('noContact')}</option>
              {withSelectedContact(contacts, picked).map((contact) => (
                <option key={contact.id} value={contact.id}>
                  {contact.name || contact.phone}
                </option>
              ))}
            </select>
          </div>
          <div className="grid content-start gap-2">
            <Label htmlFor="quote-title">{t('service')}</Label>
            <Input
              id="quote-title"
              maxLength={200}
              placeholder={t('servicePlaceholder')}
              value={draft.title}
              onChange={(e) => change({ title: e.target.value })}
            />
          </div>
        </div>

        {items('product')}
        {items('labor')}

        <div className="flex flex-wrap items-end justify-between gap-4 border-t border-border pt-4">
          <div className="grid gap-2">
            <Label htmlFor="quote-discount">{t('discount')}</Label>
            <Input
              id="quote-discount"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              className="w-32"
              value={draft.discount}
              onChange={(e) => change({ discount: e.target.value })}
            />
          </div>
          <p className="text-2xl font-bold">
            {t('total')} {money(totals.total)}
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="quote-valid">{t('validUntil')}</Label>
            <Input
              id="quote-valid"
              type="date"
              value={draft.valid_until}
              onChange={(e) => change({ valid_until: e.target.value })}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="quote-payment">{t('paymentTerms')}</Label>
            <Input
              id="quote-payment"
              maxLength={300}
              value={draft.payment_terms}
              onChange={(e) => change({ payment_terms: e.target.value })}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="quote-warranty">{t('warranty')}</Label>
            <Textarea
              id="quote-warranty"
              maxLength={2000}
              value={draft.warranty}
              onChange={(e) => change({ warranty: e.target.value })}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="quote-notes">{t('notes')}</Label>
            <Textarea
              id="quote-notes"
              maxLength={2000}
              value={draft.notes}
              onChange={(e) => change({ notes: e.target.value })}
            />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.hide_prices}
            onChange={(e) => change({ hide_prices: e.target.checked })}
          />
          {t('hidePrices')}
        </label>
      </fieldset>

      {localLink && <p className="text-sm text-muted-foreground">{t('localLink')}</p>}
      <div className="flex flex-wrap gap-2">
        {!answered && (
          <Button disabled={locked || (!!quote && !dirty)} onClick={handleSave}>
            {t('save')}
          </Button>
        )}
        {quote && !answered && (
          <>
            <Button disabled={locked || dirty || !quote.contact_id} onClick={handleSend}>
              {t('sendWhatsapp')}
            </Button>
            <Button variant="outline" disabled={locked || dirty} onClick={() => setStatus('approved')}>
              {t('markApproved')}
            </Button>
            <Button variant="outline" disabled={locked || dirty} onClick={() => setStatus('declined')}>
              {t('markDeclined')}
            </Button>
          </>
        )}
        {quote && status !== 'draft' && (
          <a
            href={`/quote/${quote.public_token}?preview`}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ variant: 'outline' })}
          >
            {t('openCustomerPage')}
          </a>
        )}
        {answered && (
          <Button variant="outline" disabled={!canEdit || busy} onClick={() => setStatus('draft')}>
            {t('reopen')}
          </Button>
        )}
        {quote && (
          <Button variant="destructive" disabled={!canEdit || busy} onClick={handleDelete}>
            {t('delete')}
          </Button>
        )}
      </div>
    </div>
  )
}
