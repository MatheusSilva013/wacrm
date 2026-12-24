export interface Visit {
  title: string
  /** ISO instants. */
  start: string
  end: string
  location: string
  details: string
}

const LIMITS = { title: 200, location: 500, details: 4000 }
const SEND_TIMEOUT_MS = 20_000

export function parseVisit(body: unknown): Visit | null {
  const b = body as Record<string, unknown> | null
  const text = (key: keyof typeof LIMITS) =>
    typeof b?.[key] === 'string' ? (b[key] as string).trim().slice(0, LIMITS[key]) : ''
  const start = Date.parse(String(b?.start))
  const end = Date.parse(String(b?.end))
  if (!text('title') || !(end > start)) return null
  return {
    title: text('title'),
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    location: text('location'),
    details: text('details'),
  }
}

/** Google Calendar's "new event" page, already filled in. */
export function calendarLink(visit: Visit): string {
  const stamp = (iso: string) => iso.replace(/[-:]|\.\d+/g, '')
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: 'TEMPLATE',
    text: visit.title,
    dates: `${stamp(visit.start)}/${stamp(visit.end)}`,
    location: visit.location,
    details: visit.details,
  })}`
}

/**
 * The owner's Apps Script (deploy/google-agenda.gs), or null when not set.
 * shortcut: one calendar for the whole server, move it to a per-account
 * setting if a second company ever uses this install.
 */
export function agendaScriptUrl(): string | null {
  const url = process.env.GOOGLE_AGENDA_URL?.trim()
  return url?.startsWith('https://script.google.com/') ? url : null
}

export async function createEvent(url: string, visit: Visit): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(visit),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  })
  // Apps Script answers its own errors with an HTML page and status 200.
  const body = await res.json().catch(() => null)
  if (!res.ok || body?.ok !== true) throw new Error(`Google Agenda answered ${res.status}`)
}
