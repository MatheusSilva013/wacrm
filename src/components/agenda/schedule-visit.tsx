'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { CalendarPlus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { calendarLink } from '@/lib/agenda/agenda'
import { createClient } from '@/lib/supabase/client'
import type { Contact } from '@/types'

const HOUR_MS = 3_600_000
/** The flow hands off just after its last message, so look a moment later. */
const SETTLE_MS = 1_500

/** What the service flow collected; keys are the `var_key`s of its steps. */
interface VisitRequest {
  id: string
  vars: Partial<
    Record<
      | 'nome' | 'telefone2' | 'servico' | 'outro_servico' | 'endereco' | 'numero'
      | 'data' | 'detalhes' | 'scheduled_at',
      string
    >
  >
}

const joined = (separator: string, ...parts: (string | undefined)[]) =>
  parts.filter(Boolean).join(separator)

/** Books a visit in Google Calendar; stands out while a request is waiting. */
export function ScheduleVisit({
  contact,
  messageCount,
}: {
  contact: Pick<Contact, 'id' | 'name' | 'phone'>
  messageCount: number
}) {
  const t = useTranslations('Agenda')
  const format = useFormatter()
  const [request, setRequest] = useState<VisitRequest | null>(null)
  const [open, setOpen] = useState(false)
  const [connected, setConnected] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let stale = false
    const timer = setTimeout(async () => {
      const { data } = await createClient()
        .from('flow_runs')
        .select('id, vars')
        .eq('contact_id', contact.id)
        .eq('status', 'handed_off')
        .not('vars->>data', 'is', null)
        .order('started_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (!stale && data) setRequest(data as VisitRequest)
    }, SETTLE_MS)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [contact.id, messageCount])

  const scheduledAt = request?.vars.scheduled_at
  const waiting = request && !scheduledAt ? request : null
  const vars = waiting?.vars ?? {}

  async function openDialog() {
    setOpen(true)
    try {
      const res = await fetch('/api/agenda')
      if (!res.ok) throw new Error()
      setConnected((await res.json()).connected)
    } catch {
      toast.error(t('failed'))
      setOpen(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const field = (name: string) => String(form.get(name))
    const start = new Date(field('start'))
    const visit = {
      title: field('title'),
      start: start.toISOString(),
      end: new Date(start.getTime() + Number(field('hours')) * HOUR_MS).toISOString(),
      location: field('location'),
      details: field('details'),
    }
    // Before any await, or the browser blocks the new tab.
    if (!connected) window.open(calendarLink(visit), '_blank', 'noopener')
    setSaving(true)
    try {
      const res = await fetch('/api/agenda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...visit, run_id: waiting?.id }),
      })
      if (!res.ok) throw new Error()
      if (waiting) setRequest({ ...waiting, vars: { ...waiting.vars, scheduled_at: visit.start } })
      setOpen(false)
      if (connected) toast.success(t('saved'))
    } catch {
      toast.error(t('failed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {waiting && (
        <span className="min-w-0 basis-full sm:max-w-64 sm:basis-auto sm:truncate">
          {t.rich('asked', { when: vars.data ?? '', b: (text) => <strong>{text}</strong> })}
        </span>
      )}
      {scheduledAt && (
        <span className="text-muted-foreground">
          {t('scheduled', {
            when: format.dateTime(new Date(scheduledAt), {
              day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            }),
          })}
        </span>
      )}
      <Button size="sm" variant={waiting ? 'default' : 'outline'} onClick={openDialog}>
        <CalendarPlus className="size-4" /> {t('schedule')}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('question')}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="grid gap-3">
            {waiting && (
              <p className="text-sm">
                {t.rich('asked', { when: vars.data ?? '', b: (text) => <strong>{text}</strong> })}
              </p>
            )}
            <div className="grid grid-cols-[1fr_6rem] gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="visit-start">{t('start')}</Label>
                <Input id="visit-start" name="start" type="datetime-local" required />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="visit-hours">{t('hours')}</Label>
                <Input
                  id="visit-hours" name="hours" type="number" inputMode="decimal"
                  min="0.5" max="24" step="0.5" defaultValue="2" required
                />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="visit-title">{t('title')}</Label>
              <Input
                id="visit-title" name="title" required maxLength={200}
                defaultValue={joined(': ', joined(', ', vars.servico, vars.outro_servico), vars.nome ?? contact.name)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="visit-location">{t('location')}</Label>
              <Input
                id="visit-location" name="location" maxLength={500}
                defaultValue={joined(', ', vars.endereco, vars.numero)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="visit-details">{t('details')}</Label>
              <Textarea
                id="visit-details" name="details" rows={3} maxLength={4000}
                defaultValue={joined('\n', vars.detalhes, joined(' / ', contact.phone, vars.telefone2))}
              />
            </div>
            {connected === false && (
              <p className="text-sm text-muted-foreground">{t('notConnected')}</p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                {t('no')}
              </Button>
              <Button type="submit" disabled={saving || connected === null}>
                {t('yes')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
