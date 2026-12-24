export interface StreetRoute {
  coords: [number, number][]
  meters: number
  walkSec: number
}

const WALK_SPEED_MPS = 1.2
const OSRM_FOOT_URL = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot'
const routeCache = new Map<string, StreetRoute>()

function cacheKey(fromLat: number, fromLng: number, toLat: number, toLng: number): string {
  return `${fromLat.toFixed(5)},${fromLng.toFixed(5)}->${toLat.toFixed(5)},${toLng.toFixed(5)}`
}

/**
 * Fetches a real street-following pedestrian route from OSRM (OpenStreetMap foot profile).
 * Returns null on timeout/offline so callers can fall back to the bundled campus graph.
 */
export async function fetchStreetWalkingRoute(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  signal?: AbortSignal,
): Promise<StreetRoute | null> {
  const key = cacheKey(from.lat, from.lng, to.lat, to.lng)
  const cached = routeCache.get(key)
  if (cached) return cached

  const url = `${OSRM_FOOT_URL}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`
  const timeoutSignal = AbortSignal.timeout(4000)
  const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal

  try {
    const response = await fetch(url, { signal: combined })
    if (!response.ok) return null
    const payload = (await response.json()) as {
      code?: string
      routes?: Array<{
        distance?: number
        geometry?: { coordinates?: Array<[number, number]> }
      }>
    }
    const first = payload.routes?.[0]
    const rawCoords = first?.geometry?.coordinates
    if (payload.code !== 'Ok' || !Array.isArray(rawCoords) || rawCoords.length < 2) {
      return null
    }
    const coords: [number, number][] = rawCoords.map(([lng, lat]) => [lat, lng])
    const meters = Math.round(first?.distance ?? 0)
    const result: StreetRoute = {
      coords,
      meters,
      walkSec: Math.round(meters / WALK_SPEED_MPS),
    }
    routeCache.set(key, result)
    return result
  } catch {
    return null
  }
}
