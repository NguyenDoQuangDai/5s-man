const { test, expect } = require('@playwright/test')

const baseQuote = { distanceMeters: 6000.01, itemsSubtotal: 250000, shippingFee: 6000, total: 256000 }
const cart = [{ productId: 'p1', title: 'Áo nam', price: 100000, quantity: 2,
  colorId: 'black', sizeId: 'M', variantKey: 'p1::black::M' }]
test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: [] }))
  await page.route('**/api/products/p1', route => route.fulfill({ json: {
    id: 'p1', price: 125000, colors: [{ colorId: 'black', sizes: [{ sizeId: 'M', inventory: 10, price: 100000 }] }],
  } }))
  await page.route('**/api/addresses/suggest?*', route => route.fulfill({ json: { predictions: [{ placeId: 'id', mainText: 'Gợi ý' }] } }))
  await page.route('**/api/addresses/resolve?*', route => route.fulfill({ json: { result: { address: 'Hà Nội', lat: 21, lon: 105, placeId: 'id' } } }))
  await page.route('**/api/checkout/quote', route => route.fulfill({ json: baseQuote }))
  await page.addInitScript(items => localStorage.setItem('fashion-demo-cart', JSON.stringify(items)), cart)
})

async function openAndSelect(page) {
  await page.goto('/cart')
  await page.getByPlaceholder('Họ tên người nhận').fill('Nguyễn Văn A')
  await page.getByPlaceholder('Số điện thoại người nhận').fill('0900000000')
  await page.getByRole('textbox', { name: 'Tìm địa chỉ giao hàng' }).fill('Hà Nội')
  await page.getByRole('button', { name: 'Gợi ý', exact: true }).click()
}

test('displays server subtotal, fee and total and sends accepted amounts', async ({ page }) => {
  let submitted
  await page.route('**/api/checkout', route => {
    submitted = route.request().postDataJSON()
    return route.fulfill({ json: { orderId: 'id', order: { id: 'id', ...baseQuote, deliveryFormattedAddress: 'Hà Nội', items: [] } } })
  })
  await openAndSelect(page)
  await expect(page.getByText('Đơn giá: 125.000 đ', { exact: true })).toBeVisible()
  await expect(page.getByTestId('shipping-fee')).toHaveText('6.000 đ')
  await expect(page.getByTestId('checkout-total')).toHaveText('256.000 đ')
  await page.getByRole('button', { name: 'Xác nhận đặt hàng' }).click()
  await expect(page).toHaveURL(/order-success/)
  expect(submitted.expectedShippingFee).toBe(6000)
  expect(submitted.expectedTotal).toBe(256000)
  await expect(page.getByText('6.000 đ', { exact: true })).toBeVisible()
  await expect(page.getByRole('complementary').getByText('250.000 đ', { exact: true })).toBeVisible()
})

test('marks estimated distance while still showing a payable shipping fee', async ({ page }) => {
  await page.route('**/api/checkout/quote', route => route.fulfill({ json: {
    ...baseQuote, shippingRouteStatus: 'ESTIMATED',
  } }))
  await openAndSelect(page)
  await expect(page.getByTestId('shipping-fee')).toHaveText('6.000 đ')
  await expect(page.getByText(/Khoảng cách vận chuyển ước tính/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Xác nhận đặt hàng' })).toBeEnabled()
})

test('ignores late shipping quote after address editing and blocks submit while pending', async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.fetch.bind(window)
    window.fetch = (url, options) => original(url, String(url).includes('/checkout/quote') ? { ...options, signal: undefined } : options)
  })
  let pending
  await page.route('**/api/checkout/quote', route => { pending = route })
  await openAndSelect(page)
  await expect.poll(() => Boolean(pending)).toBe(true)
  await expect(page.getByRole('button', { name: 'Xác nhận đặt hàng' })).toBeDisabled()
  await page.getByRole('textbox', { name: 'Tìm địa chỉ giao hàng' }).fill('Địa chỉ khác')
  await pending.fulfill({ json: baseQuote })
  await expect(page.getByTestId('checkout-total')).toHaveText('Chưa có báo giá')
  await expect(page.getByRole('button', { name: 'Xác nhận đặt hàng' })).toBeDisabled()
})

test('recalculates quote after quantity change', async ({ page }) => {
  await page.route('**/api/checkout/quote', route => {
    const quantity = route.request().postDataJSON().items[0].quantity
    return route.fulfill({ json: { ...baseQuote, itemsSubtotal: quantity * 125000, total: quantity * 125000 + 6000 } })
  })
  await openAndSelect(page)
  await expect(page.getByTestId('checkout-total')).toHaveText('256.000 đ')
  await page.getByRole('spinbutton').fill('3')
  await expect(page.getByTestId('checkout-total')).toHaveText('381.000 đ')
})

