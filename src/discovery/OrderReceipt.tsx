import { useI18n } from '../i18n'
import { formatVnd } from './formatValues'
import type { PreorderReceipt } from './preorderReceipts'

export function OrderReceipt({ receipt }: { receipt: PreorderReceipt }) {
  const { language, t } = useI18n()
  const dateTime = new Intl.DateTimeFormat(language === 'vi' ? 'vi-VN' : 'en-GB', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh',
  })

  return (
    <dl className="order-receipt">
      <dt>{t('Mã đơn', 'Order ID')}</dt>
      <dd className="order-receipt-code">{receipt.id.toUpperCase()}</dd>
      <dt>{t('Quán', 'Shop')}</dt>
      <dd>{receipt.storeName}</dd>
      <dt>{t('Món ăn', 'Dishes')}</dt>
      <dd>
        <ul className="receipt-items">
          {receipt.items.map((item, index) => (
            <li key={index}>
              <span>{item.quantity} × {item.itemName}</span>
              <span>{formatVnd(item.totalVnd, t)}</span>
            </li>
          ))}
        </ul>
      </dd>
      <dt>{t('Tổng cộng', 'Total')}</dt>
      <dd><strong>{formatVnd(receipt.totalVnd, t)}</strong></dd>
      <dt>{t('Đặt lúc', 'Ordered at')}</dt>
      <dd>{dateTime.format(receipt.orderedAtMs)}</dd>
      <dt>{t('Dự kiến nhận món', 'Estimated pickup')}</dt>
      <dd>{dateTime.format(receipt.readyAtMs)}</dd>
      {receipt.note && (
        <>
          <dt>{t('Ghi chú', 'Note')}</dt>
          <dd className="order-receipt-note">{receipt.note}</dd>
        </>
      )}
    </dl>
  )
}
