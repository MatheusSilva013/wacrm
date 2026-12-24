'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { QuoteStatus } from '@/lib/quotes/quotes'

/** Approve / decline / save-as-PDF on the customer's page. */
export function QuoteAnswer({
  token,
  sentAt,
  status: initialStatus,
  expired,
}: {
  token: string
  sentAt: string
  status: QuoteStatus
  expired: boolean
}) {
  const t = useTranslations('Quotes')
  const [status, setStatus] = useState(initialStatus)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const post = (action: 'view' | 'approve' | 'decline') =>
    fetch(`/api/quotes/public/${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, sent_at: sentAt }),
    })

  // Reported from the browser, because WhatsApp fetches the page itself to
  // build the link preview. `?preview` is the team looking at its own quote.
  useEffect(() => {
    if (initialStatus !== 'sent') return
    if (new URLSearchParams(window.location.search).has('preview')) return
    void post('view').catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function answer(action: 'approve' | 'decline') {
    setBusy(true)
    setFailed(false)
    try {
      const res = await post(action)
      if (!res.ok) throw new Error()
      setStatus(action === 'approve' ? 'approved' : 'declined')
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const open = status === 'sent' || status === 'viewed'
  const button = 'rounded-full border border-[#0f4b55] px-5 py-2.5 font-semibold disabled:opacity-50'
  return (
    <div className="mt-8 space-y-3">
      <p role="status" className="font-semibold">
        {status === 'approved' && t('customerApproved')}
        {status === 'declined' && t('customerDeclined')}
        {open && expired && t('customerExpired')}
      </p>
      {failed && (
        <p role="alert" className="text-red-700">
          {t('customerFailed')}
        </p>
      )}
      <div className="flex flex-wrap gap-2 print:hidden">
        {open && !expired && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => answer('approve')}
              className="rounded-full bg-[#26d367] px-5 py-2.5 font-semibold text-[#0b3b45] disabled:opacity-50"
            >
              {t('approve')}
            </button>
            <button type="button" disabled={busy} onClick={() => answer('decline')} className={button}>
              {t('decline')}
            </button>
          </>
        )}
        <button type="button" onClick={() => window.print()} className={button}>
          {t('savePdf')}
        </button>
      </div>
    </div>
  )
}
