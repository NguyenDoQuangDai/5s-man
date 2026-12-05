const { test, expect } = require('@playwright/test')

const txnRef = 'c'.repeat(32)
const order = { id: 'order-navigation', status: 'processing', total: 256000, itemsSubtotal: 250000, shippingFee: 6000,
  paymentMethod: 'VNPAY', paymentStatus: 'PAID', fullName: 'Khách thử', phone: '0900000000', items: [
    { productId: 'p1', title: 'Áo thử', price: 250000, quantity: 1 },
  ] }
const payment = { orderId: order.id, txnRef, orderStatus: 'processing', paymentStatus: 'PAID', total: 256000,
  expiresAt: '2099-01-01T00:00:00Z', canPay: false }

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: [] }))
  await page.route(`**/api/payments/vnpay/${txnRef}/status`, route => route.fulfill({ json: payment }))
  await page.addInitScript(({ txnRef, order }) => {
    sessionStorage.setItem('5sman-vnpay:' + txnRef, JSON.stringify({ orderId: order.id, token: 'test-token', order }))
  }, { txnRef, order })
})

test('automatically opens OrderSuccess after five seconds and preserves VNPAY details on refresh', async ({ page }) => {
  await page.clock.install()
  await page.goto('/payment-result?txnRef=' + txnRef)
  await expect(page.getByTestId('payment-result-title')).toHaveText('Thanh toán thành công')
  await expect(page.getByRole('button', { name: 'Cập nhật kết quả' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Về trang chủ' })).toHaveCount(0)
  await page.clock.runFor(4000)
  await expect(page).toHaveURL(/payment-result/)
  await page.clock.runFor(1000)
  await expect(page).toHaveURL(/order-success\?orderId=order-navigation&txnRef=/)
  await expect(page.getByTestId('payment-summary')).toContainText('Phương thức: VNPAY')
  await expect(page.getByText('Áo thử', { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByTestId('payment-summary')).toContainText('Đã thanh toán')
  await expect(page.getByText('Áo thử', { exact: true })).toBeVisible()
  await expect(page.getByText('VNPAY Sandbox', { exact: true })).toHaveCount(0)
})

test('button opens OrderSuccess immediately with pending status intact', async ({ page }) => {
  await page.route(`**/api/payments/vnpay/${txnRef}/status`, route => route.fulfill({ json: { ...payment, paymentStatus: 'PENDING' } }))
  await page.goto('/payment-result?txnRef=' + txnRef)
  await page.getByRole('button', { name: 'Xem thông tin đơn hàng' }).click()
  await expect(page).toHaveURL(/order-success/)
  await expect(page.getByTestId('payment-summary')).toContainText('Chờ xác nhận thanh toán')
  await expect(page.getByTestId('payment-summary')).not.toContainText('Đã thanh toán')
})
