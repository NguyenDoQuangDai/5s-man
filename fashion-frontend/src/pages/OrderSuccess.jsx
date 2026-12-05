import React, { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import Layout from '../components/Layout'
import PaymentSummary from '../components/PaymentSummary'
import { apiRequest, formatPrice } from '../lib/api'
import { paymentAccess, paymentHeaders } from '../lib/payments'
import { formatShippingFee, getStatusMeta } from '../lib/orderStatus'
import { clearCart } from '../lib/cart'
import { getUser, isAuthenticated } from '../lib/auth'

const normalizeColor = value => String(value || '').trim().toLowerCase()

export default function OrderSuccess() {
  const [params] = useSearchParams()
  const location = useLocation()
  const requestedOrderId = params.get('orderId') || location.state?.orderId
  const txnRef = params.get('txnRef') || location.state?.order?.paymentTxnRef
  const [paymentOrder, setPaymentOrder] = useState(null)
  const [paymentError, setPaymentError] = useState('')
  const snapshot = location.state?.order || (txnRef ? paymentAccess(txnRef).order : null)
  const order = (txnRef && paymentOrder?.paymentTxnRef === txnRef ? paymentOrder : null)
    || (snapshot ? { ...snapshot, paymentMethod: snapshot.paymentMethod || 'COD' } : null)
  const orderId = order?.id || requestedOrderId
  const cartSnapshot = location.state?.cartSnapshot || []
  const shippingSnapshot = location.state?.shippingSnapshot || null
  const [copied, setCopied] = useState(false)
  const [productsById, setProductsById] = useState({})
  const user = getUser()
  const authed = isAuthenticated()

  useEffect(() => {
    if (!txnRef) return
    let stopped = false
    setPaymentOrder(null)
    setPaymentError('')
    const load = async () => {
      try {
        const result = await apiRequest(`/api/payments/vnpay/${encodeURIComponent(txnRef)}/status`, { headers: paymentHeaders(txnRef), cache: 'no-store' })
        let detail = location.state?.order || paymentAccess(txnRef).order || {}
        if (authed) {
          try { detail = await apiRequest(`/api/orders/${result.orderId}`) } catch { /* Keep the checkout snapshot if detail is unavailable. */ }
        }
        if (!stopped) setPaymentOrder({ ...detail, id: result.orderId, total: result.total, status: result.orderStatus,
          paymentMethod: 'VNPAY', paymentStatus: result.paymentStatus, paymentTxnRef: txnRef,
          paymentRequiresReview: result.requiresReview, paidAt: result.paidAt })
      } catch (err) { if (!stopped) setPaymentError(err.message || 'Không tải được trạng thái thanh toán.') }
    }
    load()
    return () => { stopped = true }
  }, [txnRef, authed, location.state])

  const statusMeta = useMemo(() => getStatusMeta(order?.status), [order])
  const createdAt = order?.createdAt || order?.orderDate
  const updatedAt = order?.updatedAt
  const hasSnapshot = cartSnapshot.length > 0 || shippingSnapshot
  const displayTotal = order?.total == null ? 'Chưa có thông tin' : formatPrice(order.total)
  const items = order?.items?.length ? order.items : cartSnapshot
  const productIdsJson = JSON.stringify([...new Set(items.map(item => item.productId).filter(Boolean))].sort())

  useEffect(() => {
    let stopped = false
    const ids = JSON.parse(productIdsJson)
    setProductsById({})
    Promise.all(ids.map(async id => [id, await apiRequest(`/api/products/${encodeURIComponent(id)}`).catch(() => null)]))
      .then(entries => { if (!stopped) setProductsById(Object.fromEntries(entries)) })
    return () => { stopped = true }
  }, [productIdsJson])

  const displayItems = items.map(item => {
    const product = productsById[item.productId]
    const colorName = normalizeColor(item.color || item.colorName)
    const color = product?.colors?.find(candidate =>
      (item.colorId && candidate.colorId === item.colorId)
      || (colorName && normalizeColor(candidate.colorName) === colorName))
    const savedItem = cartSnapshot.find(candidate => candidate.productId === item.productId && (
      item.colorId && candidate.colorId ? candidate.colorId === item.colorId
        : normalizeColor(candidate.color || candidate.colorName) === colorName
    ))
    return {
      ...item,
      image: color?.coverImage || color?.images?.[0] || item.image || savedItem?.image
        || product?.coverImage || product?.generalImages?.[0] || null,
    }
  })

  useEffect(() => {
    if (cartSnapshot.length > 0) {
      clearCart()
    }
  }, [cartSnapshot.length])

  const copyOrderId = async () => {
    if (!orderId) return
    try {
      await navigator.clipboard.writeText(orderId)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Layout>
      <section className="mx-auto max-w-5xl rounded-xl border border-emerald-200 bg-white p-8">
        <div className="text-sm uppercase tracking-[0.24em] text-emerald-600">{order?.status === 'cancelled' || order?.paymentStatus === 'FAILED' ? 'Thông tin đơn hàng' : 'Đặt hàng thành công'}</div>
        <h1 className="mt-3 text-3xl font-semibold text-slate-900">Cảm ơn bạn đã mua sắm!</h1>
        <p className="mt-3 text-sm text-slate-600">
          {order?.status === 'cancelled' ? 'Đơn hàng đã hủy. Bạn có thể xem thông tin và trạng thái thanh toán bên dưới.'
            : order?.paymentMethod === 'VNPAY' && order?.paymentStatus !== 'PAID'
              ? 'Đơn hàng đã được ghi nhận và đang chờ xác nhận thanh toán VNPAY.'
              : 'Đơn hàng của bạn đã được ghi nhận. Chúng tôi sẽ liên hệ sớm để xác nhận và giao hàng.'}
        </p>

        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-5 text-sm text-slate-700">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>Mã đơn hàng</span>
            <div className="flex items-center gap-3">
              <strong>{orderId || 'Đang cập nhật'}</strong>
              <button
                type="button"
                className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700"
                onClick={copyOrderId}
                disabled={!orderId}
              >
                {copied ? 'Đã copy' : 'Copy'}
              </button>
            </div>
          </div>
          {order?.total != null ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span>Tổng thanh toán</span>
              <strong>{formatPrice(order.total)}</strong>
            </div>
          ) : null}
        </div>

        {paymentError ? <p role="alert" className="mt-4 text-sm text-amber-700">{paymentError}</p> : null}

        {order || hasSnapshot ? (
          <div className="mt-8 grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
            <div className="space-y-4">
              <div className="store-panel p-4">
                <div className="text-xs uppercase tracking-[0.24em] text-slate-500">Sản phẩm</div>
                <div className="mt-4 space-y-4">
                  {cartSnapshot.length === 0 && (order?.items || []).length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                      Chưa có thông tin sản phẩm trong đơn hàng.
                    </div>
                  ) : null}
                  {displayItems.map((item) => (
                    <div key={`${item.productId}-${item.title}`} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div className="h-16 w-16 overflow-hidden store-panel">
                            {item.image ? (
                              <img src={item.image} alt={item.title || item.productId} className="h-full w-full object-cover" />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-[10px] text-slate-400">Chưa có ảnh</div>
                            )}
                          </div>
                          <div>
                            <div className="text-sm font-semibold text-slate-900">{item.title || item.productId}</div>
                            <div className="mt-2 flex flex-wrap gap-2 text-xs text-slate-600">
                              {item.color ? (
                                <span className="rounded-full border border-slate-200 bg-white px-3 py-1">Màu: {item.color}</span>
                              ) : item.colorName ? (
                                <span className="rounded-full border border-slate-200 bg-white px-3 py-1">Màu: {item.colorName}</span>
                              ) : null}
                              {item.size ? (
                                <span className="rounded-full border border-slate-200 bg-white px-3 py-1">Size: {item.size}</span>
                              ) : item.sizeName ? (
                                <span className="rounded-full border border-slate-200 bg-white px-3 py-1">Size: {item.sizeName}</span>
                              ) : null}
                              <span className="rounded-full border border-slate-200 bg-white px-3 py-1">SL: {item.quantity}</span>
                            </div>
                          </div>
                        </div>
                        <div className="text-sm font-semibold text-slate-900">
                          Đơn giá: {formatPrice(item.price)}
                        </div>
                      </div>
                      <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                        <span>Tạm tính</span>
                        <span className="text-sm font-semibold text-slate-900">{formatPrice((item.price || 0) * (item.quantity || 0))}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <aside className="space-y-4">
              <PaymentSummary order={order} />
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-xs uppercase tracking-[0.24em] text-slate-500">Thông tin giao hàng</div>
                <div className="mt-3 text-sm text-slate-700">
                  <div className="font-semibold text-slate-900">Tên người nhận: {order?.fullName || order?.name || shippingSnapshot?.name || '-'}</div>
                  <div>SĐT: {order?.phone || shippingSnapshot?.phone || '-'}</div>
                  {(order?.email || (authed && user?.email)) ? (
                    <div>Email: {order?.email || user?.email}</div>
                  ) : null}
                  <div>
                    Địa chỉ chi tiết: {
                      order?.deliveryFormattedAddress || [
                        order?.addressLine || order?.address || shippingSnapshot?.address,
                        order?.city || shippingSnapshot?.city
                      ].filter(Boolean).join(' - ') || '-'
                    }
                  </div>
                  {(order ? order.note : shippingSnapshot?.note) ? (
                    <div className="mt-2 text-slate-600">Ghi chú: {(order ? order.note : shippingSnapshot?.note)}</div>
                  ) : null}
                </div>
              </div>
              <div className="store-panel p-4">
                <div className="text-xs uppercase tracking-[0.24em] text-slate-500">Tổng thanh toán</div>
                <div className="mt-3 flex items-center justify-between text-sm text-slate-600">
                  <span>Tạm tính</span>
                  <span className="font-semibold text-slate-900">{order?.itemsSubtotal == null ? 'Chưa có thông tin' : formatPrice(order.itemsSubtotal)}</span>
                </div>
                <div className="mt-3 flex items-center justify-between text-sm text-slate-600">
                  <span>Vận chuyển</span>
                  <span>{formatShippingFee(order?.shippingFee)}</span>
                </div>
                <div className="mt-4 flex items-center justify-between text-base font-semibold text-slate-900">
                  <span>Tổng cộng</span>
                  <span>{displayTotal}</span>
                </div>
              </div>
            </aside>
          </div>
        ) : (
          <div className="mt-8 store-panel p-6 text-center">
            <div className="text-base font-semibold text-slate-900">Không tìm thấy thông tin đơn hàng mới đặt.</div>
            <p className="mt-2 text-sm text-slate-600">Vui lòng quay lại trang chủ để tiếp tục mua sắm.</p>
            <Link className="store-button mt-5" to="/">
              Quay về trang chủ
            </Link>
          </div>
        )}

        {order ? (
          <div className="mt-8 flex flex-wrap gap-3">
            <Link className="rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700" to="/">
              Quay về trang chủ
            </Link>
          </div>
        ) : null}
      </section>
    </Layout>
  )
}
