export type PreorderReceipt = {
  id: string
  storeName: string
  items: { itemName: string; quantity: number; totalVnd: number }[]
  totalVnd: number
  note: string
  orderedAtMs: number
  readyAtMs: number
}

const receiptKeyPrefix = 'hust-food-map-receipt:'
const pendingKeyPrefix = 'hust-food-map-pending:'

export type PendingPreorder = {
  id: string
  note: string
  items: { item: string; quantity: number }[]
}

const pendingOrders = new Map<string, PendingPreorder>()

export function loadPendingPreorder(store: string): PendingPreorder | null {
  const pending = pendingOrders.get(store)
  if (pending) return pending
  try {
    const saved = JSON.parse(sessionStorage.getItem(pendingKeyPrefix + store) ?? 'null') as PendingPreorder | null
    if (!saved || typeof saved.id !== 'string' || !/^[a-f0-9]{32}$/.test(saved.id) ||
      typeof saved.note !== 'string' || saved.note.length > 200 ||
      !Array.isArray(saved.items) || !saved.items.length || saved.items.some((line) =>
        typeof line?.item !== 'string' || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 99
      ) || new Set(saved.items.map((line) => line.item)).size !== saved.items.length) return null
    return saved
  } catch {
    return null
  }
}

export function savePendingPreorder(store: string, order: PendingPreorder | null) {
  if (order) pendingOrders.set(store, order)
  else pendingOrders.delete(store)

  try {
    const key = pendingKeyPrefix + store
    if (order) sessionStorage.setItem(key, JSON.stringify(order))
    else sessionStorage.removeItem(key)
  } catch {
    // Keep same-page retries available when storage is blocked.
  }
}

function isReceiptItem(value: unknown): value is PreorderReceipt['items'][number] {
  if (typeof value !== 'object' || value === null) return false
  const item = value as Partial<PreorderReceipt['items'][number]>
  return typeof item.itemName === 'string' && typeof item.quantity === 'number' &&
    Number.isInteger(item.quantity) && item.quantity > 0 && Number.isFinite(item.totalVnd)
}

export function parsePreorderReceipt(value: unknown): PreorderReceipt | null {
  if (typeof value !== 'object' || value === null) return null
  const receipt = value as Partial<PreorderReceipt>
  if (typeof receipt.id !== 'string' || !/^[a-f0-9]{32}$/.test(receipt.id) ||
    typeof receipt.storeName !== 'string' || typeof receipt.note !== 'string' ||
    typeof receipt.totalVnd !== 'number' || !Number.isFinite(receipt.totalVnd) ||
    typeof receipt.orderedAtMs !== 'number' || !Number.isFinite(receipt.orderedAtMs) ||
    typeof receipt.readyAtMs !== 'number' || !Number.isFinite(receipt.readyAtMs)) return null

  const items = receipt.items ?? (isReceiptItem(value)
    ? [{ itemName: value.itemName, quantity: value.quantity, totalVnd: value.totalVnd }]
    : null)
  if (!Array.isArray(items) || !items.length || !items.every(isReceiptItem)) return null

  const { id, storeName, totalVnd, note, orderedAtMs, readyAtMs } = receipt
  return { id, storeName, items, totalVnd, note, orderedAtMs, readyAtMs }
}

export function savePreorderReceipt(receipt: PreorderReceipt): boolean {
  try {
    localStorage.setItem(receiptKeyPrefix + receipt.id, JSON.stringify(receipt))
    return true
  } catch {
    return false
  }
}

export function loadPreorderReceipts(): PreorderReceipt[] {
  const receipts: PreorderReceipt[] = []
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(receiptKeyPrefix)) continue
    try {
      const receipt = parsePreorderReceipt(JSON.parse(localStorage.getItem(key) ?? 'null'))
      if (receipt && key === receiptKeyPrefix + receipt.id) receipts.push(receipt)
    } catch {
      // An unreadable entry should not hide the other receipts.
    }
  }
  return receipts.sort((a, b) => b.orderedAtMs - a.orderedAtMs)
}
