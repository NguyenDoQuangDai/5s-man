const { test, expect } = require('@playwright/test')

const cart = [{ productId: 'p1', title: 'Áo nam', price: 100000, quantity: 2,
  colorId: 'black', colorName: 'Đen', sizeId: 'M', sizeName: 'M', variantKey: 'p1::black::M' }]
const product = { id: 'p1', colors: [{ colorId: 'black', sizes: [{ sizeId: 'M', inventory: 10 }] }] }
const address = { address: 'Ngõ 12, Hà Nội', lat: 21.0288654, lon: 105.7819884, placeId: 'place-1' }
const savedOrder = { id: 'order-1', status: 'processing', total: 250000, fullName: 'Nguyễn Văn A',
  phone: '0900000000', addressLine: address.address, deliveryFormattedAddress: address.address,
  deliveryAddressSource: 'GOGODUK', city: null, note: 'Số nhà 12',
  items: [{ productId: 'p1', title: 'Áo nam', quantity: 2, price: 125000 }] }

test.beforeEach(async ({ page }) => {
  // All API requests are intercepted: tests never create orders in the application DB.
  await page.route('**/api/**', route => route.fulfill({ json: [] }))
  await page.route('**/api/checkout/quote', route => route.fulfill({ json: { distanceMeters: 5000, itemsSubtotal: 250000, shippingFee: 0, total: 250000 } }))
  await page.route('**/api/products/p1', route => route.fulfill({ json: product }))
  await page.route('**/api/addresses/suggest?*', route => route.fulfill({ json: {
    predictions: [{ placeId: 'place-1', mainText: 'Địa chỉ gợi ý' }],
  } }))
  await page.route('**/api/addresses/resolve?*', route => route.fulfill({ json: { result: address } }))
  await page.addInitScript(items => localStorage.setItem('fashion-demo-cart', JSON.stringify(items)), cart)
})

async function chooseAddress(page) {
  await page.getByRole('textbox', { name: 'Tìm địa chỉ giao hàng' }).fill('Hà Nội')
  await page.getByRole('button', { name: 'Địa chỉ gợi ý' }).click()
}

test('checkout requires a selected address and invalidates it on editing', async ({ page }) => {
  await page.goto('/cart')
  const submit = page.getByRole('button', { name: 'Xác nhận đặt hàng' })
  const addressInput = page.getByRole('textbox', { name: 'Tìm địa chỉ giao hàng' })
  const phoneInput = page.getByPlaceholder('Số điện thoại người nhận')
  await expect(submit).toBeDisabled()
  await expect(page.getByPlaceholder('Tỉnh/Thành phố')).toHaveCount(0)
  await expect(page.getByPlaceholder('Địa chỉ chi tiết')).toHaveCount(0)
  await expect(addressInput).toBeVisible()
  const { x, width, height } = await phoneInput.boundingBox()
  expect(await addressInput.boundingBox()).toMatchObject({ x, width, height })
  await chooseAddress(page)
  await expect(submit).toBeEnabled()
  await expect(page.getByText('Đã chọn địa chỉ có tọa độ hợp lệ.', { exact: false })).toHaveCount(0)
  await addressInput.fill('địa chỉ mới')
  await expect(submit).toBeDisabled()
})

test('ignores a late Resolve even if transport does not honor abort', async ({ page }) => {
  await page.addInitScript(() => {
    const originalFetch = window.fetch.bind(window)
    window.fetch = (url, options) => originalFetch(url, String(url).includes('/resolve?') ? { ...options, signal: undefined } : options)
  })
  let pending
  await page.route('**/api/addresses/resolve?*', route => { pending = route })
  await page.goto('/cart')
  await chooseAddress(page)
  await expect.poll(() => Boolean(pending)).toBe(true)
  const input = page.getByRole('textbox', { name: 'Tìm địa chỉ giao hàng' })
  await input.fill('Địa chỉ khác')
  await pending.fulfill({ json: { result: address } })
  await expect(input).toHaveValue('Địa chỉ khác')
  await expect(page.getByRole('button', { name: 'Xác nhận đặt hàng' })).toBeDisabled()
})

for (const lat of [null, '', 91]) {
  test(`rejects invalid provider latitude ${JSON.stringify(lat)}`, async ({ page }) => {
    await page.route('**/api/addresses/resolve?*', route => route.fulfill({ json: { result: { ...address, lat } } }))
    await page.goto('/cart')
    await chooseAddress(page)
    await expect(page.getByRole('button', { name: 'Xác nhận đặt hàng' })).toBeDisabled()
    await expect(page.getByText('Địa chỉ đã chọn chưa có tọa độ hợp lệ').first()).toBeVisible()
  })
}

