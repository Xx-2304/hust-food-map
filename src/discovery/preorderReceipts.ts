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
