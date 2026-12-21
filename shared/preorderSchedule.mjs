function earliestLane(availableAt) {
  let earliest = 0
  for (let lane = 1; lane < availableAt.length; lane += 1) {
    if (availableAt[lane] < availableAt[earliest]) earliest = lane
  }
  return earliest
}

export function laneAvailability(orders, lanes, nowMs, baseWaitSec = 0) {
  const legacyWorkSec = orders.reduce((sum, order) => {
    if (order.reservations || order.readyAtMs <= nowMs) return sum
    return sum + Math.min(order.prepSec, (order.readyAtMs - nowMs) / 1000)
  }, 0)
  const availableAt = Array(lanes).fill(nowMs + (baseWaitSec + Math.ceil(legacyWorkSec / lanes)) * 1000)
  for (const order of orders) {
    for (const reservation of order.reservations ?? []) {
      if (reservation.lane < lanes) {
        availableAt[reservation.lane] = Math.max(availableAt[reservation.lane], reservation.endsAtMs)
      }
    }
  }
  return availableAt
}

export function schedulePortions(availableAt, portionsSec) {
  const nextAvailable = [...availableAt]
  const reservations = new Map()
  // Assign longer portions first to limit the time the whole order takes.
  for (const seconds of [...portionsSec].sort((a, b) => b - a)) {
    const lane = earliestLane(nextAvailable)
    const startsAtMs = nextAvailable[lane]
    const endsAtMs = startsAtMs + seconds * 1000
    const reservation = reservations.get(lane) ?? { lane, startsAtMs, endsAtMs }
    reservation.endsAtMs = endsAtMs
    reservations.set(lane, reservation)
    nextAvailable[lane] = endsAtMs
  }
  return [...reservations.values()]
}