test('sends selection and note; success shows backend price and address', async ({ page }) => {
  let submitted
  await page.route('**/api/checkout', route => {
    submitted = route.request().postDataJSON()
    return route.fulfill({ json: { orderId: savedOrder.id, status: savedOrder.status, order: savedOrder } })
  })
  await page.goto('/cart')
  await page.getByPlaceholder('Họ tên người nhận').fill('Nguyễn Văn A')
  await page.getByPlaceholder('Số điện thoại người nhận').fill('0900000000')
  await page.getByPlaceholder('Bổ sung số nhà', { exact: false }).fill('Số nhà 12')
  await chooseAddress(page)
  await page.getByRole('button', { name: 'Xác nhận đặt hàng' }).click()
  await expect(page).toHaveURL(/order-success/)
  expect(submitted.deliveryAddress).toMatchObject({ providerPlaceId: 'place-1', latitude: address.lat, longitude: address.lon })
  expect(submitted.deliveryAddress.sessionToken).toBeTruthy()
  expect(submitted.note).toBe('Số nhà 12')
  expect(submitted).not.toHaveProperty('city')
  expect(submitted).not.toHaveProperty('address')
  await expect(page.getByText('250.000 đ', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('200.000 đ', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Địa chỉ chi tiết:', { exact: false })).toContainText(address.address)
  await expect(page.getByText('Đơn giá: 125.000 đ')).toBeVisible()
})

test('checkout failure preserves the cart and selection', async ({ page }) => {
  await page.route('**/api/checkout', route => route.fulfill({ status: 503, json: { message: 'Không thể xác thực địa chỉ với GoGoDuk. Vui lòng thử lại.' } }))
  await page.goto('/cart')
  await page.getByPlaceholder('Họ tên người nhận').fill('Nguyễn Văn A')
  await page.getByPlaceholder('Số điện thoại người nhận').fill('0900000000')
  await chooseAddress(page)
  await page.getByRole('button', { name: 'Xác nhận đặt hàng' }).click()
  await expect(page.getByText('Không thể xác thực địa chỉ với GoGoDuk.', { exact: false })).toBeVisible()
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('fashion-demo-cart')).length)).toBe(1)
  await expect(page.getByRole('button', { name: 'Xác nhận đặt hàng' })).toBeDisabled()
  await page.getByRole('button', { name: 'Thử lại báo giá', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Xác nhận đặt hàng' })).toBeEnabled()
})

test('admin can save the note on an order with no city while delivery details stay read-only', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('fashion-demo-auth', JSON.stringify({ accessToken: 'test-token', user: { roles: ['ADMIN'] } })))
  let updated
  await page.route('**/api/admin/orders/order-1', route => {
    if (route.request().method() === 'PUT') {
      updated = route.request().postDataJSON()
      return route.fulfill({ json: { ...savedOrder, ...updated } })
    }
    return route.fulfill({ json: savedOrder })
  })
  await page.goto('/admin/orders/order-1/edit')
  await expect(page.getByLabel('Địa chỉ giao hàng')).toHaveValue(savedOrder.deliveryFormattedAddress)
  await expect(page.getByLabel('Địa chỉ giao hàng')).toHaveAttribute('readonly', '')
  await expect(page.locator('input[name="city"]')).toHaveCount(0)
  await expect(page.getByLabel('Số điện thoại')).not.toBeEditable()
  await page.getByLabel('Ghi chú').fill('Giao sau 17 giờ')
  await page.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect.poll(() => updated?.note).toBe('Giao sau 17 giờ')
  expect(updated).not.toHaveProperty('phone')
  expect(updated).not.toHaveProperty('city')
  expect(updated).not.toHaveProperty('addressLine')
})

test('legacy order history preserves address, city, note and historical total', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('fashion-demo-auth', JSON.stringify({ accessToken: 'test-token', user: {} })))
  await page.route('**/api/orders/old-order', route => route.fulfill({ json: {
    ...savedOrder, id: 'old-order', deliveryFormattedAddress: null, deliveryAddressSource: null,
    addressLine: 'Địa chỉ cũ', city: 'Hà Nội', note: 'Ghi chú cũ', total: 987654,
  } }))
  await page.goto('/orders/old-order')
  await expect(page.getByText('Địa chỉ:', { exact: false })).toContainText('Địa chỉ cũ, Hà Nội')
  await expect(page.getByText('Ghi chú: Ghi chú cũ')).toBeVisible()
  await expect(page.getByText('987.654 đ', { exact: true }).first()).toBeVisible()
})

test('new order history displays the full snapshot without appending city again', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('fashion-demo-auth', JSON.stringify({ accessToken: 'test-token', user: {} })))
  await page.route('**/api/orders/order-1', route => route.fulfill({ json: { ...savedOrder, city: 'Hà Nội' } }))
  await page.goto('/orders/order-1')
  await expect(page.getByText('Địa chỉ:', { exact: false })).toHaveText('Địa chỉ: Ngõ 12, Hà Nội')
})

test('success URL without router state does not invent a total', async ({ page }) => {
  await page.goto('/order-success?orderId=order-1')
  await expect(page.getByText('Không tìm thấy thông tin đơn hàng mới đặt.')).toBeVisible()
  await expect(page.getByText('0 đ', { exact: true })).toHaveCount(0)
})

