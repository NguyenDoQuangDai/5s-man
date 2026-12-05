import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Layout from '../components/Layout'
import PaymentSummary from '../components/PaymentSummary'
import { apiRequest, formatPrice } from '../lib/api'
import { formatOrderDate, getStatusMeta } from '../lib/orderStatus'

export default function Orders() {
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const load = async () => {
      setLoading(true)
      setError('')
      try {
        const data = await apiRequest('/api/orders')
        setOrders(Array.isArray(data) ? data : [])
      } catch (err) {
        setError(err.message || 'Không tải được đơn hàng')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [])

  return (
    <Layout>
      <section className="store-panel p-6">
        <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Tài khoản</div>
        <h1 className="mt-2 text-2xl font-semibold text-slate-900">Lịch sử đơn hàng</h1>
        <p className="mt-2 text-sm text-slate-600">Theo dõi trạng thái các đơn hàng đã đặt.</p>

        {loading ? <div className="mt-6 text-sm text-slate-500">Đang tải...</div> : null}
        {error ? <div className="mt-6 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-600">{error}</div> : null}

        <div className="mt-6 grid gap-4">
          {!loading && orders.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-6 text-sm text-slate-600">
              Bạn chưa có đơn hàng nào.
            </div>
          ) : null}
          {orders.map((order) => (
            <div key={order.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs uppercase tracking-[0.24em] text-slate-500">Mã đơn</div>
                  <div className="text-base font-semibold text-slate-900">{order.id}</div>
                  {order.createdAt ? (
                    <div className="mt-1 text-xs text-slate-500">{formatOrderDate(order.createdAt)}</div>
                  ) : null}
                </div>
                <div className={`rounded-full px-4 py-2 text-xs font-semibold ring-1 ${getStatusMeta(order.status).classes}`}>
                  {getStatusMeta(order.status).label}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
                <span>Tổng thanh toán</span>
                <strong className="text-slate-900">{formatPrice(order.total)}</strong>
              </div>
              <PaymentSummary order={order} />
              <div className="mt-4">
                <Link className="text-sm font-semibold text-slate-900" to={`/orders/${order.id}`}>
                  Xem chi tiết →
                </Link>
              </div>
            </div>
          ))}
        </div>
      </section>
    </Layout>
  )
}
