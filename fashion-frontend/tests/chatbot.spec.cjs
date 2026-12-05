const { test, expect } = require('@playwright/test')

test('chat keeps history and context, renders variants and clears a pending turn on reset', async ({ page }) => {
  const bodies = []
  let releasePending
  await page.route('**/api/chat', async route => {
    bodies.push(route.request().postDataJSON())
    if (bodies.length === 2) await new Promise(resolve => { releasePending = resolve })
    await route.fulfill({ json: { context: 'signed-test-context', reply: 'Tìm thấy sản phẩm\nGiá đã xác nhận', suggestedProducts: [
      { id: 'p1', slug: 'polo-test', title: 'Áo thử nghiệm', price: 300000, matchedColor: 'Đen', matchedSize: 'L' }
    ] } }).catch(() => {})
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Mở chatbot' }).click()
  const input = page.getByPlaceholder('Nhập tin nhắn...')
  await input.fill('Tìm áo polo nam')
  await input.press('Enter')
  await expect(page.getByText('Đen · Size L')).toBeVisible()
  expect(bodies[0]).toEqual({ message: 'Tìm áo polo nam', history: [] })
  await expect(page.getByRole('link', { name: /Áo thử nghiệm/ })).toHaveAttribute('href', '/product/polo-test')
  await page.reload()
  await page.getByRole('button', { name: 'Mở chatbot' }).click()
  await input.fill('Chỉ màu đen')
  await input.press('Enter')
  await expect.poll(() => bodies.length).toBe(2)
  expect(bodies[1].context).toBe('signed-test-context')
  expect(bodies[1].history[0]).toEqual({ role: 'user', content: 'Tìm áo polo nam' })
  await page.getByRole('button', { name: 'Reset', exact: true }).click()
  releasePending()
  await expect(page.getByText('Xin chào! Bạn cần tìm hay tư vấn sản phẩm?')).toBeVisible()
  await expect(page.getByText('Áo thử nghiệm', { exact: true })).toHaveCount(0)
  await expect(input).toBeEnabled()
  await input.fill('Tìm áo sơ mi')
  await input.press('Enter')
  await expect.poll(() => bodies.length).toBe(3)
  expect(bodies[2]).toEqual({ message: 'Tìm áo sơ mi', history: [] })
})
