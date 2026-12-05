import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AdminLayout from '../../components/AdminLayout'
import { apiRequest, formatPrice } from '../../lib/api'
import { paymentLabel } from '../../lib/payments'
import { formatVietnamDateTime, getStatusMeta } from '../../lib/orderStatus'

const statuses = ['processing', 'shipping', 'completed', 'cancelled']

export default function AdminOrders() {
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [displayCount, setDisplayCount] = useState(30)

  // Load all orders once; filtering/searching/pagination is done on the frontend
  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const data = await apiRequest('/api/admin/orders')
      // keep as-is; we'll sort/filter in render
      setOrders(Array.isArray(data) ? data : [])
      setDisplayCount(30)
    } catch (error) {
      setError(error.message || 'Không tải được danh sách đơn hàng.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])


  const handleSearchSubmit = async (e) => {
    e && e.preventDefault()
    // search is client-side; just reset pagination
    setDisplayCount(30)
  }

  // Derived filtered/sorted/displayed lists (client-side)
  const normalizedQuery = String(query || '').toLowerCase().trim()
  const filtered = orders.filter((order) => {
    if (statusFilter) {
      const s1 = String(order.status || '').toLowerCase().trim()
      if (s1 !== String(statusFilter || '').toLowerCase().trim()) return false
    }

    if (!normalizedQuery) return true
    // match id only
    return String(order.id || '').toLowerCase().includes(normalizedQuery)
  })

  const sorted = filtered.slice().sort((a, b) => {
    if (a.createdAt && b.createdAt) return new Date(b.createdAt) - new Date(a.createdAt)
    return (b.id || 0) - (a.id || 0)
  })

  const displayed = sorted.slice(0, displayCount)
  const filteredCount = sorted.length
  const displayedCount = displayed.length
  const hasMore = displayedCount < filteredCount

  return (
    <AdminLayout>
      <div className="admin-header">
        <div>
          <div className="admin-eyebrow">Đơn hàng</div>
          <h1>Theo dõi đơn hàng</h1>
        </div>
      </div>

      {error && <div className="admin-error" role="alert">
        {error} <button type="button" className="admin-ghost" onClick={load}>Thử lại</button>
      </div>}
      <div className="admin-search-section">
        <input
          type="text"
          placeholder="Tìm theo mã đơn"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setDisplayCount(30)
          }}

        />

        <label>
          Trạng thái:
          <select
            value={statusFilter}
            onChange={(e) => {
              const v = e.target.value
              setStatusFilter(v)
              // client-side filter: reset pagination
              setDisplayCount(30)
            }}

          >
            <option value="">Tất cả</option>
            {statuses.map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>
        </label>

        <div className="admin-count">
          Hiển thị {displayedCount} / {filteredCount}
        </div>
      </div>

      <div className="admin-table admin-orders-table" tabIndex={0} role="region" aria-label="Bảng đơn hàng">
        <div className="admin-table-head">
          <span>Mã đơn</span>
          <span>Email</span>
          <span>Tổng</span>
          <span>Trạng thái</span>
          <span>Cập nhật lần cuối</span>
          <span></span>
        </div>
        {loading ? <div className="admin-loading" role="status">Đang tải…</div> : null}
        {!loading && !error && !filteredCount && <p className="admin-empty">Không có đơn hàng phù hợp.</p>}
        {displayed.map((order) => (
          <div key={order.id} className="admin-table-row">
            <span>{order.id}</span>
            <span>{order.email || '-'}</span>
            <span>{order.total == null ? '—' : formatPrice(order.total)}</span>
            <span>{getStatusMeta(order.status).label}<br /><small>{order.paymentMethod || 'COD'} · {paymentLabel(order)}</small>{order.paymentRequiresReview ? <span className="block text-amber-800">Cần đối soát</span> : null}</span>
            <span>{formatVietnamDateTime(order.updatedAt)}</span>
            <div className="admin-actions">
              <Link className="admin-ghost" to={`/admin/orders/${order.id}/edit`}>
                Sửa
              </Link>
            </div>
          </div>
        ))}
        {hasMore && !loading ? (
          <div className="admin-pagination">
            <button type="button" className="admin-ghost" onClick={() => setDisplayCount(count => count + 30)}>Xem thêm</button>
          </div>
        ) : null}
      </div>
    </AdminLayout>
  )
}
