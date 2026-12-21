import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import demoQr from '../assets/preorder-demo-qr.png'
import { useI18n } from '../i18n'
import type { MenuItem, Store } from './types'
import { formatVnd } from './formatValues'
import { OrderReceipt } from './OrderReceipt'
import { isPreorderReceipt, savePreorderReceipt, type PreorderReceipt } from './preorderReceipts'

const quantities = [1, 2, 3, 4, 5]

function makeRequestId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),
    (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function PreorderDialog({
  store,
  items,
  initialItem,
  onClose,
}: {
  store: Store
  items: MenuItem[]
  initialItem: MenuItem
  onClose: () => void
}) {
  const { t } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const [item, setItem] = useState(initialItem)
  const [quantity, setQuantity] = useState(1)
  const [note, setNote] = useState('')
  const [requestId, setRequestId] = useState('')
  const [receipt, setReceipt] = useState<PreorderReceipt | null>(null)
  const [savedToHistory, setSavedToHistory] = useState(true)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const total = formatVnd((item.price_vnd + item.required_vnd) * quantity, t)
  const title = receipt
    ? t('Đặt trước thành công', 'Pre-order placed')
    : requestId
      ? t('Xác nhận đơn', 'Confirm order')
      : t('Đặt trước')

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

  function showCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setRequestId(makeRequestId())
  }

  async function confirmOrder() {
    if (pending) return
    setPending(true)
    setError('')
    try {
      const response = await fetch('/api/preorders', {
        method: 'POST',
        signal: AbortSignal.timeout(10_000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: requestId, store: store.store, item: item.item, quantity, note: note.trim() }),
      })
      const result: unknown = await response.json()
      if (!response.ok || !isPreorderReceipt(result) || result.id !== requestId) {
        if (typeof result === 'object' && result && 'error' in result && result.error === 'outside_hours') {
          setError(t('Nhận đặt trước từ 07:00 đến 00:00.', 'Pre-orders are accepted from 07:00 to midnight.'))
          return
        }
        throw new Error('Pre-order not recorded')
      }
      setSavedToHistory(savePreorderReceipt(result))
      setReceipt(result)
    } catch {
      setError(t('Chưa xác nhận được đơn. Bạn có thể thử lại.', 'The order could not be confirmed. You can try again.'))
    } finally {
      setPending(false)
    }
  }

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
          <p className="preorder-total">
            <span>{quantity} × {item.name}</span>
            <strong>{total}</strong>
          </p>
          <img className="preorder-qr" src={demoQr} width={280} height={280} alt={t('Mã QR', 'QR code')} />
          {error && <p role="alert" className="deadline-error">{error}</p>}
          <div className="preorder-actions">
            <button type="button" className="ui-button ui-button-secondary" disabled={pending} onClick={onClose}>
              {t('Hủy', 'Cancel')}
            </button>
            <button type="button" className="ui-button ui-button-primary" ref={confirmRef} disabled={pending} onClick={confirmOrder}>
              {pending ? t('Đang xác nhận…', 'Confirming…') : t('Xác nhận đơn', 'Confirm order')}
            </button>
          </div>
        </>
      ) : (
        <form className="preorder-form" onSubmit={showCode}>
          <label>
            <span className="field-label">{t('Món ăn', 'Dish')}</span>
            <select className="ui-field" value={item.item} onChange={(event) => {
              const next = items.find((entry) => entry.item === event.target.value)
              if (next) setItem(next)
            }}>
              {items.map((entry) => <option value={entry.item} key={entry.item}>{entry.name}</option>)}
            </select>
          </label>
          <label>
            <span className="field-label">{t('Số phần', 'Quantity')}</span>
            <select className="ui-field" value={quantity} onChange={(event) => setQuantity(Number(event.target.value))}>
              {quantities.map((value) => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label>
            <span className="field-label">{t('Ghi chú (không bắt buộc)', 'Note (optional)')}</span>
            <textarea className="ui-field preorder-note" rows={2} maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
          <p className="preorder-total">
            <span>{t('Tổng cộng', 'Total')}</span>
            <strong>{total}</strong>
          </p>
          <div className="preorder-actions">
            <button type="button" className="ui-button ui-button-secondary" onClick={onClose}>{t('Hủy', 'Cancel')}</button>
            <button type="submit" className="ui-button ui-button-primary">{t('Thanh toán bằng QR', 'Pay by QR')}</button>
          </div>
        </form>
      )}
    </dialog>
  )
}
