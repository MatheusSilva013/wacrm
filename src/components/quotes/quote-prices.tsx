'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/hooks/use-auth'
import { useCan } from '@/hooks/use-can'
import { formatMoney, type QuoteItemKind, type QuotePrice } from '@/lib/quotes/quotes'
import { createClient } from '@/lib/supabase/client'

const EMPTY = { kind: 'labor' as QuoteItemKind, name: '', description: '', unit_price: '' }

/** The account's price list, which the quote editor picks items from. */
export function QuotePrices() {
  const t = useTranslations('Quotes')
  const canEdit = useCan('send-messages')
  const { accountId, defaultCurrency } = useAuth()
  const [prices, setPrices] = useState<QuotePrice[]>([])
  const [draft, setDraft] = useState(EMPTY)
  const [editingId, setEditingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!accountId) return
    const { data, error } = await createClient()
      .from('quote_prices')
      .select('*')
      .eq('account_id', accountId)
      .order('name')
    if (error) toast.error(t('loadFailed'))
    else setPrices(data as QuotePrice[])
  }, [accountId, t])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  async function save(event: React.FormEvent) {
    event.preventDefault()
    const row = {
      kind: draft.kind,
      name: draft.name.trim(),
      description: draft.description.trim() || null,
      unit_price: Number(draft.unit_price),
    }
    const table = createClient().from('quote_prices')
    const { error } = await (editingId
      ? table.update(row).eq('id', editingId).select('id').single()
      : table.insert({ ...row, account_id: accountId }).select('id').single())
    if (error) {
      toast.error(t('saveFailed'))
      return
    }
    setDraft(EMPTY)
    setEditingId(null)
    await load()
  }

  async function remove(id: string) {
    const { error } = await createClient()
      .from('quote_prices')
      .delete()
      .eq('id', id)
      .select('id')
      .single()
    if (error) toast.error(t('saveFailed'))
    if (id === editingId) {
      setDraft(EMPTY)
      setEditingId(null)
    }
    await load()
  }

  return (
    <div className="space-y-4">
      {canEdit && (
        <form onSubmit={save} className="flex flex-wrap items-center gap-2">
          <select
            aria-label={t('kind')}
            value={draft.kind}
            onChange={(e) => setDraft({ ...draft, kind: e.target.value as QuoteItemKind })}
            className="h-9 rounded-lg border border-border bg-muted px-2 text-sm"
          >
            <option value="labor">{t('labor')}</option>
            <option value="product">{t('product')}</option>
          </select>
          <Input
            required
            maxLength={200}
            className="w-52"
            aria-label={t('itemName')}
            placeholder={t('itemName')}
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
          <Input
            maxLength={500}
            className="w-64"
            aria-label={t('itemDescription')}
            placeholder={t('itemDescription')}
            value={draft.description}
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
          />
          <Input
            required
            type="number"
            inputMode="decimal"
            min="0"
            max="999999999"
            step="0.01"
            className="w-32"
            aria-label={t('unitPrice')}
            placeholder={t('unitPrice')}
            value={draft.unit_price}
            onChange={(e) => setDraft({ ...draft, unit_price: e.target.value })}
          />
          <Button type="submit">{editingId ? t('save') : t('addPrice')}</Button>
        </form>
      )}
      {prices.length === 0 && <p className="text-muted-foreground">{t('noPrices')}</p>}
      <ul className="divide-y divide-border">
        {prices.map((price) => (
          <li key={price.id} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p>{price.name}</p>
              <p className="text-sm text-muted-foreground">
                {t(price.kind)}
                {price.description && ` · ${price.description}`}
              </p>
            </div>
            <span>{formatMoney(price.unit_price, defaultCurrency)}</span>
            {canEdit && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditingId(price.id)
                    setDraft({
                      kind: price.kind,
                      name: price.name,
                      description: price.description ?? '',
                      unit_price: String(price.unit_price),
                    })
                  }}
                >
                  {t('edit')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('removeItem', { name: price.name })}
                  onClick={() => remove(price.id)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
