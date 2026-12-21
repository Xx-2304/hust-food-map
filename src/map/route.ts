import type { CampusNode, PathEdge, Walk } from '../discovery/types'

export const WALK_SPEED_MPS = 1.2
const EARTH_RADIUS_M = 6371000

function addEdge(
  adjacency: Map<string, Map<string, number>>,
  from: string,
  to: string,
  meters: number,
): void {
  let neighbors = adjacency.get(from)
  if (!neighbors) {
    neighbors = new Map<string, number>()
    adjacency.set(from, neighbors)
  }
  const existing = neighbors.get(to)
  if (existing === undefined || meters < existing) {
    neighbors.set(to, meters)
  }
}

export function route(paths: PathEdge[], from: string, to: string): Walk | null {
  if (from === to) {
    return { nodes: [from], meters: 0, walkSec: 0 }
  }

  const adjacency = new Map<string, Map<string, number>>()
  for (const edge of paths) {
    if (!Number.isFinite(edge.meters) || edge.meters < 0) continue
    addEdge(adjacency, edge.node_a, edge.node_b, edge.meters)
    addEdge(adjacency, edge.node_b, edge.node_a, edge.meters)
  }

  if (!adjacency.has(from) || !adjacency.has(to)) {
    return null
  }

  const dist = new Map<string, number>([[from, 0]])
  const prev = new Map<string, string>()
  const visited = new Set<string>()
  const candidates = new Set<string>([from])

  while (candidates.size > 0) {
    let current: string | null = null
    let bestDist = Infinity

    for (const node of candidates) {
      const d = dist.get(node) ?? Infinity
      if (d < bestDist || (d === bestDist && current !== null && node < current)) {
        current = node
        bestDist = d
      }
    }

    if (current === null || !Number.isFinite(bestDist)) break
    if (current === to) break

    candidates.delete(current)
    visited.add(current)

    const neighbors = adjacency.get(current)
    if (!neighbors) continue

    for (const [next, weight] of neighbors) {
      if (visited.has(next)) continue
      const candidateDist = bestDist + weight
      const existingDist = dist.get(next)
      if (existingDist === undefined || candidateDist < existingDist) {
        dist.set(next, candidateDist)
        prev.set(next, current)
        candidates.add(next)
      }
    }
  }

  const meters = dist.get(to)
  if (meters === undefined) {
    return null
  }

  const nodes: string[] = []
  let cursor: string | undefined = to
  while (cursor !== undefined) {
    nodes.push(cursor)
    if (cursor === from) break
    cursor = prev.get(cursor)
  }
  nodes.reverse()

  if (nodes[0] !== from) {
    return null
  }

  return {
    nodes,
    meters,
    walkSec: Math.round(meters / WALK_SPEED_MPS),
  }
}

export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return EARTH_RADIUS_M * c
}

export function nearestOrigin(
  nodes: CampusNode[],
  lat: number,
  lng: number,
  maxMeters = 1500,
): string | null {
  let bestNode: string | null = null
  let bestMeters = Infinity

  for (const node of nodes) {
    if (node.kind !== 'CLASSROOM' && node.kind !== 'GATE') continue
    const meters = haversineMeters(lat, lng, node.lat, node.lng)
    if (meters < bestMeters || (meters === bestMeters && bestNode !== null && node.node < bestNode)) {
      bestMeters = meters
      bestNode = node.node
    }
  }

  if (bestNode === null || bestMeters > maxMeters) {
    return null
  }
  return bestNode
}
