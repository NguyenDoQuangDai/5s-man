import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AdminLayout from '../../components/AdminLayout'
import { apiRequest, formatPrice } from '../../lib/api'
import { productTypeLabel } from '../../lib/productTypeLabels'
import { isProductForSale } from './editor/editorUtils'

export default function AdminProducts() {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [displayCount, setDisplayCount] = useState(30)

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const data = await apiRequest('/api/admin/products')
      setItems(data)
      setDisplayCount(30) // Reset pagination when loading
    } catch (err) {
      setError(err.message || 'Không tải được sản phẩm')
    } finally {
      setLoading(false)
    }
  }

  const filteredItems = items.filter((item) => {
    if (!searchQuery.trim()) return true
    const query = searchQuery.trim().toLowerCase()

    return [item.id, item.title].some(value => String(value ?? '').toLowerCase().includes(query))
  })

  const displayedItems = filteredItems.slice(0, displayCount)
  const hasMore = displayCount < filteredItems.length

  useEffect(() => {
    load()
  }, [])

  return (
    <AdminLayout>
      <div className="admin-header">
        <div>
          <div className="admin-eyebrow">Sản phẩm</div>
          <h1>Quản lý danh mục sản phẩm</h1>
        </div>
        <div className="admin-actions">
          <Link to="/admin/products/new">+ Thêm sản phẩm</Link>
        </div>
      </div>

      {error && <div className="admin-error" role="alert">
        {error} <button type="button" className="admin-ghost" onClick={load}>Thử lại</button>
      </div>}

      <div className="admin-search-section">
        <input
          type="text"
          placeholder="Tìm theo mã hoặc tên sản phẩm"
          aria-label="Tìm theo mã hoặc tên sản phẩm"
          value={searchQuery}
          onChange={(e) => {
            setSearchQuery(e.target.value)
            setDisplayCount(30) // Reset pagination on new search
          }}

        />
        <div className="admin-count">
          Hiển thị {displayedItems.length} / {filteredItems.length}
        </div>
      </div>

      <div className="admin-table admin-products-table" tabIndex={0} role="region" aria-label="Bảng sản phẩm">
        <div className="admin-table-head">
          <span>Mã sản phẩm</span>
          <span>Tên sản phẩm</span>
          <span>Giá bán</span>
          <span>Loại sản phẩm</span>
          <span>Trạng thái</span>
          <span></span>
        </div>
        {loading ? <div className="admin-loading" role="status">Đang tải…</div> : null}
        {!loading && !error && !filteredItems.length && <p className="admin-empty">Không có sản phẩm phù hợp.</p>}
        {displayedItems.map((item) => (
          <div key={item.id} className="admin-table-row">
            <span>{item.id}</span>
            <span>{item.title}</span>
            <span>{item.price == null ? '—' : formatPrice(item.price)}</span>
            <span>{item.type ? productTypeLabel(item.type) : '—'}</span>
            <span>{isProductForSale(item) ? 'Đang bán' : 'Chưa đăng bán'}</span>
            <div className="admin-actions">
              <Link to={`/admin/products/${encodeURIComponent(item.id)}/edit`}>Sửa</Link>
            </div>
          </div>
        ))}
      </div>

      {hasMore && !loading ? (
        <div className="admin-pagination">
          <button
            className="admin-ghost"
            onClick={() => setDisplayCount(displayCount + 30)}
          >
            Xem thêm
          </button>
        </div>
      ) : null}
    </AdminLayout>
  )
}
