'use client'

import { use } from 'react'
import { QuoteEditor } from '@/components/quotes/quote-editor'

/** `/quotes/new` (optionally `?contact=<id>`) or an existing quote. */
export default function QuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ contact?: string | string[] }>
}) {
  const { id } = use(params)
  const { contact } = use(searchParams)
  return (
    <QuoteEditor
      key={id}
      quoteId={id === 'new' ? null : id}
      initialContactId={typeof contact === 'string' ? contact : ''}
    />
  )
}
