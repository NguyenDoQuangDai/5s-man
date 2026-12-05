const { test, expect } = require('@playwright/test')

const order = {
  id: '123', status: 'processing', total: 106000, itemsSubtotal: 100000,
  shippingFee: 6000, shippingRouteStatus: 'ESTIMATED',
  fullName: 'Nguyễn Văn A', phone: '0900000000', email: 'a@example.com',
  note: 'Ghi chú cũ', deliveryFormattedAddress: '12 Phố A, Hà Nội',
  addressLine: 'Địa chỉ cũ', city: 'Hà Nội', deliveryAddressSource: 'GOGODUK', items: [],
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('fashion-demo-auth', JSON.stringify({
    accessToken: 'test-token', user: { roles: ['ADMIN'] },
  })))
  await page.route('**/api/**', route => route.fulfill({ json: [] }))
})

test('delivery fields are read-only and saving a note only sends editable fields', async ({ page }) => {
  let submitted
  await page.route('**/api/admin/orders/123', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: order })
    submitted = route.request().postDataJSON()
    return route.fulfill({ json: { ...order, note: submitted.note } })
  })

  await page.goto('/admin/orders/123/edit')
  const sectionHeadings = page.locator('form h2')
  await expect(sectionHeadings.first()).toHaveText('Trạng thái đơn')
  for (const label of ['Tên người nhận', 'Số điện thoại', 'Email']) {
    await expect(page.getByLabel(label, { exact: true })).toHaveAttribute('readonly', '')
  }
  const address = page.getByRole('textbox', { name: 'Địa chỉ giao hàng' })
  await expect(address).toHaveValue('12 Phố A, Hà Nội')
  await expect(address).toHaveAttribute('readonly', '')
  await expect(address).toHaveCSS('background-color', 'rgb(245, 245, 245)')
  await address.click()
  await expect(address).toBeFocused()
  await expect(page.getByLabel('Tỉnh/Thành')).toHaveCount(0)
  await expect(page.getByLabel('Phí vận chuyển')).toHaveValue('6.000 đ')
  await expect(page.getByLabel('Phí vận chuyển')).toHaveAttribute('readonly', '')
  await page.getByLabel('Ghi chú').fill('Giao sau 18h')
  await expect(page.getByLabel('Tổng tiền')).toHaveValue('106.000 đ')
  await page.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect.poll(() => submitted).toEqual({ status: 'processing', note: 'Giao sau 18h' })
  await expect(page.getByLabel('Tổng tiền')).toHaveValue('106.000 đ')
})

test('legacy order shows its historical address without exposing old edit fields', async ({ page }) => {
  await page.route('**/api/admin/orders/123', route => route.fulfill({ json: {
    ...order, deliveryFormattedAddress: null, deliveryAddressSource: null,
    addressLine: 'Phố cũ', city: 'Hà Nội', itemsSubtotal: null,
  } }))
  await page.goto('/admin/orders/123/edit')
  const address = page.getByRole('textbox', { name: 'Địa chỉ giao hàng' })
  await expect(address).toHaveValue('Phố cũ, Hà Nội')
  await expect(address).toHaveAttribute('readonly', '')
  await expect(page.getByLabel('Tỉnh/Thành')).toHaveCount(0)
})

for (const [from, finished] of [['processing', 'completed'], ['shipping', 'cancelled']]) {
  test(`admin can save a note when changing ${from} to ${finished} and it then becomes read-only`, async ({ page }) => {
    let submitted
    await page.route('**/api/admin/orders/123', route => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { ...order, status: from } })
      submitted = route.request().postDataJSON()
      return route.fulfill({ json: { ...order, ...submitted } })
    })
    await page.goto('/admin/orders/123/edit')
    const status = page.locator('select[name=status]')
    await status.selectOption(finished)
    const note = page.getByLabel('Ghi chú', { exact: true })
    await note.fill('Ghi chú cuối')
    const save = page.getByRole('button', { name: 'Lưu', exact: true })
    await save.click()
    await expect.poll(() => submitted).toEqual({ status: finished, note: 'Ghi chú cuối' })
    await expect(note).toHaveValue('Ghi chú cuối')
    await expect(note).toHaveAttribute('readonly', '')
    await expect(note).toHaveCSS('background-color', 'rgb(245, 245, 245)')
    const address = page.getByRole('textbox', { name: 'Địa chỉ giao hàng' })
    await expect(address).toHaveValue('12 Phố A, Hà Nội')
    await expect(address).toHaveAttribute('readonly', '')
    await expect(status).toBeDisabled()
    await expect(save).toBeDisabled()
  })
}

test('orders table shows Vietnam updated time and keeps only the edit action', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/api/admin/orders', route => route.fulfill({ json: [
    { ...order, createdAt: '2026-12-03T12:00:00Z', updatedAt: '2026-12-03T18:15:00Z' },
    { ...order, id: '124', createdAt: '2026-12-02T12:00:00Z', updatedAt: null },
  ] }))
  await page.goto('/admin/orders')
  const table = page.getByRole('region', { name: 'Bảng đơn hàng' })
  await expect(table.getByText('Cập nhật lần cuối')).toBeVisible()
  await expect(table.getByText('04/12/2026 01:15')).toBeVisible()
  await expect(table.getByText('—', { exact: true })).toBeVisible()
  await expect(table.locator('select')).toHaveCount(0)
  await expect(table.getByRole('link', { name: 'Sửa' }).first()).toHaveAttribute('href', '/admin/orders/123/edit')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
