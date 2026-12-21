export interface LaneReservation {
  lane: number
  startsAtMs: number
  endsAtMs: number
}

export function laneAvailability(
  orders: readonly { readyAtMs: number; prepSec: number; reservations?: readonly LaneReservation[] | null }[],
  lanes: number,
  nowMs: number,
  baseWaitSec?: number,
): number[]

export function schedulePortions(availableAt: readonly number[], portionsSec: readonly number[]): LaneReservation[]
