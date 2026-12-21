import { expect, test } from '@playwright/test'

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
  await expect(cards.first()).toContainText('Chờ hiện tại')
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
  await dialog.getByRole('button', { name: 'Pay by QR' }).click()
  await expect(dialog.getByRole('img', { name: 'QR code', exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Confirm order' })).toBeVisible()
  await expect(dialog.getByText(/simulated|YouTube|demo/i)).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await page.getByRole('button', { name: 'Settings' }).click()
  await dialog.getByLabel('Language').selectOption('vi')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('searchbox', { name: 'Tìm món hoặc quán' })).toBeVisible()
})

test('submits only after confirmation and keeps the receipt in local order history', async ({ page }) => {
  let submissions = 0
  let orderId = ''
  await page.route('**/api/preorders', async (route) => {
    const order = route.request().postDataJSON()
    expect(order).toMatchObject({ store: 'osm-way-708550660', quantity: 2, note: 'Ít cay' })
    expect(order.id).toMatch(/^[a-f0-9]{32}$/)
    orderId = order.id.toUpperCase()
    submissions += 1
    await route.fulfill({ status: 201, json: {
      id: order.id, storeName: 'Kombo', itemName: 'Cơm gà', quantity: order.quantity, note: order.note,
      totalVnd: 80000, orderedAtMs: Date.parse('2026-12-21T12:15:00Z'), readyAtMs: Date.parse('2026-12-21T12:20:00Z'),
    } })
  })
  await page.goto('/')
  const card = page.getByTestId('store-card-osm-way-708550660')
  const history = page.getByRole('button', { name: 'Đơn đã đặt' })
  await history.click()
  await expect(page.getByRole('dialog')).toContainText('Chưa có đơn nào')
  await page.getByRole('button', { name: 'Xong' }).click()
  await card.getByRole('button', { name: 'Đặt trước', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Tổng cộng')).toBeVisible()
  await dialog.getByLabel('Số phần').selectOption('2')
  await dialog.getByLabel('Ghi chú (không bắt buộc)').fill('Ít cay')
  await dialog.getByRole('button', { name: 'Thanh toán bằng QR' }).click()
  await expect(dialog.getByRole('heading', { name: 'Xác nhận đơn' })).toBeVisible()
  await expect(dialog.getByRole('img', { name: 'Mã QR', exact: true })).toBeVisible()
  await expect(dialog.getByText(/mô phỏng|YouTube|demo/i)).toHaveCount(0)
  expect(submissions).toBe(0)
  await dialog.getByRole('button', { name: 'Xác nhận đơn' }).click()
  await expect(dialog.getByRole('heading', { name: 'Đặt trước thành công' })).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Phiếu đặt món' })).toBeVisible()
  await expect(dialog).toContainText('19:20')
  await expect(dialog).toContainText(orderId)
  await expect(dialog).toContainText('Ít cay')
  expect(submissions).toBe(1)

  await page.reload()
  await history.click()
  await expect(dialog.getByRole('heading', { name: 'Lịch sử đặt món' })).toBeVisible()
  await dialog.getByText('Kombo · Cơm gà', { exact: true }).click()
  await expect(dialog.getByText(orderId, { exact: true })).toBeVisible()
  await expect(dialog.getByText('Ít cay', { exact: true })).toBeVisible()
})
