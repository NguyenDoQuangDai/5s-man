import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Layout from '../components/Layout'
import { rememberPayment, redirectToPayment } from '../lib/payments'
import AddressAutocomplete from '../components/AddressAutocomplete'
import CartItems from '../components/CartItems'
import { apiRequest, formatPrice } from '../lib/api'
import { getClientId, getUser, isAuthenticated } from '../lib/auth'
import { cartTotal, clearCart, removeFromCart, syncCart, updateQty } from '../lib/cart'
import { showToast } from '../lib/toastManager' // Đã thêm import showToast

export default function Cart() {
  const navigate = useNavigate()
  const [cart, setCartState] = useState([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [paymentMethod, setPaymentMethod] = useState('COD')
  const [cartUpdating, setCartUpdating] = useState(false)
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [note, setNote] = useState('')
  const [selectedAddress, setSelectedAddress] = useState(null)
  const [quoteState, setQuoteState] = useState(null)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [quoteError, setQuoteError] = useState('')
  const [quoteRevision, setQuoteRevision] = useState(0)
  const [retryAt, setRetryAt] = useState(0)
  const [retrySeconds, setRetrySeconds] = useState(0)
  const user = getUser()
  const authed = isAuthenticated()

  const total = useMemo(() => cartTotal(cart), [cart])

  const quoteItemsJson = JSON.stringify(cart.map((it) => ({
    productId: it.productId, colorId: it.colorId || null, colorName: it.colorName || null,
    sizeId: it.sizeId || null, sizeName: it.sizeName || it.size || null, quantity: it.quantity,
  })))
  const quoteKey = JSON.stringify([selectedAddress, quoteItemsJson, quoteRevision])
  const activeQuote = quoteState?.key === quoteKey ? quoteState.data : null

  useEffect(() => {
    setQuoteState(null)
    setQuoteError('')
    if (!selectedAddress || quoteItemsJson === '[]') {
      setQuoteLoading(false)
      return
    }
    const controller = new AbortController()
    setQuoteLoading(true)
    const timer = window.setTimeout(async () => {
      try {
        const quote = await apiRequest('/api/checkout/quote', {
          method: 'POST', signal: controller.signal,
          body: JSON.stringify({ deliveryAddress: selectedAddress, items: JSON.parse(quoteItemsJson) }),
        })
        if (!controller.signal.aborted) {
          setQuoteState({ key: quoteKey, data: quote })
          setRetryAt(0)
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          if (err.code === 'ADDRESS_RESELECT_REQUIRED') { setSelectedAddress(null); setError(err.message) }
          setQuoteError(err.message || 'Không lấy được báo giá. Vui lòng thử lại hoặc chọn địa chỉ khác.')
          if (err.retryAfter > 0) setRetryAt(Date.now() + err.retryAfter * 1000)
        }
      } finally {
        if (!controller.signal.aborted) setQuoteLoading(false)
      }
    }, 600)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [quoteKey, quoteItemsJson, selectedAddress])

  useEffect(() => {
    const update = () => setRetrySeconds(Math.max(0, Math.ceil((retryAt - Date.now()) / 1000)))
    update()
    if (!retryAt) return
    const timer = window.setInterval(update, 1000)
    return () => window.clearInterval(timer)
  }, [retryAt])

  const handleAddressSelect = useCallback((selection) => {
    setSelectedAddress(selection)
    setError('')
  }, [])

  const handleAddressInvalidated = useCallback(() => setSelectedAddress(null), [])

  const handleAddressError = useCallback((message) => {
    setError(message)
  }, [])

  useEffect(() => {
    const loadCart = async () => {
      setLoading(true)
      setError('')
      try {
        const data = await syncCart(getClientId())
        setCartState(data)
      } catch (err) {
        setError(err.message || 'Không tải được giỏ hàng')
      } finally {
        setLoading(false)
      }
    }
    loadCart()
  }, [])

  useEffect(() => {
    const loadUserProfile = async () => {
      if (!authed) return
      try {
        const profile = await apiRequest('/api/users/me')

        if (profile?.phone && !phone) setPhone(profile.phone)
        if (profile?.fullName && !name) setName(profile.fullName)
      } catch (err) {
        console.error("Không lấy được thông tin profile:", err)
      }
    }

    loadUserProfile()
  }, [authed])

  useEffect(() => {
    if (user?.fullName && !name) setName(user.fullName)
    if (user?.phone && !phone) setPhone(user.phone)
  }, [user, name, phone])

  const removeItem = async (productId, variantKey) => {
    setCartUpdating(true)
    try {
      const next = await removeFromCart(productId, variantKey, getClientId())
      setCartState(next)
    } catch (err) {
      setError(err.message || 'Không xóa được sản phẩm')
    } finally {
      setCartUpdating(false)
    }
  }

  // ĐÃ SỬA: Kiểm tra tồn kho Real-time khi khách chỉnh số lượng
  const setQty = async (productId, variantKey, rawValue) => {
    setCartUpdating(true)
    try {
      let qty = parseInt(rawValue, 10)
      if (isNaN(qty) || qty <= 0) qty = 1

      const currentItem = cart.find(
        (it) => it.productId === productId && (it.variantKey === variantKey || !variantKey)
      )
      if (!currentItem) return

      const product = await apiRequest(`/api/products/${currentItem.productId}`)
      const color = product.colors?.find(c => c.colorId === currentItem.colorId)
      const size = color?.sizes?.find(s => s.sizeId === currentItem.sizeId)

      if (!size) {
        showToast('Không tìm thấy thông tin tồn kho của loại sản phẩm này', 'error')
        return
      }

      const maxInventory = size.inventory

      if (maxInventory !== undefined && qty > maxInventory) {
        const next = await updateQty(productId, variantKey, maxInventory, getClientId())
        setCartState(next)
        showToast(`Bạn đã chọn số lượng tối đa hiện có của loại sản phẩm này (${maxInventory} sản phẩm).`, 'warning')
      } else {
        const next = await updateQty(productId, variantKey, qty, getClientId())
        setCartState(next)
        showToast('Cập nhật số lượng thành công', 'success')
      }
    } catch (err) {
      setError(err.message || 'Không cập nhật được số lượng')
      showToast(err.message || 'Không cập nhật được số lượng', 'error')
    } finally {
      setCartUpdating(false)
    }
  }

  // ĐÃ SỬA: Quét toàn bộ giỏ hàng kiểm tra tồn kho 1 lần nữa trước khi đặt
  const checkout = async () => {
    if (!name.trim() || !phone.trim() || !selectedAddress || !activeQuote || quoteLoading || cartUpdating) {
      setError('Vui lòng nhập tên, số điện thoại và chọn địa chỉ từ gợi ý')
      return
    }
    setError('')
    setSubmitting(true)

    try {
      // --- BƯỚC 1: KIỂM TRA TỒN KHO TOÀN GIỎ HÀNG TRƯỚC KHI ĐẶT ---

      // Lấy danh sách ID sản phẩm unique để giảm thiểu số lần gọi API
      const uniqueProductIds = [...new Set(cart.map(it => it.productId))];
      const productFetchPromises = uniqueProductIds.map(id => apiRequest(`/api/products/${id}`));
      const productResults = await Promise.all(productFetchPromises);

      // Map kết quả API theo ID để dễ dàng tra cứu
      const productMap = {};
      uniqueProductIds.forEach((id, index) => {
        productMap[id] = productResults[index];
      });

      let hasInventoryIssue = false;
      let adjustments = [];

      // Quét qua từng item trong giỏ hàng để so sánh với data Real-time
      for (const it of cart) {
        const product = productMap[it.productId];
        if (!product) continue;

        const color = product.colors?.find(c => c.colorId === it.colorId);
        const size = color?.sizes?.find(s => s.sizeId === it.sizeId);
        if (!size || size.inventory == null || product.published === false || product.purchasable === false) {
          throw new Error('Sản phẩm chưa đủ điều kiện mua hoặc tồn kho chưa xác định. Vui lòng kiểm tra lại.');
        }
        const maxInventory = size?.inventory || 0;

        if (it.quantity > maxInventory) {
          hasInventoryIssue = true;
          adjustments.push({
            productId: it.productId,
            variantKey: it.variantKey,
            maxInventory: maxInventory
          });
        }
      }

      // Nếu có sản phẩm vượt quá tồn kho
      if (hasInventoryIssue) {
        // Cập nhật lại số lượng (hoặc xoá nếu tồn kho = 0)
        for (const adj of adjustments) {
          if (adj.maxInventory > 0) {
            await updateQty(adj.productId, adj.variantKey, adj.maxInventory, getClientId());
          } else {
            await removeFromCart(adj.productId, adj.variantKey, getClientId());
          }
        }

        // Đồng bộ lại UI
        const refreshedCart = await syncCart(getClientId());
        setCartState(refreshedCart);

        showToast('Một số loại sản phẩm đã vượt quá tồn kho và được tự động điều chỉnh về số lượng tối đa.', 'warning', 4000);
        setSubmitting(false);
        return; // Dừng việc đặt hàng tại đây
      }

      // --- BƯỚC 2: TIẾN HÀNH ĐẶT HÀNG NẾU HỢP LỆ ---
      const order = {
        clientId: getClientId(),
        paymentMethod,
        name,
        email: authed ? user?.email || null : null,
        phone,
        deliveryAddress: selectedAddress,
        expectedShippingFee: activeQuote.shippingFee,
        expectedTotal: activeQuote.total,
        note: note || null,
        items: cart.map((it) => ({
          productId: it.productId,
          colorId: it.colorId || null,
          colorName: it.colorName || null,
          sizeId: it.sizeId || null,
          sizeName: it.sizeName || it.size || null,
          quantity: it.quantity,
        })),
      }

      const data = await apiRequest('/api/checkout', {
        method: 'POST',
        body: JSON.stringify(order),
      })
      if (paymentMethod === 'VNPAY') {
        rememberPayment(data)
        clearCart()
        setCartState([])
        try { await redirectToPayment(data.txnRef, data.orderId) }
        catch { navigate(`/payment-result?txnRef=${encodeURIComponent(data.txnRef)}`) }
        return
      }
      clearCart()
      setCartState([])
      navigate(`/order-success?orderId=${data.orderId}`, {
        state: {
          ...data,
          cartSnapshot: cart.map((it) => ({
            productId: it.productId,
            title: it.title,
            price: it.price,
            quantity: it.quantity,
            colorName: it.colorName || null,
            sizeName: it.sizeName || it.size || null,
            image: it.image || null,
          })),
        },
      })
    } catch (err) {
      if (err.code === 'ADDRESS_RESELECT_REQUIRED') {
        setSelectedAddress(null)
        setQuoteState(null)
        setError(err.message)
      } else if (err.code === 'CHECKOUT_QUOTE_CHANGED') {
        if (err.quote) setQuoteState({ key: quoteKey, data: err.quote })
        else {
          setQuoteState(null)
          setQuoteRevision(version => version + 1)
        }
        // Keep the quoted total usable even when catalog details fail to reload.
        const refreshed = await syncCart(getClientId()).catch(() => null)
        if (refreshed) setCartState(refreshed)
      } else if (err.code === 'VNPAY_UNAVAILABLE') {
        setError(err.message)
        return
      } else if (err.code?.startsWith('SHIPPING_') || err.status === 503 || err.status === 504) {
        setQuoteState(null)
        setQuoteError(err.message)
        if (err.retryAfter > 0) setRetryAt(Date.now() + err.retryAfter * 1000)
        setError('')
        return
      }
      setError(err.message || 'Không tạo được đơn hàng')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Layout>
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Giỏ hàng</div>
            <h1 className="mt-2 text-2xl font-semibold text-slate-900">Giỏ hàng &amp; thanh toán</h1>
          </div>
          {!loading && cart.length > 0 && <div className="text-sm text-slate-600">
            {cart.length} sản phẩm · {formatPrice(total)}
          </div>}
        </div>

        {error ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
            {error}
          </div>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
          <CartItems items={cart} loading={loading} unavailable={Boolean(error)} disabled={submitting || cartUpdating}
            onChangeQuantity={setQty} onRemove={removeItem} />

          <aside className="space-y-4">
            <div className="store-panel p-6">
              <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Thanh toán</div>
              <h2 className="mt-2 text-xl font-semibold text-slate-900">Thông tin giao hàng</h2>
              <form className="mt-4 space-y-3" onSubmit={(e) => e.preventDefault()}>
                <input
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900"
                  value={name}
                  disabled={submitting}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Họ tên người nhận"
                  required
                />
                {authed && user?.email ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
                    Email: <span className="break-all font-semibold text-slate-900">{user.email}</span>
                  </div>
                ) : null}
                <input
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900"
                  value={phone}
                  disabled={submitting}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Số điện thoại người nhận"
                  required
                />
                <AddressAutocomplete onSelect={handleAddressSelect} onInvalidate={handleAddressInvalidated} onError={handleAddressError} disabled={submitting} />
                <textarea
                  className="min-h-[96px] w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900"
                  value={note}
                  disabled={submitting}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Bổ sung số nhà, ngõ/ngách, thôn/xóm hoặc ghi chú giao hàng (không bắt buộc)"
                />
              </form>
            </div>

            <div className="store-panel p-6">
              <div className="flex items-center justify-between text-sm text-slate-600">
                <span>Tạm tính</span>
                <strong className="text-slate-900">{formatPrice(activeQuote?.itemsSubtotal ?? total)}</strong>
              </div>
              <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
                <span>Vận chuyển</span>
                <span data-testid="shipping-fee">{quoteLoading ? 'Đang tính...' : activeQuote ? (activeQuote.shippingFee === 0 ? 'Miễn phí' : formatPrice(activeQuote.shippingFee)) : 'Chưa có báo giá'}</span>
              </div>
              <div className="mt-4 flex items-center justify-between text-base font-semibold text-slate-900">
                <span>Tổng cộng</span>
                <span data-testid="checkout-total">{activeQuote ? formatPrice(activeQuote.total) : 'Chưa có báo giá'}</span>
              </div>
              {activeQuote ? <p className="mt-3 text-xs text-slate-500">
                {activeQuote.shippingRouteStatus === 'ESTIMATED' ? 'Khoảng cách vận chuyển ước tính' : 'Quãng đường xe máy'}: {(activeQuote.distanceMeters / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km.
              </p> : null}

              {quoteError ? <div className="mt-3 text-sm text-amber-700" role="alert">
                <p>{quoteError}</p>
                <button type="button" className="mt-2 underline disabled:opacity-50" disabled={submitting || quoteLoading || retrySeconds > 0}
                  onClick={() => { setError(''); setQuoteRevision(value => value + 1) }}>
                  {retrySeconds > 0 ? `Thử lại sau ${retrySeconds}s` : 'Thử lại báo giá'}
                </button>
              </div> : null}
              <fieldset className="my-4 space-y-2 rounded-xl border border-slate-200 p-3" disabled={submitting}>
                <legend className="px-1 text-sm font-semibold">Phương thức thanh toán</legend>
                <label className="flex items-center gap-2 text-sm"><input type="radio" name="paymentMethod" value="COD" checked={paymentMethod === 'COD'} onChange={() => setPaymentMethod('COD')} />COD — thanh toán khi nhận hàng</label>
                <label className="flex items-center gap-2 text-sm"><input type="radio" name="paymentMethod" value="VNPAY" checked={paymentMethod === 'VNPAY'} onChange={() => setPaymentMethod('VNPAY')} />VNPAY — thanh toán trước toàn bộ</label>
                {paymentMethod === 'VNPAY' ? <p className="text-xs text-slate-500">Bạn sẽ được chuyển đến VNPAY. Giao dịch có thời hạn 15 phút; đơn chỉ được giao sau khi xác nhận đã thanh toán.</p> : null}
              </fieldset>
              <button
                className="store-button mt-6 w-full"
                onClick={checkout}
                disabled={cart.length === 0 || loading || submitting || cartUpdating || !selectedAddress || quoteLoading || !activeQuote}
              >
                {submitting ? 'Đang đặt hàng...' : 'Xác nhận đặt hàng'}
              </button>
            </div>
          </aside>
        </div>
      </section>
    </Layout>
  )
}
