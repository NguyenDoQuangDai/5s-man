import React, { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import AdminLayout from '../../components/AdminLayout'
import { apiRequest, formatPrice } from '../../lib/api'
import { storefrontProductTypeLabel } from '../../lib/productTypeLabels'

function formatDate(iso) {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

function formatBudget(min, max) {
  if (min != null && max != null) return `Từ ${formatPrice(min)} đến ${formatPrice(max)}`
  if (min != null) return `Từ ${formatPrice(min)}`
  if (max != null) return `Đến ${formatPrice(max)}`
  return 'Chưa thiết lập'
}

function AccountField({ label, children }) {
  return (
    <div className="admin-form-field">
      <dt className="admin-form-label">{label}</dt>
      <dd className="admin-form-value">{children}</dd>
    </div>
  )
}

export default function AdminUserEditor() {
  const { id } = useParams()
  const [detail, setDetail] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    apiRequest(`/api/admin/users/${encodeURIComponent(id)}`, { signal })
      .then(user => {
        if (!signal.aborted) setDetail({ id, user })
      })
      .catch(error => {
        if (!signal.aborted) {
          const message = error.status === 404 ? 'Không tìm thấy tài khoản.' : 'Không tải được thông tin tài khoản.'
          setDetail({ id, error: message })
        }
      })
    return () => controller.abort()
  }, [id])

  const current = detail?.id === id ? detail : null
  const user = current?.user

  return (
    <AdminLayout>
      <div className="admin-header">
        <div>
          <div className="admin-eyebrow">
            <Link className="admin-breadcrumb-link" to="/admin/users">Người dùng</Link>
            {' / Chi tiết'}
          </div>
          <h1>Chi tiết tài khoản</h1>
        </div>
        <div className="admin-actions">
          <Link to="/admin/users">Quay lại</Link>
        </div>
      </div>

      {!current && <p className="admin-loading" role="status">Đang tải thông tin tài khoản…</p>}
      {current?.error && <p className="admin-error" role="alert">{current.error}</p>}

      {user && <div className="admin-editor-form">
        <section className="admin-form-section" aria-labelledby="account-title">
          <h2 id="account-title" className="admin-form-section-title">Thông tin tài khoản</h2>
          <dl className="admin-form-grid">
            <AccountField label="ID"><span className="admin-form-value--mono">{user.id}</span></AccountField>
            <AccountField label="Email">{user.email}</AccountField>
            <AccountField label="Họ tên">{user.fullName || '-'}</AccountField>
            <AccountField label="Số điện thoại">{user.phone || '-'}</AccountField>
            <AccountField label="Giới tính">
              {user.gender ? user.gender.charAt(0).toUpperCase() + user.gender.slice(1) : '-'}
            </AccountField>
            <AccountField label="Trạng thái">
              <span className={`admin-status-badge ${user.enabled ? 'admin-status-badge--active' : 'admin-status-badge--locked'}`}>
                {user.enabled ? 'Hoạt động' : 'Tạm khóa'}
              </span>
            </AccountField>
            <AccountField label="Vai trò">{user.roles?.join(', ') || 'Chưa có vai trò'}</AccountField>
            {user.createdAt && <AccountField label="Ngày tạo">{formatDate(user.createdAt)}</AccountField>}
          </dl>
        </section>

        <section className="admin-form-section" aria-labelledby="preferences-title">
          <h2 id="preferences-title" className="admin-form-section-title">Sở thích mua sắm</h2>
          <dl className="admin-form-grid">
            <AccountField label="Loại sản phẩm yêu thích">
              {user.preferredProductTypes?.map(storefrontProductTypeLabel).join(', ') || 'Chưa thiết lập'}
            </AccountField>
            <AccountField label="Khoảng ngân sách">{formatBudget(user.priceMin, user.priceMax)}</AccountField>
          </dl>
        </section>
      </div>}
    </AdminLayout>
  )
}
