import React, { useEffect, useState } from 'react'
import AdminLayout from '../../components/AdminLayout'
import { apiRequest, formatPrice } from '../../lib/api'

const formatAmount = new Intl.NumberFormat('vi-VN')

export default function AdminDashboard() {
  const [dashboard, setDashboard] = useState(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setError(false)
    apiRequest('/api/admin/dashboard', { signal }).then(data => {
      if (signal.aborted) return
      if (!data?.counts || !data.last30Days || !Array.isArray(data.last7Days) || data.last7Days.length !== 7) {
        throw new Error('Invalid dashboard data')
      }
      setDashboard(data)
    }).catch(() => { if (!signal.aborted) setError(true) })
    return () => controller.abort()
  }, [attempt])

  return (
    <AdminLayout>
      <header className="admin-hero"><h1>Tổng quan</h1></header>
      {error ? <div className="admin-error" role="alert">
        Không tải được thống kê.{' '}
        <button className="admin-ghost" type="button" onClick={() => setAttempt(value => value + 1)}>Thử lại</button>
      </div> : dashboard ? <DashboardStats {...dashboard} />
        : <p className="admin-loading" role="status">Đang tải thống kê…</p>}
    </AdminLayout>
  )
}

function DashboardStats({ counts, last30Days, last7Days }) {
  const stats = [
    { label: 'Sản phẩm', value: formatAmount.format(counts.products) },
    { label: 'Đơn hàng', value: formatAmount.format(counts.orders) },
    { label: 'Người dùng', value: formatAmount.format(counts.users) },
    { label: 'Doanh thu 30 ngày gần nhất', value: formatPrice(last30Days.revenue) },
    { label: 'Đơn đã thanh toán trong 30 ngày gần nhất', value: formatAmount.format(last30Days.paidOrders) },
  ]
  const maxDailyRevenue = Math.max(1, ...last7Days.map(day => day.revenue))
  return (
    <>
      <dl className="admin-stats">
        {stats.map(({ label, value }) => (
          <div key={label} className="admin-stat">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <figure className="admin-revenue">
        <figcaption>
          <h2>Doanh thu 7 ngày gần nhất</h2>
          <p>Bao gồm cả phí giao hàng.</p>
        </figcaption>
        <ol className="admin-chart" aria-label="Doanh thu và số đơn đã thanh toán từng ngày">
          {last7Days.map(day => {
            const [, month, date] = day.date.split('-')
            return <li key={day.date}>
              <strong>{formatPrice(day.revenue)}</strong>
              <div className="admin-chart-track" aria-hidden="true">
                <div className="admin-chart-bar" style={{ height: `${100 * day.revenue / maxDailyRevenue}%` }} />
              </div>
              <span><time dateTime={day.date}>{date}/{month}</time><br />{formatAmount.format(day.paidOrders)} đơn</span>
            </li>
          })}
        </ol>
      </figure>
    </>
  )
}
