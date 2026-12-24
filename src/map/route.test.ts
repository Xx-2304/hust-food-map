import { describe, expect, it } from 'vitest'
import discoveryJson from '../../tests/fixtures/demo-discovery.json'
import type { DiscoveryDataset, PathEdge } from '../discovery/types'
import { nearestOrigin, nearestWalkNode, route, routeAll } from './route'

const data = discoveryJson as unknown as DiscoveryDataset

describe('route', () => {
  it('computes shortest walking routes on HUST OSM graph', () => {
    expect(route(data.paths, 'D3', 'A')).toEqual({
      nodes: ['D3', 'J_D3_TDN', 'A'],
      meters: 82,
      walkSec: 68,
    })
    expect(route(data.paths, 'D3', 'B')?.meters).toBe(237)
    expect(route(data.paths, 'D3', 'F')?.meters).toBe(313)
    expect(route(data.paths, 'D3', 'SHOP_J')?.meters).toBe(345)
  })

  it('works bidirectionally and returns zero distance for identical origin/target', () => {
    expect(route(data.paths, 'A', 'D3')).toEqual({
      nodes: ['A', 'J_D3_TDN', 'D3'],
      meters: 82,
      walkSec: 68,
    })
    expect(route(data.paths, 'D3', 'D3')).toEqual({
      nodes: ['D3'],
      meters: 0,
      walkSec: 0,
    })
  })

  it('returns null when graph is empty or disconnected', () => {
    expect(route([], 'D3', 'A')).toBeNull()
    const disconnected: PathEdge[] = [
      { node_a: 'D3', node_b: 'J_D3_TDN', meters: 35 },
      { node_a: 'A', node_b: 'C', meters: 100 },
    ]
    expect(route(disconnected, 'D3', 'A')).toBeNull()
  })
})

describe('nearestOrigin', () => {
  it('selects nearest CLASSROOM or GATE node within 1500m', () => {
    expect(nearestOrigin(data.nodes, 21.00478, 105.84502)).toBe('D3')
    expect(nearestOrigin(data.nodes, 21.00444, 105.84414)).toBe('LIBRARY')
    // Coordinates right on store A must still map to a valid CLASSROOM/GATE origin
    expect(nearestOrigin(data.nodes, 21.00438, 105.84542)).toBe('D3')
  })

  it('returns null when outside default or custom radius', () => {
    expect(nearestOrigin(data.nodes, 21.05, 105.9)).toBeNull()
    expect(nearestOrigin(data.nodes, 21.00438, 105.84542, 10)).toBeNull()
  })
})

describe('routeAll & nearestWalkNode', () => {
  it('matches route() results across all targets from a single Dijkstra run', () => {
    const tree = routeAll(data.paths, 'D3')
    for (const target of ['A', 'B', 'F', 'SHOP_J', 'D3']) {
      expect(tree.to(target)).toEqual(route(data.paths, 'D3', target))
    }
    expect(tree.to('NON_EXISTENT')).toBeNull()
  })

  it('snaps GPS to the closest connected walk graph node instead of detouring via landmarks', () => {
    // Coordinates right at store A (21.00438, 105.84542) should snap to A (0m), not D3 (~60m away)
    const snapped = nearestWalkNode(data.nodes, data.paths, 21.00438, 105.84542)
    expect(snapped?.node.node).toBe('A')
    expect(snapped?.meters).toBe(0)
    expect(nearestWalkNode(data.nodes, data.paths, 21.05, 105.9)).toBeNull()
  })
})
