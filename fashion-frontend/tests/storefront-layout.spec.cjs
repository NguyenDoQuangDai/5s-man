const { test, expect } = require('@playwright/test')

for (const width of [390, 1440]) {
  test(`shared slider scrolls and keeps product links at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const products = Array.from({ length: 8 }, (_, index) => ({
      id: `test-${index}`, slug: `test-${index}`, title: `Sản phẩm ${index + 1}`,
      price: 200000 + index, soldCount: 100 - index,
    }))
    await page.route('**/api/products?*', route => route.fulfill({ json: products }))
    await page.route('**/api/recommendations?*', route => route.fulfill({ json: [] }))
    await page.goto('/')
    const slider = page.locator('#ban-chay')
    const track = slider.getByRole('region', { name: 'Danh sách sản phẩm cuộn ngang' })
    await expect(track.locator('article')).toHaveCount(8)
    await expect(track.getByRole('link', { name: 'Xem chi tiết' }).first()).toHaveAttribute('href', '/product/test-0')
    await slider.getByRole('button', { name: 'Trang sản phẩm tiếp theo' }).click()
    await expect.poll(() => track.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}
