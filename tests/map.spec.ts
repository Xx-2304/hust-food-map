import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 360, height: 800 } })

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T12:15:00Z'))
  await page.route('https://tile.openstreetmap.org/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG }),
  )
})

test('shows 20 real pins, routes to the same place as the list and keeps filters', async ({ page }) => {
  await page.goto('/')
  const search = page.getByRole('searchbox', { name: 'Tìm món hoặc quán' })
  await search.fill('kombo')
  const card = page.getByTestId('store-card-osm-way-708550660')
  await card.getByRole('button', { name: 'Xem đường đi' }).click()

  await expect(page.locator('[data-testid^="map-store-marker-"]')).toHaveCount(20)
  await expect(page.locator('.leaflet-overlay-pane path')).toHaveCount(2)
  await expect(page.getByTestId('route-preview')).toContainText('46 Trần Đại Nghĩa')
  await expect(page.locator('.leaflet-control-attribution')).toContainText('OpenStreetMap')
  await expect(page.getByRole('button', { name: 'Quán mô phỏng' })).toHaveCount(0)

  await page.getByTestId('view-list').click()
  await expect(search).toHaveValue('kombo')
  await expect(card).toBeVisible()
})

test('keeps keyboard focus when a pin is selected and keeps the zoom on clock updates', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('view-map').click()
  const pin = page.getByTestId('map-store-marker-osm-way-708550660')
  await pin.focus()
  await page.keyboard.press('Enter')
  await expect(pin).toBeFocused()
  await expect(pin).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('route-preview')).toContainText('Kombo')

  const origin = page.getByTestId('map-origin-marker')
  const gap = async () => {
    const [a, b] = await Promise.all([pin.boundingBox(), origin.boundingBox()])
    if (!a || !b) throw new Error('Route pins are missing')
    return Math.hypot(a.x - b.x, a.y - b.y)
  }
  const before = await gap()
  await page.locator('.leaflet-control-zoom-out').click()
  const zoomed = await gap()
  expect(zoomed).toBeLessThan(before * 0.65)
  await page.getByRole('searchbox').fill('kombo')
  expect(await gap()).toBeCloseTo(zoomed, 0)
})

test('ignores a pending GPS response after the origin is set manually', async ({ page }) => {
  await page.addInitScript(() => {
    const browser = window as Window & { gpsCallback?: PositionCallback }
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition: (callback: PositionCallback) => { browser.gpsCallback = callback } },
    })
  })
  await page.goto('/')
  await page.getByTestId('use-gps-btn').click()
  await expect(page.getByTestId('use-gps-btn')).toBeDisabled()
  const start = page.getByLabel('Điểm xuất phát', { exact: true })
  await start.selectOption('C1')
  await page.evaluate(() => {
    const browser = window as Window & { gpsCallback?: PositionCallback }
    browser.gpsCallback?.({ coords: { latitude: 21.004773, longitude: 105.845011 } } as GeolocationPosition)
  })
  await expect(start).toHaveValue('C1')
  await expect(page.getByTestId('use-gps-btn')).toBeEnabled()
})

test('keeps the manual origin if location permission is denied', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_ok: PositionCallback, fail: PositionErrorCallback) =>
          fail({ code: 1 } as GeolocationPositionError),
      },
    })
  })
  await page.goto('/')
  await page.getByTestId('use-gps-btn').click()
  await expect(page.getByTestId('gps-status')).toContainText('từ chối quyền GPS')
  await expect(page.getByLabel('Điểm xuất phát', { exact: true })).toHaveValue('D3')
})
