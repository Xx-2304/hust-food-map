import type { LaneReservation } from '../../shared/preorderSchedule.mjs'

export type NodeKind = 'CLASSROOM' | 'GATE' | 'JUNCTION' | 'STORE'

export interface CampusNode {
  node: string
  label: string
  kind: NodeKind
  lat: number
  lng: number
}

export interface PathEdge {
  node_a: string
  node_b: string
  meters: number
}

export type FoodGroup = 'rice' | 'noodles' | 'street' | 'drinks'

export interface Store {
  store: string
  name: string
  lanes: number
  opens_local: string
  closes_local: string
  handoff_s: number
  store_type: string
  food_group?: FoodGroup
  address?: string
  source_url?: string
  node: string
}

export interface MenuItem {
  item: string
  store: string
  name: string
  price_vnd: number
  required_vnd: number
  service_s: number
  category: string
}

export interface RunConfig {
  source: string
  service_seed: number
  mode: string
  speed_mps: number
  final_handoff_s: number
  dataset: string
  group_orders?: number
  [key: string]: unknown
}

export interface RunInfo {
  run: string
  seed: number
  start_utc: number
  config: RunConfig
}

export interface StoreCondition {
  run: string
  store: string
  is_open: number
}

export interface SoldOutItem {
  run: string
  item: string
}

export interface StoreSnapshot {
  run: string
  store: string
  as_of_s: number
  pending_orders: number
  pending_portions: number
  queued_orders: number
  active_stations: number
  busy_stations: number
  backlog_work_s: number
  estimated_queue_s: number
  service_factor: number
}

export interface DiscoveryMeta {
  source: string
  map_attribution: string
  speed_mps: number
  final_handoff_s: number
  version: string
}

export interface DiscoveryDataset {
  meta: DiscoveryMeta
  nodes: CampusNode[]
  paths: PathEdge[]
  stores: Store[]
  menu: MenuItem[]
  runs: RunInfo[]
  conditions: StoreCondition[]
  sold_out: SoldOutItem[]
  snapshots: StoreSnapshot[]
}

export interface WaitMetrics {
  train_rows: number
  val_rows: number
  test_rows: number
  baseline_val_mae_s: number
  selected_val_mae_s: number
  test_mae_s: number
  test_p90_s: number
  test_within_180s_pct: number
  single_portion_test_mae_s: number
}

export interface ScheduledPreorder {
  store: string
  startsAtMs: number
  readyAtMs: number
  prepSec: number
  reservations?: LaneReservation[] | null
}

export interface PreorderLoad {
  orders: readonly ScheduledPreorder[]
  lanes: number
}

export type PreordersByStore = ReadonlyMap<string, readonly ScheduledPreorder[]>

export interface StoreActivity {
  arrivals: number
  waiting: number
  waitSec: number
  activePreorders: number
  preorderDelaySec: number
  latestPreorder: { readyAtMs: number; remainingSec: number } | null
}

export interface LearnedState {
  queue_s: Record<string, number[][]>
  orders_15m: Record<string, number[][]>
  busy_stations: Record<string, number[][]>
  waiting_orders?: Record<string, number[][]>
  noise_s: Record<string, number>
}

export interface StateMetrics {
  order_rows: number
  min_orders_per_store_day: number
  days: number
  train_days: number
  validation_days: number
  test_days: number
  test_state_errors: Record<string, { mae: number; baseline_mae: number }>
}

export interface WaitTable {
  version: string
  source: string
  model: string
  final_handoff_s: number
  slot_start: number
  slot_count: number
  slot_minutes: number
  metrics: WaitMetrics | StateMetrics
  state?: LearnedState
  ready_s: Record<string, number[][]>
  completed_s: Record<string, number[][]>
  store_load_s: Record<string, number[][]>
}

export interface Walk {
  nodes: string[]
  meters: number
  walkSec: number
}

export type OrderMode = 'walk_in' | 'pre_order'
export type SortBy = 'fastest' | 'cheapest' | 'nearest'
export type PredictionSource = 'live_ml' | 'demo_snapshot'
export type LoadLevel = 'low' | 'medium' | 'high' | 'closed'

export interface WalkInTiming {
  atCounterSec: number
  waitAtStoreSec: number
  serviceSec: number
  totalSec: number
  readyAtUtcSec: number
}

export interface PreOrderTiming {
  kitchenReadySec: number
  leaveInSec: number
  waitIfLeaveNowSec: number
  waitIfLeaveOnTimeSec: 0
  totalSec: number
  leaveAtUtcSec: number
  readyAtUtcSec: number
}

export interface DualTiming {
  source: PredictionSource
  walkSec: number
  finalHandoffSec: number
  walkIn: WalkInTiming
  preOrder: PreOrderTiming
  savedTotalSec: number
  savedWaitSec: number
}

export type TimingComparison = DualTiming

export type TrendDirection = 'rising' | 'easing' | 'steady' | 'closed'

export interface Trend10m {
  direction: TrendDirection
  deltaSec: number
  label: string
}

export interface Filter {
  mode: 'live' | 'demo'
  run: string
  asOfSec: number
  now: Date
  origin: string
  query: string
  maxVnd: number | null
  category: string | null
  maxDistanceM: number | null
  maxWaitSec: number | null
  orderMode: OrderMode
  sortBy: SortBy
}

export type UnavailableReason =
  | 'closed'
  | 'outside_hours'
  | 'missing_snapshot'
  | 'sold_out'
  | 'no_route'
  | 'over_budget'
  | 'too_far'
  | 'too_long'

export interface UnavailableStore {
  store: string
  name: string
  address?: string
  node: string
  reason: UnavailableReason
  label: string
  detail?: string
  trend10m: Trend10m
  loadLevel: LoadLevel
  walk: Walk | null
}

export type EmptyReasonCode =
  | 'closed'
  | 'outside_hours'
  | 'missing_snapshot'
  | 'sold_out'
  | 'no_route'
  | 'over_budget'
  | 'mandatory_fee'
  | 'too_far'
  | 'too_long'
  | 'no_match'

export interface EmptyReason {
  code: EmptyReasonCode
  message: string
  stores: string[]
}

export interface StoreHit {
  store: Store
  item: MenuItem
  totalPriceVnd: number
  walk: Walk
  timing: DualTiming
  trend10m: Trend10m
  loadLevel: LoadLevel
  snapshot: StoreSnapshot | null
  comparisonReason: string | null
}

export interface RankResult {
  hits: StoreHit[]
  unavailable: UnavailableStore[]
  emptyReasons: EmptyReason[]
}
