export type PreorderReceipt = {
  id: string
  storeName: string
  itemName: string
  quantity: number
  totalVnd: number
  note: string
  orderedAtMs: number
  readyAtMs: number
}

const receiptKeyPrefix = 'hust-food-map-receipt:'

export function isPreorderReceipt(value: unknown): value is PreorderReceipt {
  if (typeof value !== 'object' || value === null) return false
  const receipt = value as Partial<PreorderReceipt>
  return typeof receipt.id === 'string' && /^[a-f0-9]{32}$/.test(receipt.id) &&
    typeof receipt.storeName === 'string' && typeof receipt.itemName === 'string' &&
    Number.isInteger(receipt.quantity) && Number.isFinite(receipt.totalVnd) &&
    typeof receipt.note === 'string' &&
    Number.isFinite(receipt.orderedAtMs) && Number.isFinite(receipt.readyAtMs)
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
      const receipt: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
      if (isPreorderReceipt(receipt) && key === receiptKeyPrefix + receipt.id) receipts.push(receipt)
    } catch {
      // An unreadable entry should not hide the other receipts.
    }
  }
  return receipts.sort((a, b) => b.orderedAtMs - a.orderedAtMs)
}
