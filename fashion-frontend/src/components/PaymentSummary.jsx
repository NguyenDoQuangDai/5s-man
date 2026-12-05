import React from 'react'
import { Link } from 'react-router-dom'
import { formatPrice } from '../lib/api'
import { paymentLabel } from '../lib/payments'

export default function PaymentSummary({ order }) {
  if (!order?.paymentMethod) return null
  const paid = order.paymentStatus === 'PAID'
  return <div className="my-3 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700" data-testid="payment-summary">
    <div>Phương thức: <strong>{order.paymentMethod === 'VNPAY' ? 'VNPAY' : 'COD — thanh toán khi nhận hàng'}</strong></div>
    <div>Thanh toán: <strong>{paymentLabel(order)}</strong></div>
    {order.paymentRequiresReview ? <div className="text-amber-700">Cần đối soát thanh toán</div> : null}
    {order.status === 'cancelled' ? (
      paid ? <div>Đơn đã hủy.</div> : null
    ) : paid ? <div>Cần thu khi giao: <strong>{formatPrice(0)}</strong></div>
      : order.paymentMethod === 'COD' ? <div>Cần thu khi giao: <strong>{formatPrice(order.total)}</strong></div>
        : <div>Chưa đủ điều kiện giao hàng.</div>}
    {order.paymentMethod === 'VNPAY' && order.paymentTxnRef ? <Link className="inline-block underline" to={`/payment-result?txnRef=${encodeURIComponent(order.paymentTxnRef)}`}>Xem kết quả thanh toán</Link> : null}
  </div>
}
