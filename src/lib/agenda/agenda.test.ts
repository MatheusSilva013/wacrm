import { afterEach, expect, it, vi } from 'vitest'
import { calendarLink, createEvent, parseVisit } from './agenda'

afterEach(() => vi.unstubAllGlobals())
const visit = {
  title: 'Sofá: Ana',
  start: '2026-12-26T12:00:00.000Z',
  end: '2026-12-26T14:00:00.000Z',
  location: 'Rua Azul, 12',
  details: 'Tecido & mancha',
}

it('accepts a complete visit and refuses one without title or with end before start', () => {
  expect(parseVisit(visit)).toEqual(visit)
  expect(parseVisit({ ...visit, title: ' ' })).toBeNull()
  expect(parseVisit({ ...visit, end: visit.start })).toBeNull()
  expect(parseVisit({ ...visit, start: 'sábado' })).toBeNull()
  expect(parseVisit(null)).toBeNull()
})

it('fills in the Google Calendar page', () => {
  const params = new URL(calendarLink(visit)).searchParams
  expect(params.get('dates')).toBe('20261226T120000Z/20261226T140000Z')
  expect(params.get('details')).toBe('Tecido & mancha')
})

it('only counts the event as created when the script says so', async () => {
  const answer = (body: string) =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body)))
  answer('{"ok":true}')
  await expect(createEvent('https://script.google.com/x', visit)).resolves.toBeUndefined()
  answer('<html>Authorization needed</html>')
  await expect(createEvent('https://script.google.com/x', visit)).rejects.toThrow()
})
