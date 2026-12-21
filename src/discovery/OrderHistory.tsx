import { useRef, useState } from 'react'
import { useI18n } from '../i18n'
import { OrderReceipt } from './OrderReceipt'
import { loadPreorderReceipts, type PreorderReceipt } from './preorderReceipts'

export function OrderHistory() {
  const { t } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [receipts, setReceipts] = useState<PreorderReceipt[] | null>([])

  function openHistory() {
    try {
      setReceipts(loadPreorderReceipts())
    } catch {
      setReceipts(null)
    }
    dialogRef.current?.showModal()
  }

  return (
    <>
      <button type="button" className="settings-trigger" aria-haspopup="dialog" onClick={openHistory}>
        {t('Đơn đã đặt', 'Orders')}
      </button>
      <dialog ref={dialogRef} className="preorder-dialog" aria-labelledby="order-history-title">
        <h2 id="order-history-title">{t('Lịch sử đặt món', 'Order history')}</h2>
        {receipts === null ? (
          <p>{t('Chưa mở được lịch sử đặt món.', 'Order history could not be opened.')}</p>
        ) : receipts.length === 0 ? (
          <p>{t('Chưa có đơn nào trên trình duyệt này.', 'No orders on this browser yet.')}</p>
        ) : (
          <ul className="order-history">
            {receipts.map((receipt) => (
              <li key={receipt.id}>
                <details>
                  <summary>
                    {receipt.storeName} · {receipt.items[0].itemName}
                    {receipt.items.length > 1 && t(` +${receipt.items.length - 1} món`, ` +${receipt.items.length - 1} more`)}
                  </summary>
                  <OrderReceipt receipt={receipt} />
                </details>
              </li>
            ))}
          </ul>
        )}
        <form method="dialog">
          <button className="ui-button ui-button-secondary mt-4 w-full">{t('Xong')}</button>
        </form>
      </dialog>
    </>
  )
}
