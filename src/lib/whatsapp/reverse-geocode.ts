const LOOKUP_TIMEOUT_MS = 5_000

/**
 * Street address of a shared location, from OpenStreetMap; null when it
 * cannot be found, so the message is stored with its coordinates only.
 * shortcut: the public server allows 1 request per second, host one or pay for
 * a geocoder if customers ever share locations faster than that.
 */
export async function reverseGeocode(latitude: number, longitude: number): Promise<string | null> {
  const lat = Number(latitude)
  const lon = Number(longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&accept-language=pt-BR&lat=${lat}&lon=${lon}`,
      { headers: { 'User-Agent': 'wacrm/1.0' }, signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) },
    )
    if (!res.ok) return null
    const { address } = await res.json()
    if (!address) return null
    const parts = [
      [address.road, address.house_number].filter(Boolean).join(', '),
      address.suburb ?? address.neighbourhood,
      address.city ?? address.town ?? address.village,
      address.state,
      address.postcode,
    ]
    return parts.filter(Boolean).join(' - ') || null
  } catch {
    return null
  }
}
