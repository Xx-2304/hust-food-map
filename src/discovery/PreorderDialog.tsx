import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import demoQr from '../assets/preorder-demo-qr.png'
import { useI18n } from '../i18n'
import type { MenuItem, Store, Walk } from './types'
import { evaluateDeadlineMode } from './deadline'
import { formatDuration, formatVnClock, formatVnd } from './format'
import { OrderReceipt } from './OrderReceipt'
import {
  loadPendingPreorder, parsePreorderReceipt, savePendingPreorder, savePreorderReceipt, type PreorderReceipt,
} from './preorderReceipts'

const maxPortionsPerDish = 99

type OrderEstimate = { estimatedAtMs: number; readyAtMs: number }
type ClassTrip = {
  startsAtMs: number
  nowMs: number
  walk: Walk | null
  back: Walk | null
  eatSec: number
  bufferSec: number
  routeNote: string | null
}

function makeRequestId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),
    (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function PreorderDialog({
  store,
  items,
  initialItems,
  classTrip,
  onPlaced,
  onClose,
}: {
  store: Store
  items: MenuItem[]
  initialItems: MenuItem[]
  classTrip?: ClassTrip
  onPlaced?: () => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const [restored, setRestored] = useState(() => loadPendingPreorder(store.store))
  const [selection, setSelection] = useState(() => restored
    ? restored.items.map(({ item, quantity }) => ({
      dish: items.find((dish) => dish.item === item), quantity: String(quantity),
    })).filter((line): line is { dish: MenuItem; quantity: string } => Boolean(line.dish))
    : initialItems.map((dish) => ({ dish, quantity: '1' })))
  const [note, setNote] = useState(restored?.note ?? '')
  const [requestId, setRequestId] = useState(restored?.id ?? '')
  const [receipt, setReceipt] = useState<PreorderReceipt | null>(null)
  const [savedToHistory, setSavedToHistory] = useState(true)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [estimate, setEstimate] = useState<{ request: string; result: OrderEstimate | null } | null>(null)
  const lines = selection.map(({ dish, quantity }) => ({
    dish, quantity: Number(quantity), totalVnd: (dish.price_vnd + dish.required_vnd) * Number(quantity),
  }))
  const total = formatVnd(lines.reduce((sum, line) => sum + line.totalVnd, 0), t)
  const orderItems = lines.map(({ dish, quantity }) => ({ item: dish.item, quantity }))
  const validQuantities = orderItems.length > 0 && orderItems.every(({ quantity }) =>
    Number.isInteger(quantity) && quantity >= 1 && quantity <= maxPortionsPerDish)
  const recoveringOrder = restored?.id === requestId ? restored : null
  const estimateRequest = (recoveringOrder || validQuantities) && !receipt
    ? JSON.stringify({ store: store.store, items: recoveringOrder?.items ?? orderItems })
    : null
  const currentEstimate = estimate?.request === estimateRequest ? estimate?.result : undefined
  const availableDishes = items.filter((dish) => !selection.some((entry) => entry.dish.item === dish.item))
  const title = receipt
    ? t('Đã ghi nhận đơn thử', 'Demo order placed')
    : requestId
      ? t('Xác nhận đơn thử', 'Confirm demo order')
      : t('Đặt thử', 'Demo pre-order')
  const classVerdict = classTrip && currentEstimate && classTrip.walk
    ? evaluateDeadlineMode(
      Math.max(classTrip.walk.walkSec, (currentEstimate.readyAtMs - classTrip.nowMs) / 1000),
      (classTrip.startsAtMs - classTrip.nowMs) / 1000,
      classTrip.eatSec, classTrip.back, classTrip.bufferSec, t,
    )
    : null

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.showModal()
    return () => dialog.close()
  }, [])

  useLayoutEffect(() => {
    if (receipt) titleRef.current?.focus()
    else if (requestId) confirmRef.current?.focus()
  }, [requestId, receipt])

  useEffect(() => {
    if (!estimateRequest) return
    const controller = new AbortController()

    async function refreshEstimate(request: string) {
      try {
        const response = await fetch('/api/preorders/estimate', {
          method: 'POST',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
          headers: { 'Content-Type': 'application/json' },
          body: request,
        })
        if (!response.ok) throw new Error('Order estimate unavailable')
        const result: Partial<OrderEstimate> | null = await response.json()
        if (typeof result?.estimatedAtMs !== 'number' || typeof result.readyAtMs !== 'number') {
          throw new Error('Invalid order estimate')
        }
        if (!controller.signal.aborted) setEstimate({ request, result: { estimatedAtMs: result.estimatedAtMs, readyAtMs: result.readyAtMs } })
      } catch {
        if (!controller.signal.aborted) setEstimate({ request, result: null })
      }
    }

    const timeout = window.setTimeout(() => void refreshEstimate(estimateRequest), 250)
    const interval = window.setInterval(() => void refreshEstimate(estimateRequest), 30_000)
    return () => {
      controller.abort()
      window.clearTimeout(timeout)
      window.clearInterval(interval)
    }
  }, [estimateRequest])

  function discardPendingOrder() {
    savePendingPreorder(store.store, null)
    setRestored(null)
    setRequestId('')
    setError('')
    setSelection(initialItems.map((dish) => ({ dish, quantity: '1' })))
    setNote('')
  }

  function reviewOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!validQuantities) return
    setError('')
    setRequestId(makeRequestId())
  }

  async function confirmOrder() {
    if (pending) return
    const order = recoveringOrder ?? { id: requestId, note: note.trim(), items: orderItems }
    savePendingPreorder(store.store, order)
    setPending(true)
    setError('')
    try {
      const response = await fetch('/api/preorders', {
        method: 'POST',
        signal: AbortSignal.timeout(10_000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...order, store: store.store }),
      })
      const result: unknown = await response.json()
      const confirmedReceipt = parsePreorderReceipt(result)
      if (!response.ok || !confirmedReceipt || confirmedReceipt.id !== requestId) {
        const code = typeof result === 'object' && result && 'error' in result ? result.error : null
        const outsideHours = response.status === 409 && code === 'outside_hours'
        if (outsideHours || (response.status === 400 && code === 'invalid_order')) {
          savePendingPreorder(store.store, null)
          setRequestId('')
          setError(outsideHours
            ? t('Quán hiện chưa nhận đặt trước.', 'The shop is currently unavailable for pre-order.')
            : t('Đơn thử không còn hợp lệ. Hãy kiểm tra lại món và số phần.', 'This demo order is no longer valid. Check its dishes and quantities.'))
          return
        }
        throw new Error('Pre-order not recorded')
      }
      setSavedToHistory(savePreorderReceipt(confirmedReceipt))
      savePendingPreorder(store.store, null)
      setReceipt(confirmedReceipt)
      onPlaced?.()
    } catch {
      setError(t('Chưa nhận được kết quả. Hãy thử xác nhận lại đơn này.', 'No confirmation received yet. Retry this order to check its status.'))
    } finally {
      setPending(false)
    }
  }

  const estimateSummary = estimateRequest && (
    <p className="preorder-estimate" role="status">
      {currentEstimate ? (
        <>
          {t('Dự kiến nhận món', 'Estimated pickup')}{' '}
          <strong>{formatVnClock(currentEstimate.readyAtMs / 1000)}</strong>
          {' · '}{formatDuration((currentEstimate.readyAtMs - currentEstimate.estimatedAtMs) / 1000, t)}
        </>
      ) : currentEstimate === null
        ? t('Chưa có giờ nhận dự kiến.', 'Pickup estimate unavailable.')
        : t('Đang tính giờ nhận món…', 'Calculating pickup time…')}
    </p>
  )
  const classSummary = classTrip && !receipt && (
    <p className="preorder-estimate" aria-live="polite">
      <strong>{t('Kịp giờ học', 'Class arrival')}{' · '}</strong>
      {classTrip.nowMs >= classTrip.startsAtMs
        ? t('Tiết bạn chọn đã bắt đầu.', 'Your selected period has started.')
        : classVerdict?.label ?? t('Chưa đủ thông tin để tính giờ tới lớp.', 'Class arrival estimate unavailable.')}
      {classTrip.routeNote && <><br />{classTrip.routeNote}</>}
    </p>
  )

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="preorder-title"
      className="preorder-dialog"
      onCancel={(event) => {
        event.preventDefault()
        if (!pending) onClose()
      }}
    >
      <h2 id="preorder-title" ref={titleRef} tabIndex={-1}>{title}</h2>
      <p className="preorder-estimate">{t('Đơn thử · không thu tiền và không gửi tới quán.', 'Demo order · no payment or order sent to the shop.')}</p>
      {!receipt && <p className="preorder-store">{store.name}</p>}
      {receipt ? (
        <>
          <h3 className="order-receipt-heading">{t('Phiếu đặt món', 'Order receipt')}</h3>
          <OrderReceipt receipt={receipt} />
          {!savedToHistory && <p role="status">{t('Trình duyệt chưa lưu được phiếu này vào lịch sử.', 'This browser could not save the receipt to your history.')}</p>}
          <button type="button" className="ui-button ui-button-secondary mt-4 w-full" onClick={onClose}>
            {t('Xong')}
          </button>
        </>
      ) : requestId ? (
        <>
          <ul className="receipt-items">
            {lines.map(({ dish, quantity, totalVnd }) => (
              <li key={dish.item}>
                <span>{quantity} × {dish.name}</span>
                <span>{formatVnd(totalVnd, t)}</span>
              </li>
            ))}
          </ul>
          <p className="preorder-total">
            <span>{t('Tổng cộng', 'Total')}</span>
            <strong>{total}</strong>
          </p>
          {estimateSummary}
          {classSummary}
          {recoveringOrder && (
            <div className="preorder-recovery">
              <p>{t('Đang kiểm tra lại đơn chưa có phản hồi.', 'Reviewing an order awaiting confirmation.')}</p>
              <button
                type="button"
                className="ui-button ui-button-secondary mt-2 w-full"
                disabled={pending}
                onClick={discardPendingOrder}
              >
                {t('Hủy đơn đang chờ & chọn lại món', 'Discard pending order & edit')}
              </button>
            </div>
          )}
          <img className="preorder-qr" src={demoQr} width={280} height={280} alt={t('Mã QR minh họa', 'Demo QR code')} />
          {error && <p role="alert" className="deadline-error">{error}</p>}
          <div className="preorder-actions">
            <button type="button" className="ui-button ui-button-secondary" disabled={pending} onClick={onClose}>
              {t('Đóng', 'Close')}
            </button>
            <button type="button" className="ui-button ui-button-primary" ref={confirmRef} disabled={pending} onClick={confirmOrder}>
              {pending ? t('Đang xác nhận…', 'Confirming…') : t('Xác nhận đơn thử', 'Confirm demo order')}
            </button>
          </div>
        </>
      ) : (
        <form className="preorder-form" onSubmit={reviewOrder}>
          <ul className="preorder-selection">
            {selection.map(({ dish, quantity }) => (
              <li key={dish.item}>
                <div className="preorder-dish">
                  <strong>{dish.name}</strong>
                  <span>{formatVnd(dish.price_vnd + dish.required_vnd, t)}{t(' / phần', ' / portion')}</span>
                </div>
                <label>
                  <span className="field-label">{t('Số phần', 'Quantity')}</span>
                  <input
                    className="ui-field"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={maxPortionsPerDish}
                    step={1}
                    required
                    aria-label={t(`Số phần ${dish.name}`, `Quantity for ${dish.name}`)}
                    value={quantity}
                    onChange={(event) => {
                      const quantity = event.target.value
                      setSelection((current) => current.map((entry) => entry.dish.item === dish.item ? { dish, quantity } : entry))
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="ui-button ui-button-secondary"
                  aria-label={t(`Bỏ ${dish.name}`, `Remove ${dish.name}`)}
                  onClick={() => setSelection((current) => current.filter((entry) => entry.dish.item !== dish.item))}
                >
                  {t('Bỏ', 'Remove')}
                </button>
              </li>
            ))}
          </ul>
          {availableDishes.length > 0 && (
            <label>
              <span className="field-label">{t('Thêm món', 'Add a dish')}</span>
              <select className="ui-field" value="" onChange={(event) => {
                const dish = availableDishes.find((entry) => entry.item === event.target.value)
                if (dish) setSelection((current) => [...current, { dish, quantity: '1' }])
              }}>
                <option value="" disabled>{t('Chọn món', 'Choose a dish')}</option>
                {availableDishes.map((dish) => <option value={dish.item} key={dish.item}>{dish.name}</option>)}
              </select>
            </label>
          )}
          <label>
            <span className="field-label">{t('Ghi chú (không bắt buộc)', 'Note (optional)')}</span>
            <textarea className="ui-field preorder-note" rows={2} maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
          <p className="preorder-total">
            <span>{t('Tổng cộng', 'Total')}</span>
            <strong>{total}</strong>
          </p>
          {estimateSummary}
          {classSummary}
          {error && <p role="alert" className="deadline-error">{error}</p>}
          <div className="preorder-actions">
            <button type="button" className="ui-button ui-button-secondary" onClick={onClose}>{t('Hủy', 'Cancel')}</button>
            <button type="submit" disabled={!selection.length} className="ui-button ui-button-primary">{t('Xem lại đơn thử', 'Review demo order')}</button>
          </div>
        </form>
      )}
    </dialog>
  )
}
