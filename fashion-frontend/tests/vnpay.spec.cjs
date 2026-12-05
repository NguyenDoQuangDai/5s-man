const { test, expect } = require('@playwright/test')

const ref = 'a'.repeat(32)
const token = 'guest-payment-test-token'
const payment = { orderId: 'order-vnpay', txnRef: ref, paymentStatus: 'PENDING', orderStatus: 'processing', total: 256000,
  expiresAt: '2099-10-22T10:15:00Z', expired: false, requiresReview: false, canPay: true }
const order = { id: 'order-vnpay', status: 'processing', total: 256000, itemsSubtotal: 250000, shippingFee: 6000,
  paymentMethod: 'VNPAY', paymentStatus: 'PENDING', paymentTxnRef: ref, paymentRequiresReview: true,
  fullName: 'Test Guest', phone: '0900000000', email: '', note: '', items: [], deliveryFormattedAddress: 'Hà Nội' }

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: [] }))
  await page.addInitScript(({ ref, token }) => {
    sessionStorage.setItem('5sman-vnpay:' + ref, JSON.stringify({ orderId: 'order-vnpay', token }))
  }, { ref, token })
})

test('checkout sends VNPAY with server shipping total, stores access and redirects to Sandbox', async ({ page }) => {
  const cart = [{ productId: 'p1', title: 'Áo nam', price: 125000, quantity: 2, colorId: 'black', sizeId: 'M', variantKey: 'p1::black::M' }]
  await page.addInitScript(items => localStorage.setItem('fashion-demo-cart', JSON.stringify(items)), cart)
  await page.route('**/api/products/p1', route => route.fulfill({ json: { id: 'p1', colors: [{ colorId: 'black', sizes: [{ sizeId: 'M', inventory: 10 }] }] } }))
  await page.route('**/api/addresses/suggest?*', route => route.fulfill({ json: { predictions: [{ placeId: 'id', mainText: 'Gợi ý' }] } }))
  await page.route('**/api/addresses/resolve?*', route => route.fulfill({ json: { result: { address: 'Hà Nội', lat: 21, lon: 105, placeId: 'id' } } }))
  await page.route('**/api/checkout/quote', route => route.fulfill({ json: { itemsSubtotal: 250000, shippingFee: 6000, total: 256000, distanceMeters: 6000.01 } }))
  let submitted, created
  await page.route('**/api/checkout', route => {
    submitted = route.request().postDataJSON()
    return route.fulfill({ json: { orderId: order.id, txnRef: ref, paymentAccessToken: token, order } })
  })
  await page.route('**/api/payments/vnpay/create', async route => {
    created = route.request().postDataJSON()
    expect(route.request().headers()['x-payment-token']).toBe(token)
    return route.fulfill({ json: { paymentUrl: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?test=1', txnRef: ref, expiresAt: payment.expiresAt } })
  })
  await page.route('https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?*', route => route.fulfill({ contentType: 'text/html', body: '<h1>Sandbox test</h1>' }))
  await page.goto('/cart')
  await page.getByPlaceholder('Họ tên người nhận').fill('Test Guest')
  await page.getByPlaceholder('Số điện thoại người nhận').fill('0900000000')
  await page.getByRole('textbox', { name: 'Tìm địa chỉ giao hàng' }).fill('Hà Nội')
  await page.getByRole('button', { name: 'Gợi ý', exact: true }).click()
  await page.getByRole('radio', { name: /VNPAY/ }).check()
  await page.getByRole('button', { name: 'Xác nhận đặt hàng' }).click()
  await expect(page).toHaveURL(/sandbox.vnpayment.vn\/paymentv2\/vpcpay.html/)
  expect(submitted.paymentMethod).toBe('VNPAY'); expect(submitted.expectedTotal).toBe(256000); expect(submitted.expectedShippingFee).toBe(6000)
  expect(created).toEqual({ orderId: order.id })
})

test('initialization failure opens the same order result instead of creating another order', async ({ page }) => {
  let initializations = 0, checkouts = 0
  await page.route('**/api/payments/vnpay/create', route => { initializations++; return route.fulfill({ status: 503, json: { message: 'Tạm thời chưa lấy được URL.' } }) })
  await page.route(`**/api/payments/vnpay/${ref}/status`, route => route.fulfill({ json: payment }))
  await page.route('**/api/checkout', route => { checkouts++; return route.fulfill({ status: 500 }) })
  await page.goto('/payment-result?txnRef=' + ref)
  await page.getByRole('button', { name: 'Tiếp tục thanh toán VNPAY' }).click()
  expect(initializations).toBe(1); expect(checkouts).toBe(0)
  await expect(page.getByTestId('payment-result-title')).toHaveText('Đang chờ xác nhận thanh toán')
})

test('forged Return success never overrides database PENDING', async ({ page }) => {
  await page.route(`**/api/payments/vnpay/${ref}/status`, route => route.fulfill({ json: payment }))
  await page.route('**/api/payments/vnpay/verify-return', route => route.fulfill({ status: 400, json: { message: 'Invalid checksum' } }))
  await page.goto(`/payment-result?vnp_TxnRef=${ref}&vnp_ResponseCode=00&vnp_SecureHash=fake`)
  await expect(page.getByTestId('payment-result-title')).toHaveText('Đang chờ xác nhận thanh toán')
  await expect(page.getByText(/Không xác minh được dữ liệu Return/)).toBeVisible()
  await expect(page.getByText('Thanh toán thành công', { exact: true })).toHaveCount(0)
})

test('verified Return cancellation is a hint while database still awaits IPN', async ({ page }) => {
  await page.route(`**/api/payments/vnpay/${ref}/status`, route => route.fulfill({ json: payment }))
  await page.route('**/api/payments/vnpay/verify-return', route => route.fulfill({ json: { payment, gatewayOutcome: 'CANCELLED' } }))
  await page.goto(`/payment-result?vnp_TxnRef=${ref}&vnp_SecureHash=verified-by-backend`)
  await expect(page.getByText('Bạn đã hủy tại cổng VNPAY; hệ thống đang chờ xác nhận kết quả.')).toBeVisible()
  await expect(page.getByTestId('payment-result-title')).toHaveText('Đang chờ xác nhận thanh toán')
})

test('expired unknown payment stays pending and offers no payment URL', async ({ page }) => {
  await page.route(`**/api/payments/vnpay/${ref}/status`, route => route.fulfill({ json: { ...payment, expired: true, canPay: false, requiresReview: true } }))
  await page.goto('/payment-result?txnRef=' + ref)
  await expect(page.getByTestId('payment-result-title')).toHaveText('Đã hết thời gian thanh toán — đang chờ xác minh')
  await expect(page.getByRole('button', { name: 'Tiếp tục thanh toán VNPAY' })).toHaveCount(0)
  await expect(page.getByText(/Đơn hàng và tồn kho vẫn được giữ/)).toBeVisible()
})

test('refreshing paid result only reads status and shows zero collection on delivery', async ({ page }) => {
  let creates = 0
  await page.route('**/api/payments/vnpay/create', route => { creates++; return route.fulfill({ status: 409 }) })
  await page.route(`**/api/payments/vnpay/${ref}/status`, route => route.fulfill({ json: { ...payment, paymentStatus: 'PAID', canPay: false } }))
  await page.goto('/payment-result?txnRef=' + ref)
  await expect(page.getByTestId('payment-result-title')).toHaveText('Thanh toán thành công')
  for (let i = 0; i < 2; i++) { await page.reload(); await expect(page.getByTestId('payment-result-title')).toHaveText('Thanh toán thành công') }
  await expect(page.getByText('Cần thu khi giao: 0 đ')).toBeVisible()
  expect(creates).toBe(0)
})

test('guest access denial shows no order details', async ({ page }) => {
  await page.route(`**/api/payments/vnpay/${ref}/status`, route => route.fulfill({ status: 403, json: { message: 'Bạn không có quyền truy cập giao dịch này.' } }))
  await page.goto('/payment-result?txnRef=' + ref)
  await expect(page.getByRole('alert')).toHaveText('Bạn không có quyền truy cập giao dịch này.')
  await expect(page.getByText('Tổng đơn:')).toHaveCount(0)
})

test('late status from another transaction cannot overwrite the current payment result', async ({ page }) => {
  let previous
  const next = 'b'.repeat(32)
  await page.route(`**/api/payments/vnpay/${ref}/status`, route => { previous = route })
  await page.route(`**/api/payments/vnpay/${next}/status`, route => route.fulfill({ json: { ...payment, txnRef: next, orderId: 'current-order', paymentStatus: 'PAID', canPay: false } }))
  await page.goto('/payment-result?txnRef=' + ref)
  await expect.poll(() => Boolean(previous)).toBe(true)
  await page.evaluate(next => {
    history.pushState({}, '', '/payment-result?txnRef=' + next)
    dispatchEvent(new PopStateEvent('popstate'))
  }, next)
  await expect(page.getByTestId('payment-result-title')).toHaveText('Thanh toán thành công')
  const lateResponse = page.waitForResponse(response => response.url().includes(`/api/payments/vnpay/${ref}/status`))
  await previous.fulfill({ json: payment })
  await (await lateResponse).finished()
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(page.getByTestId('payment-result-title')).toHaveText('Thanh toán thành công')
  await expect(page.getByTestId('payment-result-title')).toHaveText('Thanh toán thành công')
  await expect(page.getByText('current-order', { exact: true })).toBeVisible()
  await expect(page.getByText('order-vnpay', { exact: true })).toHaveCount(0)
})

async function admin(page) {
  await page.addInitScript(() => localStorage.setItem('fashion-demo-auth', JSON.stringify({ accessToken: 'admin-test', user: { roles: ['ADMIN'] } })))
}

for (const [reason, title] of [['CANCELLED', 'Đã hủy thanh toán'], ['GATEWAY_FAILED', 'Thanh toán không thành công']]) {
  test(`database final failure ${reason} is shown clearly and cannot pay again`, async ({ page }) => {
    await page.route(`**/api/payments/vnpay/${ref}/status`, route => route.fulfill({ json: { ...payment, paymentStatus: 'FAILED', orderStatus: 'cancelled', canPay: false, failureReason: reason } }))
    await page.goto('/payment-result?txnRef=' + ref)
    await expect(page.getByTestId('payment-result-title')).toHaveText(title)
    await expect(page.getByRole('button', { name: 'Tiếp tục thanh toán VNPAY' })).toHaveCount(0)
  })
}

test('cancelled order with unresolved payment does not claim inventory is still held', async ({ page }) => {
  await page.route(`**/api/payments/vnpay/${ref}/status`, route => route.fulfill({ json: { ...payment, orderStatus: 'cancelled', canPay: false, requiresReview: true } }))
  await page.goto('/payment-result?txnRef=' + ref)
  await expect(page.getByText(/Đơn đã hủy nhưng kết quả thanh toán chưa được xác minh/)).toBeVisible()
  await expect(page.getByText(/Đơn hàng và tồn kho vẫn được giữ/)).toHaveCount(0)
})

test('admin resolution requires note and Sandbox confirmation and displays immutable audit history', async ({ page }) => {
  await admin(page)
  let current = { ...order }, currentPayment = { ...payment, expired: true, requiresReview: true, canPay: false }, history = [], submitted
  await page.route('**/api/admin/orders/order-vnpay', route => route.fulfill({ json: current }))
  await page.route('**/api/admin/orders/order-vnpay/payment', route => route.fulfill({ json: { payment: currentPayment, history } }))
  await page.route('**/api/admin/orders/order-vnpay/payment/resolve', route => {
    submitted = route.request().postDataJSON()
    current = { ...current, paymentStatus: 'PAID', paymentRequiresReview: false }
    currentPayment = { ...currentPayment, paymentStatus: 'PAID', requiresReview: false }
    history = [{ id: 'audit-1', source: 'ADMIN', actorName: 'admin@example.invalid', previousStatus: 'PENDING', newStatus: 'PAID', note: submitted.note, createdAt: new Date().toISOString() }]
    return route.fulfill({ json: currentPayment })
  })
  await page.goto('/admin/orders/order-vnpay/edit')
  const button = page.getByRole('button', { name: 'Lưu kết luận đối soát' })
  await expect(button).toBeDisabled()
  await page.getByRole('textbox', { name: 'Ghi chú đối soát', exact: true }).fill('Đã kiểm tra mã giao dịch và số tiền trên Sandbox.')
  await expect(button).toBeDisabled()
  await page.getByRole('checkbox', { name: /Tôi đã kiểm tra giao dịch/ }).check()
  await expect(button).toBeEnabled(); await button.click()
  await expect(page.getByText('admin@example.invalid')).toBeVisible()
  await expect(page.getByText('Đã kiểm tra mã giao dịch và số tiền trên Sandbox.', { exact: true })).toBeVisible()
  expect(submitted.status).toBe('PAID'); expect(submitted.sandboxChecked).toBe(true); expect(submitted).not.toHaveProperty('actorId')
  await expect(button).toHaveCount(0)
})

test('payment reload unlocks shipping while preserving the order draft and shows one payment summary', async ({ page }) => {
  await admin(page)
  let mode = 'pending'
  let orderReads = 0
  await page.route('**/api/admin/orders/order-vnpay', route => {
    orderReads += 1
    return route.fulfill({ json: order })
  })
  await page.route('**/api/admin/orders/order-vnpay/payment', route => {
    if (mode === 'failure') return route.fulfill({ status: 503, body: 'Giao dịch tạm thời không khả dụng' })
    const current = mode === 'paid' ? { ...payment, paymentStatus: 'PAID', paidAt: '2026-12-03T18:15:00Z' } : payment
    const history = mode === 'paid' ? [{
      id: 'ipn-1', source: 'IPN', previousStatus: 'PENDING', newStatus: 'PAID',
      createdAt: current.paidAt, note: 'IPN xác nhận thanh toán thành công.',
      evidence: 'vnp_ResponseCode=00&vnp_TransactionStatus=00',
    }] : []
    return route.fulfill({ json: { payment: current, responseCode: '00', transactionStatus: '00', transactionNo: '654321', history } })
  })
  await page.goto('/admin/orders/order-vnpay/edit')
  const select = page.locator('select[name=status]')
  const panel = page.getByTestId('admin-payment-panel')
  const reload = panel.getByRole('button', { name: 'Tải lại thông tin thanh toán' })
  await expect(reload).toBeEnabled()
  await expect(select.locator('option[value=shipping]')).toHaveCount(0)
  await expect(select.locator('option[value=cancelled]')).toHaveCount(1)
  const note = page.getByLabel('Ghi chú', { exact: true })
  await note.fill('Giữ ghi chú nháp')
  await select.selectOption('cancelled')
  mode = 'failure'
  await reload.click()
  await expect(panel.getByRole('alert')).toContainText('Giao dịch tạm thời không khả dụng')
  await expect(note).toHaveValue('Giữ ghi chú nháp')
  await expect(select).toHaveValue('cancelled')

  mode = 'paid'
  await reload.click()
  await expect(panel.getByText('Đã thanh toán', { exact: true })).toBeVisible()
  await expect(panel.getByText('04/12/2026 01:15', { exact: true })).toBeVisible()
  await expect(page.getByTestId('payment-summary')).toHaveCount(0)
  await expect(page.getByText('Hiện tại: Đang xử lý', { exact: true })).toBeVisible()
  await expect(select.locator('option[value=shipping]')).toHaveCount(1)
  await expect(select.locator('option[value=cancelled]')).toHaveCount(1)
  await expect(select).toHaveValue('cancelled')
  await expect(note).toHaveValue('Giữ ghi chú nháp')
  await expect(reload).toHaveCount(0)
  await expect(panel.getByText('Số giao dịch VNPay: 654321')).toBeVisible()
  await expect(panel.getByText('IPN xác nhận thanh toán thành công.')).toBeVisible()
  await expect(panel.getByText('vnp_ResponseCode=00&vnp_TransactionStatus=00')).toBeVisible()
  await expect(panel.locator('details')).toHaveCount(0)
  expect(orderReads).toBe(1)
})

test('payment reload preserves the draft when another operation finishes the order', async ({ page }) => {
  await admin(page)
  const confirmed = { ...payment, paymentStatus: 'PAID', requiresReview: true, paidAt: '2026-12-03T18:15:00Z' }
  let current = confirmed
  let writes = 0
  await page.route('**/api/admin/orders/order-vnpay', route => {
    if (route.request().method() !== 'GET') writes += 1
    return route.fulfill({ json: { ...order, paymentStatus: 'PAID', paymentRequiresReview: true } })
  })
  await page.route('**/api/admin/orders/order-vnpay/payment', route => route.fulfill({ json: { payment: current, history: [] } }))
  await page.goto('/admin/orders/order-vnpay/edit')
  const reload = page.getByRole('button', { name: 'Tải lại thông tin thanh toán' })
  await expect(reload).toBeEnabled()
  const select = page.locator('select[name=status]')
  const note = page.getByLabel('Ghi chú', { exact: true })
  await select.selectOption('shipping')
  await note.fill('Đang chỉnh sửa')
  current = { ...confirmed, orderStatus: 'cancelled', requiresReview: false }
  await reload.click()
  await expect(page.getByText('Hiện tại: Đã hủy', { exact: true })).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('Thay đổi chưa lưu')
  await expect(select).toHaveValue('shipping')
  await expect(select).toBeDisabled()
  await expect(note).toHaveValue('Đang chỉnh sửa')
  await expect(note).toHaveAttribute('readonly', '')
  await expect(page.getByRole('button', { name: 'Lưu', exact: true })).toBeDisabled()
  await expect(reload).toHaveCount(0)
  expect(writes).toBe(0)
})
