import { NextResponse } from 'next/server'
import { agendaScriptUrl, createEvent, parseVisit } from '@/lib/agenda/agenda'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'

/** Whether visits go straight to the calendar or through a prefilled page. */
export async function GET() {
  try {
    await requireRole('agent')
    return NextResponse.json({ connected: agendaScriptUrl() !== null })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * POST a visit, plus the `run_id` of the request it answers: creates the
 * event when the calendar is connected and marks the request as scheduled.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = await request.json().catch(() => null)
    const visit = parseVisit(body)
    if (!visit) return NextResponse.json({ error: 'Invalid visit' }, { status: 400 })

    const url = agendaScriptUrl()
    if (url) {
      try {
        await createEvent(url, visit)
      } catch (err) {
        console.error('[agenda] event not created:', err)
        return NextResponse.json({ error: 'Calendar refused the event' }, { status: 502 })
      }
    }

    if (typeof body.run_id === 'string') {
      const { data: run } = await supabase
        .from('flow_runs')
        .select('vars')
        .eq('id', body.run_id)
        .eq('account_id', accountId)
        .maybeSingle()
      if (run) {
        // Members can only read runs, so the mark needs the admin client.
        const { error } = await supabaseAdmin()
          .from('flow_runs')
          .update({ vars: { ...run.vars, scheduled_at: visit.start } })
          .eq('id', body.run_id)
          .eq('account_id', accountId)
        // The event exists by now; an error here would invite a duplicate.
        if (error) console.error('[agenda] request not marked:', error.message)
      }
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
