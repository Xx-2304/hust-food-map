import { expect, test } from '@playwright/test'
import { schedulePortions } from '../shared/preorderSchedule.mjs'

test.use({ viewport: { width: 360, height: 800 } })

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T12:15:00Z')) // 19:15 in Vietnam.
})

test('shows places and wait estimates in the evening', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('19:15 · Giờ Việt Nam')).toBeVisible()
  const cards = page.locator('[data-testid^="store-card-"]')
  await expect(cards).toHaveCount(20)
  await expect(cards.first()).toContainText('Đặt trước ngay')
  await expect(cards.first()).toContainText('Gọi tại quán')
  const activity = cards.first().getByRole('definition').first()
  await expect(activity).toHaveText(/^[0-9]+$/)
  await expect(cards.first()).toContainText('Đang đợi')
  await expect(cards.first()).toContainText('Chờ đơn mới')
  await expect(page.getByText(/100\.000 đơn hàng|sai số trung bình|ca trưa 11:30/)).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('searches real shop names and addresses and preserves filters after details', async ({ page }) => {
  await page.goto('/')
  const search = page.getByRole('searchbox', { name: 'Tìm món hoặc quán' })
  const budget = page.getByLabel('Ngân sách (nghìn đồng)', { exact: true })
  await search.fill('46 tran dai nghia')
  const cards = page.locator('[data-testid^="store-card-"]')
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText('46 Trần Đại Nghĩa')
  await budget.fill('60')
  await cards.first().getByRole('button', { name: 'Chi tiết & thực đơn' }).click()
  await expect(page.getByRole('heading', { name: 'Kombo', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '46 Trần Đại Nghĩa' })).toHaveAttribute(
    'href', 'https://www.openstreetmap.org/way/708550660',
  )
  await expect(page.getByRole('heading', { name: 'Thực đơn', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Quay lại danh sách' }).click()
  await expect(search).toHaveValue('46 tran dai nghia')
  await expect(budget).toHaveValue('60')
})

test('shows no matches and allows relaxing a budget constraint', async ({ page }) => {
  await page.goto('/')
  const budget = page.getByLabel('Ngân sách (nghìn đồng)', { exact: true })
  await budget.fill('1')
  await expect(page.getByTestId('empty-state')).toBeVisible()
  await expect(budget).toHaveValue('1')
  await page.getByRole('button', { name: 'Nới ngân sách lên 35.000đ' }).click()
  await expect(budget).toHaveValue('35')
  await budget.fill('1')
  await page.getByRole('button', { name: 'Bỏ giới hạn ngân sách' }).click()
  await expect(page.locator('[data-testid^="store-card-"]')).toHaveCount(20)
})

test('keeps search, menus and walking routes available when the forecast fails', async ({ page }) => {
  await page.route('**/data/wait.json', (route) => route.fulfill({ status: 503 }))
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort())
  await page.goto('/')
  await expect(page.getByText('Tạm chưa có dự báo.', { exact: false })).toBeVisible()
  await page.getByRole('searchbox').fill('46 tran dai nghia')
  const results = page.getByRole('region', { name: 'Địa điểm quanh Bách khoa' })
  await expect(results.getByRole('listitem')).toHaveCount(1)
  await expect(results).toContainText('Kombo')
  await results.getByRole('button', { name: 'Xem quán' }).click()
  await expect(page.getByRole('heading', { name: 'Thực đơn', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Xem đường đi', exact: true }).click()
  await expect(page.getByTestId('route-preview')).toContainText('Kombo')
  await expect(page.getByTestId('route-preview')).toContainText(/\d+ m/)
})

test('applies filter panel changes only after confirmation', async ({ page }) => {
  await page.goto('/')
  const cards = page.locator('[data-testid^="store-card-"]')
  await expect(cards).toHaveCount(20)
  await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click()
  const distance = page.getByLabel('Khoảng cách tối đa')
  await distance.selectOption('150')
  await expect(cards).toHaveCount(20)
  await page.getByRole('button', { name: 'Áp dụng bộ lọc' }).click()
  await expect(distance).toBeHidden()
  await expect(page.getByRole('button', { name: 'Bộ lọc 1 đang bật' })).toBeFocused()
  expect(await cards.count()).toBeLessThan(20)
  await page.getByRole('button', { name: 'Bộ lọc 1 đang bật' }).click()
  await expect(distance).toHaveValue('150')
})

test('has a settings gear and remembers the selected language after reload', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('img', { name: 'HUST' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'vi')
  const settings = page.getByRole('button', { name: 'Cài đặt' })
  await expect(settings.locator('svg')).toBeVisible()
  await settings.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Ngôn ngữ')).toHaveValue('vi')
  await dialog.getByLabel('Ngôn ngữ').selectOption('en')
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('searchbox', { name: 'Search for a dish or place' })).toBeVisible()

  const card = page.getByTestId('store-card-osm-way-708550660')
  await card.getByRole('button', { name: 'Pre-order', exact: true }).click()
  await expect(dialog.getByText('Total', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Review demo order' }).click()
  await expect(dialog.getByRole('img', { name: 'Demo QR code', exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Confirm demo order' })).toBeVisible()
  await expect(dialog).toContainText('Demo order · no payment')
  await dialog.getByRole('button', { name: 'Close' }).click()

  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await page.getByRole('button', { name: 'Settings' }).click()
  await dialog.getByLabel('Language').selectOption('vi')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('searchbox', { name: 'Tìm món hoặc quán' })).toBeVisible()
})

test('orders multiple menu dishes with typed quantities and keeps all lines in history', async ({ page }) => {
  let submissions = 0
  let orderId = ''
  await page.route('**/api/preorders/estimate', async (route) => {
    const { items } = route.request().postDataJSON()
    const estimatedAtMs = Date.parse('2026-12-21T12:15:00Z')
    const portions = items.flatMap((line: { item: string; quantity: number }) =>
      Array<number>(line.quantity).fill(line.item.endsWith('-1') ? 155 : 170))
    const reservations = schedulePortions(Array<number>(4).fill(estimatedAtMs), portions)
    const readyAtMs = Math.max(...reservations.map((reservation) => reservation.endsAtMs)) + 10_000
    await route.fulfill({ json: { estimatedAtMs, readyAtMs } })
  })
  await page.route('**/api/preorders', async (route) => {
    const order = route.request().postDataJSON()
    expect(order).toMatchObject({ store: 'osm-way-708550660', note: 'Ít cay' })
    expect(order.items).toEqual([
      { item: 'osm-way-708550660-1', quantity: 7 },
      { item: 'osm-way-708550660-2', quantity: 3 },
    ])
    expect(order.id).toMatch(/^[a-f0-9]{32}$/)
    orderId = order.id.toUpperCase()
    submissions += 1
    await route.fulfill({ status: 201, json: {
      id: order.id, storeName: 'Kombo', note: order.note,
      items: [
        { itemName: 'Cơm bình dân thịt kho', quantity: 7, totalVnd: 273000 },
        { itemName: 'Cơm suất sườn nướng', quantity: 3, totalVnd: 129000 },
      ],
      totalVnd: 402000, orderedAtMs: Date.parse('2026-12-21T12:15:00Z'), readyAtMs: Date.parse('2026-12-21T12:23:10Z'),
    } })
  })
  await page.goto('/')
  const card = page.getByTestId('store-card-osm-way-708550660')
  const history = page.getByRole('button', { name: 'Đơn đã đặt' })
  await history.click()
  await expect(page.getByRole('dialog')).toContainText('Chưa có đơn nào')
  await page.getByRole('button', { name: 'Xong' }).click()
  await card.getByRole('button', { name: 'Chi tiết & thực đơn' }).click()
  const menu = page.getByRole('region', { name: 'Thực đơn', exact: true })
  await menu.getByRole('button', { name: 'Chọn Cơm bình dân thịt kho', exact: true }).click()
  await menu.getByRole('button', { name: 'Chọn Cơm suất sườn nướng', exact: true }).click()
  await menu.getByRole('button', { name: 'Đặt 2 món' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Tổng cộng')).toBeVisible()
  await expect(dialog.getByRole('status')).toContainText('3 phút')
  await dialog.getByRole('combobox', { name: /Thêm món/ }).selectOption('osm-way-708550660-3')
  await dialog.getByRole('button', { name: 'Bỏ Cơm rang trứng' }).click()
  await dialog.getByRole('spinbutton', { name: 'Số phần Cơm bình dân thịt kho' }).fill('7')
  await dialog.getByRole('spinbutton', { name: 'Số phần Cơm suất sườn nướng' }).fill('3')
  await expect(dialog.getByText('402.000đ', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('status')).toContainText('8 phút 10 giây')
  await dialog.getByLabel('Ghi chú (không bắt buộc)').fill('Ít cay')
  await dialog.getByRole('button', { name: 'Xem lại đơn thử' }).click()
  await expect(dialog.getByRole('heading', { name: 'Xác nhận đơn thử' })).toBeVisible()
  await expect(dialog.getByRole('status')).toContainText('8 phút 10 giây')
  await expect(dialog.getByRole('img', { name: 'Mã QR minh họa', exact: true })).toBeVisible()
  await expect(dialog).toContainText('Đơn thử · không thu tiền')
  expect(submissions).toBe(0)
  await dialog.getByRole('button', { name: 'Xác nhận đơn thử' }).click()
  await expect(dialog.getByRole('heading', { name: 'Đã ghi nhận đơn thử' })).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Phiếu đặt món' })).toBeVisible()
  await expect(dialog).toContainText('19:23')
  await expect(dialog).toContainText(orderId)
  await expect(dialog).toContainText('Ít cay')
  await expect(dialog).toContainText('7 × Cơm bình dân thịt kho')
  await expect(dialog).toContainText('3 × Cơm suất sườn nướng')
  expect(submissions).toBe(1)

  await page.reload()
  await history.click()
  await expect(dialog.getByRole('heading', { name: 'Lịch sử đặt món' })).toBeVisible()
  await dialog.getByText('Kombo · Cơm bình dân thịt kho +1 món', { exact: true }).click()
  await expect(dialog.getByText(orderId, { exact: true })).toBeVisible()
  await expect(dialog.getByText('Ít cay', { exact: true })).toBeVisible()
  await expect(dialog).toContainText('3 × Cơm suất sườn nướng')
})

test('retries the same pending order after reopening and reloading the tab', async ({ page }) => {
  const submitted: unknown[] = []
  await page.route('**/api/preorders', async (route) => {
    const order = route.request().postDataJSON()
    submitted.push(order)
    if (submitted.length === 1) {
      await route.abort('failed')
      return
    }
    await route.fulfill({ json: {
      id: order.id, storeName: 'Kombo', note: order.note,
      items: [{ itemName: 'Cơm bình dân thịt kho', quantity: 2, totalVnd: 78000 }],
      totalVnd: 78000, orderedAtMs: 1797855300000, readyAtMs: 1797855420000,
    } })
  })
  await page.goto('/')
  const orderButton = page.getByTestId('store-card-osm-way-708550660').getByRole('button', { name: 'Đặt trước', exact: true })
  const dialog = page.getByRole('dialog')
  await orderButton.click()
  await dialog.getByRole('spinbutton').fill('2')
  await dialog.getByLabel('Ghi chú (không bắt buộc)').fill('Ít cay')
  await dialog.getByRole('button', { name: 'Xem lại đơn thử' }).click()
  const confirm = dialog.getByRole('button', { name: 'Xác nhận đơn thử' })
  await confirm.click()
  await expect(dialog.getByRole('alert')).toContainText('Chưa nhận được kết quả')
  await dialog.getByRole('button', { name: 'Đóng', exact: true }).click()
  await orderButton.click()
  await expect(confirm).toBeVisible()
  await page.reload()
  await orderButton.click()
  await expect(dialog).toContainText('2 ×')
  await confirm.click()
  await expect(dialog).toContainText('Đã ghi nhận đơn thử')
  expect(submitted).toHaveLength(2)
  expect(submitted[1]).toEqual(submitted[0])
})
