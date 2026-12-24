import type { CampusNode, PathEdge, Walk } from '../discovery/types'

export const WALK_SPEED_MPS = 1.2
const EARTH_RADIUS_M = 6371000

const adjacencyCache = new WeakMap<PathEdge[], Map<string, Map<string, number>>>()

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

function getAdjacency(paths: PathEdge[]): Map<string, Map<string, number>> {
  const cached = adjacencyCache.get(paths)
  if (cached) return cached

  const adjacency = new Map<string, Map<string, number>>()
  for (const edge of paths) {
    if (!Number.isFinite(edge.meters) || edge.meters < 0) continue
    addEdge(adjacency, edge.node_a, edge.node_b, edge.meters)
    addEdge(adjacency, edge.node_b, edge.node_a, edge.meters)
  }
  adjacencyCache.set(paths, adjacency)
  return adjacency
}

interface HeapItem {
  node: string
  dist: number
}

function heapPush(heap: HeapItem[], item: HeapItem): void {
  heap.push(item)
  let i = heap.length - 1
  while (i > 0) {
    const parent = (i - 1) >> 1
    const p = heap[parent]
    if (p.dist < item.dist || (p.dist === item.dist && p.node <= item.node)) break
    heap[i] = p
    heap[parent] = item
    i = parent
  }
}

function heapPop(heap: HeapItem[]): HeapItem | undefined {
  if (heap.length === 0) return undefined
  const top = heap[0]
  const last = heap.pop()!
  if (heap.length > 0) {
    heap[0] = last
    let i = 0
    const len = heap.length
    while (true) {
      const left = (i << 1) + 1
      const right = left + 1
      let smallest = i
      if (
        left < len &&
        (heap[left].dist < heap[smallest].dist ||
          (heap[left].dist === heap[smallest].dist && heap[left].node < heap[smallest].node))
      ) {
        smallest = left
      }
      if (
        right < len &&
        (heap[right].dist < heap[smallest].dist ||
          (heap[right].dist === heap[smallest].dist && heap[right].node < heap[smallest].node))
      ) {
        smallest = right
      }
      if (smallest === i) break
      const tmp = heap[i]
      heap[i] = heap[smallest]
      heap[smallest] = tmp
      i = smallest
    }
  }
  return top
}

export interface RouteTree {
  from: string
  to(target: string): Walk | null
}

/**
 * Single-source Dijkstra: computes shortest paths from `from` to every reachable node once.
 */
export function routeAll(paths: PathEdge[], from: string): RouteTree {
  const adjacency = getAdjacency(paths)
  const dist = new Map<string, number>([[from, 0]])
  const prev = new Map<string, string>()

  if (adjacency.has(from)) {
    const heap: HeapItem[] = [{ node: from, dist: 0 }]
    const visited = new Set<string>()

    while (heap.length > 0) {
      const top = heapPop(heap)!
      if (visited.has(top.node)) continue
      visited.add(top.node)

      const neighbors = adjacency.get(top.node)
      if (!neighbors) continue

      for (const [next, weight] of neighbors) {
        if (visited.has(next)) continue
        const candidateDist = top.dist + weight
        const existingDist = dist.get(next)
        if (existingDist === undefined || candidateDist < existingDist) {
          dist.set(next, candidateDist)
          prev.set(next, top.node)
          heapPush(heap, { node: next, dist: candidateDist })
        }
      }
    }
  }

  return {
    from,
    to(target: string): Walk | null {
      if (from === target) {
        return { nodes: [from], meters: 0, walkSec: 0 }
      }
      const meters = dist.get(target)
      if (meters === undefined) return null

      const nodes: string[] = []
      let cursor: string | undefined = target
      while (cursor !== undefined) {
        nodes.push(cursor)
        if (cursor === from) break
        cursor = prev.get(cursor)
      }
      nodes.reverse()
      if (nodes[0] !== from) return null

      return {
        nodes,
        meters,
        walkSec: Math.round(meters / WALK_SPEED_MPS),
      }
    },
  }
}

export function route(paths: PathEdge[], from: string, to: string): Walk | null {
  if (from === to) {
    return { nodes: [from], meters: 0, walkSec: 0 }
  }

  const adjacency = getAdjacency(paths)
  if (!adjacency.has(from) || !adjacency.has(to)) {
    return null
  }

  const dist = new Map<string, number>([[from, 0]])
  const prev = new Map<string, string>()
  const visited = new Set<string>()
  const heap: HeapItem[] = [{ node: from, dist: 0 }]

  while (heap.length > 0) {
    const top = heapPop(heap)!
    if (visited.has(top.node)) continue
    if (top.node === to) break
    visited.add(top.node)

    const neighbors = adjacency.get(top.node)
    if (!neighbors) continue

    for (const [next, weight] of neighbors) {
      if (visited.has(next)) continue
      const candidateDist = top.dist + weight
      const existingDist = dist.get(next)
      if (existingDist === undefined || candidateDist < existingDist) {
        dist.set(next, candidateDist)
        prev.set(next, top.node)
        heapPush(heap, { node: next, dist: candidateDist })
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

/**
 * Finds the closest node connected to the walking graph (including JUNCTION/STORE/CLASSROOM/GATE)
 * so GPS routes start from the nearest real street/path point instead of detouring through a landmark.
 */
export function nearestWalkNode(
  nodes: CampusNode[],
  paths: PathEdge[],
  lat: number,
  lng: number,
  maxMeters = 1500,
): { node: CampusNode; meters: number } | null {
  const adjacency = getAdjacency(paths)
  let best: CampusNode | null = null
  let bestMeters = Infinity

  for (const node of nodes) {
    if (!adjacency.has(node.node)) continue
    const meters = haversineMeters(lat, lng, node.lat, node.lng)
    if (meters < bestMeters || (meters === bestMeters && best !== null && node.node < best.node)) {
      bestMeters = meters
      best = node
    }
  }

  if (best === null || bestMeters > maxMeters) {
    return null
  }
  return { node: best, meters: Math.round(bestMeters) }
}
