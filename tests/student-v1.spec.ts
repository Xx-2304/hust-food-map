import { expect, test, type Page } from '@playwright/test'

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

const VIEWPORTS = [
  { name: 'mobile-360', width: 360, height: 800 },
  { name: 'desktop-1280', width: 1280, height: 800 },
] as const

async function stubOsmTiles(page: Page): Promise<string[]> {
  const tileRequests: string[] = []
  await page.route('https://tile.openstreetmap.org/**', async (route) => {
    tileRequests.push(route.request().url())
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      body: TINY_PNG,
    })
  })
  return tileRequests
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  )
  expect(overflow).toBe(false)
}

for (const vp of VIEWPORTS) {
  test.describe(`Student V1 E2E (${vp.name})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } })

    test('sameSearchDifferentCrowd: keeps D3 + com ga + 35000 and yields #1 sequence A -> F -> A', async ({
      page,
    }) => {
      await page.goto('/')

      const originSelect = page.getByLabel('Điểm xuất phát', { exact: true })
      const searchInput = page.getByLabel('Tìm món hoặc quán')
      const budgetInput = page.getByLabel('Ngân sách tối đa (VND)')

      await originSelect.selectOption('D3')
      await searchInput.fill('com ga')
      await budgetInput.fill('35000')

      const cards = page.locator('[data-testid^="store-card-"]')
      const winners: string[] = []

      // 1) quiet at 11:30 -> #1 Cơm Sân Trường (A)
      await page.getByTestId('scenario-quiet').click()
      await page.getByTestId('time-0').click()
      await expect(cards).toHaveCount(3)
      await expect(cards.nth(0)).toContainText('Cơm Sân Trường')
      winners.push((await cards.nth(0).getAttribute('data-testid'))!.replace('store-card-', ''))

      // 2) rush at 11:30 -> #1 Cơm Nhà Bếp Nhỏ (F)
      await page.getByTestId('scenario-rush').click()
      await expect(cards).toHaveCount(3)
      await expect(cards.nth(0)).toContainText('Cơm Nhà Bếp Nhỏ')
      await expect(cards.nth(0)).toContainText('Cơm Sân Trường')
      await expect(cards.nth(0)).toContainText('xa hơn')
      winners.push((await cards.nth(0).getAttribute('data-testid'))!.replace('store-card-', ''))

      // 3) rush at 11:45 -> #1 returns to Cơm Sân Trường (A)
      await page.getByTestId('time-900').click()
      await expect(cards).toHaveCount(3)
      await expect(cards.nth(0)).toContainText('Cơm Sân Trường')
      winners.push((await cards.nth(0).getAttribute('data-testid'))!.replace('store-card-', ''))

      expect(winners).toEqual(['A', 'F', 'A'])
      await expect(originSelect).toHaveValue('D3')
      await expect(searchInput).toHaveValue('com ga')
      await expect(budgetInput).toHaveValue('35000')
      await expectNoHorizontalOverflow(page)
    })

    test('walkInVsPreOrderAndTrend: syncs dual modes and 10m trend across cards and StoreDetails, verifies rush 11:48 vs group_rush 11:52', async ({
      page,
    }) => {
      await page.goto('/')

      await page.getByLabel('Điểm xuất phát').selectOption('D3')
      await page.getByLabel('Tìm món hoặc quán').fill('com ga')
      await page.getByLabel('Ngân sách tối đa (VND)').fill('35000')

      // Check card vs StoreDetails parity in rush (11:30) at store A (ready 11:48)
      await page.getByTestId('scenario-rush').click()
      await page.getByTestId('time-0').click()

      const cardA = page.getByTestId('store-card-A')
      await expect(cardA).toContainText('Đặt trước ngay')
      await expect(cardA).toContainText('Đến quán mới gọi')
      await expect(cardA).toContainText('11:48')
      await expect(cardA).toContainText('Xuất phát sau 16 phút 42 giây (11:46)')
      await expect(cardA).toContainText('Chờ nếu đi đúng giờ: 0 phút')
      await expect(cardA).not.toContainText('Chờ quầy: 0 phút')
      await expect(cardA).toContainText('Đi 1p08s + chờ 13p52s + làm 3p')
      await expect(cardA).toContainText('10 phút tới:')

      const cardTrendBadge = cardA.locator('span', { hasText: /10 phút tới:/ }).last()
      const trendTextRush = (await cardTrendBadge.innerText()).trim()
      expect(trendTextRush).toMatch(/10 phút tới: (Đông hơn|Ổn định|Vắng hơn|Sắp đóng cửa)/)

      await cardA.getByRole('button', { name: /Chi tiết/ }).click()
      const main = page.locator('main')
      await expect(main.getByRole('heading', { name: 'Cơm Sân Trường' })).toBeVisible()
      await expect(main.getByText('Đặt trước ngay', { exact: true })).toBeVisible()
      await expect(main.getByText('Đến quán mới gọi', { exact: true })).toBeVisible()
      await expect(main.getByText('11:48')).toHaveCount(2)
      await expect(main.getByText(trendTextRush)).toBeVisible()
      await expectNoHorizontalOverflow(page)

      // Return to list and switch to group_rush (11:30) -> store A shifts from 11:48 to 11:52
      await page.getByRole('button', { name: /Quay lại/ }).click()
      await page.getByTestId('scenario-group_rush').click()
      await expect(cardA).toContainText('11:52')
      await expect(cardA).toContainText('Tổng: 22 phút')
      await expect(cardA).toContainText('Xuất phát sau 20 phút 42 giây (11:50)')
      await expect(cardA).toContainText('Chờ nếu đi đúng giờ: 0 phút')

      const trendTextGroup = (
        await cardA.locator('span', { hasText: /10 phút tới:/ }).last().innerText()
      ).trim()
      await cardA.getByRole('button', { name: /Chi tiết/ }).click()
      await expect(main.getByText('Đặt trước ngay', { exact: true })).toBeVisible()
      await expect(main.getByText('Đến quán mới gọi', { exact: true })).toBeVisible()
      await expect(main.getByText('11:52')).toHaveCount(2)
      await expect(main.getByText(trendTextGroup)).toBeVisible()
      await expectNoHorizontalOverflow(page)
    })

    test('availabilityAndMap: distinguishes sold vs closed (grey pin), checks 20m deadline, draws OSM route preserving filters', async ({
      page,
    }) => {
      const tileRequests = await stubOsmTiles(page)
      await page.goto('/')

      const originSelect = page.getByLabel('Điểm xuất phát', { exact: true })
      const searchInput = page.getByLabel('Tìm món hoặc quán')
      const budgetInput = page.getByLabel('Ngân sách tối đa (VND)')
      const cards = page.locator('[data-testid^="store-card-"]')
      const unavailable = page.getByTestId('unavailable-section')

      // 1) sold: A1 is sold out for "com ga", while store A stays open for its other 3 items
      await page.getByTestId('scenario-sold').click()
      await page.getByTestId('time-0').click()
      await searchInput.fill('com ga')
      await budgetInput.fill('35000')

      await expect(cards).toHaveCount(2)
      await expect(unavailable).toContainText('Cơm Sân Trường')
      await expect(unavailable).toContainText('Hết món')

      await searchInput.fill('')
      await budgetInput.fill('')
      await expect(cards).toHaveCount(10)
      await expect(page.getByTestId('store-card-A')).toBeVisible()

      // 2) closed: store A is completely closed (hidden from hits, grey pin on OSM)
      await page.getByTestId('scenario-closed').click()
      await expect(cards).toHaveCount(9)
      await expect(unavailable).toContainText('Cơm Sân Trường')
      await expect(unavailable).toContainText('Tạm đóng')

      await searchInput.fill('com ga')
      await budgetInput.fill('35000')
      await expect(cards).toHaveCount(2)

      await page.getByTestId('view-map').click()
      await expect(page.getByTestId('osm-map-section')).toBeVisible()
      await expect(page.locator('.leaflet-control-attribution')).toContainText('OpenStreetMap')
      await expect.poll(() => tileRequests.length).toBeGreaterThan(0)

      const markerA = page.getByTestId('map-store-marker-A')
      await expect(markerA).toHaveAttribute('aria-label', /Tạm đóng/)
      const dotColor = await markerA
        .locator('span')
        .first()
        .evaluate((el) => getComputedStyle(el).backgroundColor)
      expect(dotColor).toBe('rgb(113, 113, 122)')

      // 3) Return to list, switch to quiet, enable 20-minute deadline back to D3, and click "Xem đường đi"
      await page.getByTestId('view-list').click()
      await page.getByTestId('scenario-quiet').click()
      await page.getByTestId('time-0').click()

      await page.getByTestId('deadline-toggle').click()
      await page.getByLabel('Giảng đường tiết tiếp theo').selectOption('D3')
      await page.getByLabel('Số phút còn lại').fill('20')
      await page.getByLabel('Thời gian ăn (phút)').fill('10')
      await page.getByLabel('Thời gian dự phòng (phút)').fill('2')

      await expect(page.getByTestId('deadline-badge-A')).toContainText('Đặt trước: Kịp')
      await expect(page.getByTestId('deadline-badge-A')).toContainText('Đến quán: Kịp')
      await expect(page.getByTestId('deadline-badge-B')).toContainText('Đặt trước: Kịp')
      await expect(page.getByTestId('deadline-badge-B')).toContainText('Đến quán: Trễ')

      await page.getByTestId('store-card-A').getByRole('button', { name: 'Xem đường đi' }).click()
      const preview = page.getByTestId('route-preview')
      await expect(preview).toBeVisible()
      await expect(preview).toContainText('Cơm Sân Trường')
      await expect(preview).toContainText('82 m')
      await expect(preview).toContainText('Đặt trước: Kịp')
      await expect(page.locator('.leaflet-overlay-pane path')).toHaveCount(2)
      await expect(page.locator('.leaflet-overlay-pane path').first()).toBeVisible()
      await expect(page.locator('.leaflet-control-attribution')).toContainText('OpenStreetMap')

      // Filters preserved after viewing route
      await expect(originSelect).toHaveValue('D3')
      await expect(searchInput).toHaveValue('com ga')
      await expect(budgetInput).toHaveValue('35000')
      await expectNoHorizontalOverflow(page)
    })

    test('liveModeCurrentClock: opens default live mode without login, zero console/page errors, clean disclaimer & 10-store flow', async ({
      page,
    }) => {
      const consoleErrors: string[] = []
      const pageErrors: string[] = []

      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrors.push(msg.text())
        }
      })
      page.on('pageerror', (err) => {
        pageErrors.push(err.message)
      })

      await page.goto('/')

      await expect(page.getByTestId('scenario-live')).toHaveAttribute('aria-pressed', 'true')
      await expect(
        page.getByText('Dữ liệu quán & dự báo là giả lập · Bản đồ nền OpenStreetMap'),
      ).toBeVisible()
      await expect(
        page.getByText(/Dữ liệu 10 quán & 100\.000 đơn hàng là giả lập/),
      ).toBeVisible()
      await expect(page.getByText(/© OpenStreetMap contributors/)).toBeVisible()

      const tryLunchBtn = page
        .getByRole('status')
        .getByRole('button', { name: 'Xem thử ca trưa 11:30' })
      const cards = page.locator('[data-testid^="store-card-"]')
      await expect(tryLunchBtn.or(cards.first())).toBeVisible()

      if (await tryLunchBtn.isVisible()) {
        await expect(page.getByText('Ngoài giờ phục vụ (07:00–18:00 giờ Việt Nam)')).toBeVisible()
        await expectNoHorizontalOverflow(page)
        await tryLunchBtn.click()
        await expect(cards).toHaveCount(10)
      } else {
        const unavailableItems = page.locator('[data-testid="unavailable-section"] li')
        const totalRendered = (await cards.count()) + (await unavailableItems.count())
        expect(totalRendered).toBe(10)
        await expect(cards.first()).toContainText('Đặt trước ngay')
        await expect(cards.first()).toContainText('Đến quán mới gọi')
        await expect(cards.first()).toContainText('10 phút tới:')
      }

      await expectNoHorizontalOverflow(page)
      expect(consoleErrors).toEqual([])
      expect(pageErrors).toEqual([])
    })
  })
}