test('409 updates quote and requires a second explicit confirmation', async ({ page }) => {
  let submits = 0
  const changed = { ...baseQuote, distanceMeters: 7001, shippingFee: 9000, total: 259000 }
  await page.route('**/api/checkout', route => {
    submits++
    if (submits === 1) return route.fulfill({ status: 409, json: { code: 'CHECKOUT_QUOTE_CHANGED', message: 'Vui lòng xác nhận tổng tiền mới.', quote: changed } })
    expect(route.request().postDataJSON().expectedShippingFee).toBe(9000)
    expect(route.request().postDataJSON().expectedTotal).toBe(259000)
    return route.fulfill({ json: { orderId: 'id', order: { ...changed, items: [] } } })
  })
  await openAndSelect(page)
  await page.getByRole('button', { name: 'Xác nhận đặt hàng' }).click()
  await expect(page.getByTestId('checkout-total')).toHaveText('259.000 đ')
  await expect(page.getByText('Vui lòng xác nhận tổng tiền mới.')).toBeVisible()
  expect(submits).toBe(1)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('fashion-demo-cart')).length)).toBe(1)
  await page.getByRole('button', { name: 'Xác nhận đặt hàng' }).click()
  await expect(page).toHaveURL(/order-success/)
  expect(submits).toBe(2)
})

test('refreshes the price and quote if the catalog changes during checkout', async ({ page }) => {
  let price = 125000, submits = 0
  await page.route('**/api/products/p1', route => route.fulfill({ json: {
    id: 'p1', price, colors: [{ colorId: 'black', sizes: [{ sizeId: 'M', inventory: 10, price: 100000 }] }],
  } }))
  await page.route('**/api/checkout/quote', route => route.fulfill({ json: {
    ...baseQuote, itemsSubtotal: price * 2, total: price * 2 + 6000,
  } }))
  await page.route('**/api/checkout', route => {
    submits++
    if (submits === 1) {
      price = 130000
      return route.fulfill({ status: 409, json: { code: 'CHECKOUT_QUOTE_CHANGED', message: 'Giá bán đã thay đổi.' } })
    }
    expect(route.request().postDataJSON().expectedTotal).toBe(266000)
    return route.fulfill({ json: { orderId: 'id', order: { ...baseQuote, items: [] } } })
  })
  await openAndSelect(page)
  const submit = page.getByRole('button', { name: 'Xác nhận đặt hàng' })
  await submit.click()
  await expect(page.getByTestId('checkout-total')).toHaveText('266.000 đ')
  await expect(page.getByText('Đơn giá: 130.000 đ', { exact: true })).toBeVisible()
  await expect(page.getByText('Giá bán đã thay đổi.')).toBeVisible()
  expect(submits).toBe(1)
  await submit.click()
  await expect(page).toHaveURL(/order-success/)
})

test('VNPay unavailable preserves the quote for a manual switch to COD', async ({ page }) => {
  await page.route('**/api/checkout', route => {
    const order = route.request().postDataJSON()
    if (order.paymentMethod === 'VNPAY') {
      return route.fulfill({ status: 503, json: {
        code: 'VNPAY_UNAVAILABLE', message: 'Thanh toán VNPAY chưa được cấu hình. Vui lòng chọn COD.',
      } })
    }
    expect(order.paymentMethod).toBe('COD')
    expect(order.expectedTotal).toBe(baseQuote.total)
    return route.fulfill({ json: { orderId: 'id', order: { ...baseQuote, items: [] } } })
  })
  await openAndSelect(page)
  const submit = page.getByRole('button', { name: 'Xác nhận đặt hàng' })
  await page.getByRole('radio', { name: /VNPAY/ }).check()
  await submit.click()
  await expect(page.getByText('Thanh toán VNPAY chưa được cấu hình. Vui lòng chọn COD.')).toBeVisible()
  await expect(page.getByTestId('checkout-total')).toHaveText('256.000 đ')
  await page.getByRole('radio', { name: /^COD/ }).check()
  await submit.click()
  await expect(page).toHaveURL(/order-success/)
})

for (const [code, status] of [['SHIPPING_NO_ROAD_ROUTE', 422], ['SHIPPING_TIMEOUT', 504], ['SHIPPING_PROVIDER_UNAVAILABLE', 503]]) {
  test(`${code} never displays a free quote and allows retry`, async ({ page }) => {
    let calls = 0
    await page.route('**/api/checkout/quote', route => {
      if (++calls === 1) return route.fulfill({ status, json: { code, message: 'Không lấy được tuyến đường. Vui lòng thử lại hoặc chọn địa chỉ khác.' } })
      return route.fulfill({ json: baseQuote })
    })
    await openAndSelect(page)
    await expect(page.getByRole('alert')).toContainText('Không lấy được tuyến đường')
    await expect(page.getByTestId('shipping-fee')).toHaveText('Chưa có báo giá')
    await expect(page.getByRole('button', { name: 'Xác nhận đặt hàng' })).toBeDisabled()
    await page.getByRole('button', { name: 'Thử lại báo giá', exact: true }).click()
    await expect(page.getByTestId('checkout-total')).toHaveText('256.000 đ')
  })
}

test('respects provider retry delay without automatic retry loops', async ({ page }) => {
  let calls = 0
  await page.route('**/api/checkout/quote', route => {
    calls++
    return route.fulfill({ status: 503, json: { code: 'SHIPPING_RATE_LIMITED', message: 'Dịch vụ đang quá tải.', retryAfter: 30 } })
  })
  await openAndSelect(page)
  await expect(page.getByRole('button', { name: /Thử lại sau/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Xác nhận đặt hàng' })).toBeDisabled()
  expect(calls).toBe(1)
})
