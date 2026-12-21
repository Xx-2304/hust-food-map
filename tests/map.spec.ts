import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 360, height: 800 } })

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

test.describe('OpenStreetMap Leaflet view, GPS fallback, and class deadline', () => {
  test('intercepts OSM tiles, preserves filters across List/Map toggle, draws route polyline for A and J', async ({
    page,
  }) => {
    const tileRequests: string[] = []
    await page.route('https://tile.openstreetmap.org/**', async (route) => {
      tileRequests.push(route.request().url())
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: TINY_PNG,
      })
    })

    await page.goto('/')
    await page.getByTestId('scenario-quiet').click()
    await page.getByTestId('time-0').click()

    const searchInput = page.getByLabel('Tìm món hoặc quán')
    await searchInput.fill('com ga')
    await expect(page.locator('[data-testid^="store-card-"]')).toHaveCount(3)

    // Switch to Map view and verify filter state preserved
    await page.getByTestId('view-map').click()
    await expect(searchInput).toHaveValue('com ga')
    await expect(page.getByText('Bản đồ OpenStreetMap · 10 quán giả lập')).toBeVisible()
    await expect(page.locator('.leaflet-control-attribution')).toContainText('OpenStreetMap')

    // All 10 simulated store markers must be rendered at their exact WGS84 nodes
    await expect(page.locator('[data-testid^="map-store-marker-"]')).toHaveCount(10)
    await expect.poll(() => tileRequests.length).toBeGreaterThan(0)
    expect(tileRequests[0]).toContain('tile.openstreetmap.org')

    // No horizontal overflow at 360px mobile viewport
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    )
    expect(overflow).toBe(false)

    // Click store J marker (maps to SHOP_J) and verify route 345 m
    await page.getByTestId('map-store-marker-J').click()
    const preview = page.getByTestId('route-preview')
    await expect(preview).toContainText('Bếp Chay Lá Non')
    await expect(preview).toContainText('345 m')
    await expect(page.locator('.leaflet-overlay-pane path')).toHaveCount(2) // casing + route stroke

    // Toggle back to List view, filter must still be preserved
    await page.getByTestId('view-list').click()
    await expect(searchInput).toHaveValue('com ga')
    await expect(page.locator('[data-testid^="store-card-"]')).toHaveCount(3)

    // Click "Xem đường đi" on Cơm Sân Trường (A) card -> switches directly to Map with 82 m polyline
    await page.getByTestId('store-card-A').getByRole('button', { name: 'Xem đường đi' }).click()
    await expect(page.getByTestId('route-preview')).toContainText('Cơm Sân Trường')
    await expect(page.getByTestId('route-preview')).toContainText('82 m')
    await expect(page.locator('.leaflet-overlay-pane path').first()).toBeVisible()
  })

  test('handles GPS permission denial and outside-HUST fallback while keeping manual origin D3', async ({
    page,
    context,
  }) => {
    await context.clearPermissions()
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (_ok: PositionCallback, err: PositionErrorCallback) => {
            err({
              code: 1,
              message: 'User denied Geolocation',
              PERMISSION_DENIED: 1,
              POSITION_UNAVAILABLE: 2,
              TIMEOUT: 3,
            } as GeolocationPositionError)
          },
        },
      })
    })

    await page.goto('/')
    await page.getByTestId('scenario-quiet').click()
    await page.getByTestId('use-gps-btn').click()

    await expect(page.getByTestId('gps-status')).toContainText('GPS')
    await page.getByLabel('Điểm xuất phát').selectOption('D3')
    await expect(page.getByLabel('Điểm xuất phát')).toHaveValue('D3')

    // Outside HUST (> 1.500 m)
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (ok: PositionCallback) => {
            ok({
              coords: {
                latitude: 21.05,
                longitude: 105.9,
                accuracy: 20,
                altitude: null,
                altitudeAccuracy: null,
                heading: null,
                speed: null,
              },
              timestamp: Date.now(),
            } as GeolocationPosition)
          },
        },
      })
    })

    await page.getByTestId('use-gps-btn').click()
    await expect(page.getByTestId('gps-status')).toContainText(
      'Bạn đang ở ngoài khu vực Bách khoa — hãy chọn điểm xuất phát thủ công',
    )
    await expect(page.getByLabel('Điểm xuất phát')).toHaveValue('D3')
  })

  test('evaluates 20-minute class deadline back to D3: A on-time both modes, B late walk-in yet on-time pre-order', async ({
    page,
  }) => {
    await page.goto('/')
    await page.getByTestId('scenario-quiet').click()
    await page.getByTestId('time-0').click()
    await page.getByLabel('Tìm món hoặc quán').fill('com ga')

    // Enable class deadline checker
    await page.getByTestId('deadline-toggle').click()
    await page.getByLabel('Giảng đường tiết tiếp theo').selectOption('D3')
    await page.getByLabel('Số phút còn lại').fill('20')
    await page.getByLabel('Thời gian ăn (phút)').fill('10')
    await page.getByLabel('Thời gian dự phòng (phút)').fill('2')

    const badgeA = page.getByTestId('deadline-badge-A')
    await expect(badgeA).toContainText('Đặt trước: Kịp')
    await expect(badgeA).toContainText('Đến quán: Kịp')

    const badgeB = page.getByTestId('deadline-badge-B')
    await expect(badgeB).toContainText('Đặt trước: Kịp')
    await expect(badgeB).toContainText('Đến quán: Trễ')

    // Open StoreDetails for B and confirm dual-mode deadline comparison renders
    await page.getByTestId('store-card-B').getByRole('button', { name: /Chi tiết/ }).click()
    const detailsDeadline = page.getByTestId('details-deadline')
    await expect(detailsDeadline).toContainText('Kịp')
    await expect(detailsDeadline).toContainText('Trễ')
    await expect(detailsDeadline).toContainText('19 phút 18 giây')
    await expect(detailsDeadline).toContainText('22 phút 36 giây')
  })
})