test('Geoapify selection keeps its source and token through resolve and checkout', async ({ page }) => {
  const selectionToken = 'server-issued-selection-token'
  let resolvedUrl, submitted
  await page.route('**/api/addresses/suggest?*', route => route.fulfill({ json: {
    source: 'GEOAPIFY', predictions: [{ placeId: 'geoapify:reference', mainText: 'Geoapify address', source: 'GEOAPIFY', selectionToken }],
  } }))
  await page.route('**/api/addresses/resolve?*', route => {
    resolvedUrl = new URL(route.request().url())
    return route.fulfill({ json: { result: { ...address, placeId: 'geoapify:reference', source: 'GEOAPIFY' } } })
  })
  await page.route('**/api/checkout/quote', route => route.fulfill({ json: {
    distanceMeters: 6000, itemsSubtotal: 250000, shippingFee: 3000, total: 253000,
    shippingRouteStatus: 'OK', shippingProvider: 'GEOAPIFY', shippingVehicle: 'scooter',
  } }))
  await page.route('**/api/checkout', route => {
    submitted = route.request().postDataJSON()
    return route.fulfill({ json: { orderId: 'order-geo', status: 'processing', order: { ...savedOrder, deliveryAddressSource: 'GEOAPIFY', total: 253000 } } })
  })
  await page.goto('/cart')
  await page.getByPlaceholder('Họ tên người nhận').fill('Test')
  await page.getByPlaceholder('Số điện thoại người nhận').fill('0900000000')
  await page.getByRole('textbox', { name: 'Tìm địa chỉ giao hàng' }).fill('Tràng Tiền')
  await page.getByRole('button', { name: 'Geoapify address' }).click()
  await expect(page.getByRole('link', { name: 'Geoapify', exact: true }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Xác nhận đặt hàng' })).toBeEnabled()
  expect(resolvedUrl.searchParams.get('source')).toBe('GEOAPIFY')
  expect(resolvedUrl.searchParams.get('selectionToken')).toBe(selectionToken)
  await page.getByRole('button', { name: 'Xác nhận đặt hàng' }).click()
  await expect(page).toHaveURL(/order-success/)
  expect(submitted.deliveryAddress).toMatchObject({ source: 'GEOAPIFY', selectionToken, providerPlaceId: 'geoapify:reference' })
  expect(submitted.expectedShippingFee).toBe(3000)
})

test('expired address selection disables checkout and asks the customer to select again', async ({ page }) => {
  await page.route('**/api/checkout/quote', route => route.fulfill({ status: 422, json: {
    code: 'ADDRESS_RESELECT_REQUIRED', message: 'Vui lòng tìm và chọn lại địa chỉ giao hàng.',
  } }))
  await page.goto('/cart')
  await chooseAddress(page)
  await expect(page.getByText('Vui lòng tìm và chọn lại địa chỉ giao hàng.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Xác nhận đặt hàng' })).toBeDisabled()
  await expect(page.getByText('Đã chọn địa chỉ có tọa độ hợp lệ.', { exact: false })).toHaveCount(0)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('fashion-demo-cart')).length)).toBe(1)
})

test('GoGoDuk fallback forwards the snapshot token returned by resolve', async ({ page }) => {
  let quoted
  await page.route('**/api/addresses/resolve?*', route => route.fulfill({ json: {
    result: { ...address, source: 'GOGODUK', selectionToken: 'resolved-snapshot-token' },
  } }))
  await page.route('**/api/checkout/quote', route => {
    quoted = route.request().postDataJSON()
    return route.fulfill({ json: { distanceMeters: 5000, itemsSubtotal: 250000, shippingFee: 0, total: 250000 } })
  })
  await page.goto('/cart')
  await chooseAddress(page)
  await expect(page.getByRole('button', { name: 'Xác nhận đặt hàng' })).toBeEnabled()
  expect(quoted.deliveryAddress).toMatchObject({ source: 'GOGODUK', selectionToken: 'resolved-snapshot-token' })
})

test('temporary address verification failure keeps selection for quote retry', async ({ page }) => {
  let calls = 0
  await page.route('**/api/checkout/quote', route => {
    if (++calls === 1) return route.fulfill({ status: 504, json: { code: 'ADDRESS_TIMEOUT', message: 'Dịch vụ địa chỉ phản hồi chậm. Vui lòng thử lại.' } })
    return route.fulfill({ json: { distanceMeters: 5000, itemsSubtotal: 250000, shippingFee: 0, total: 250000 } })
  })
  await page.goto('/cart')
  await chooseAddress(page)
  await expect(page.getByRole('alert')).toContainText('Dịch vụ địa chỉ phản hồi chậm')
  await expect(page.getByRole('textbox', { name: 'Tìm địa chỉ giao hàng' })).toHaveValue(address.address)
  await expect(page.getByRole('button', { name: 'Xác nhận đặt hàng' })).toBeDisabled()
  await page.getByRole('button', { name: 'Thử lại báo giá', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Xác nhận đặt hàng' })).toBeEnabled()
  expect(calls).toBe(2)
})
