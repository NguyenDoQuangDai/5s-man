import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import AdminLayout from '../../components/AdminLayout'
import { apiRequest } from '../../lib/api'

const protectedAdminEmail = import.meta.env.VITE_PROTECTED_ADMIN_EMAIL

export default function AdminUsers() {
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // ─── State phục vụ Tìm kiếm & Phân trang giống AdminProduct ───
  const [searchQuery, setSearchQuery] = useState('')
  const [searchType, setSearchType] = useState('email') // 'email' hoặc 'id'
  const [displayCount, setDisplayCount] = useState(30)

  const navigate = useNavigate()

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const data = await apiRequest('/api/admin/users')
      setUsers(data)
      setDisplayCount(30) // Reset số lượng hiển thị khi load lại danh sách
    } catch (err) {
      setError(err.message || 'Không tải được danh sách người dùng.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const updateStatus = async (id, enabled) => {
    setError('')
    try {
      await apiRequest(`/api/admin/users/${id}/status`, {
        method: 'PUT',
        body: JSON.stringify({ enabled })
      })
      await load()
    } catch (error) {
      setError(error.message || 'Không đổi được trạng thái tài khoản.')
    }
  }

  // ─── Logic xử lý bộ lọc Tìm kiếm người dùng ───
  const filteredUsers = users.filter((user) => {
    if (!searchQuery.trim()) return true
    const query = searchQuery.trim().toLowerCase()

    if (searchType === 'id') {
      return user.id?.toLowerCase().includes(query)
    } else {
      return user.email?.toLowerCase().includes(query)
    }
  })

  const displayedUsers = filteredUsers.slice(0, displayCount)
  const hasMore = displayCount < filteredUsers.length

  return (
    <AdminLayout>
      <div className="admin-header">
        <div>
          <div className="admin-eyebrow">Người dùng</div>
          <h1>Quản lý tài khoản</h1>
        </div>
      </div>

      {error && <div className="admin-error" role="alert">
        {error} <button type="button" className="admin-ghost" onClick={load}>Thử lại</button>
      </div>}
      <div className="admin-search-section">
        <input
          type="text"
          placeholder={searchType === 'email' ? 'Tìm kiếm theo email...' : 'Tìm kiếm theo ID...'}
          value={searchQuery}
          onChange={(e) => {
            setSearchQuery(e.target.value)
            setDisplayCount(30) // Reset phân trang khi gõ từ khóa mới
          }}

        />
        <select
          value={searchType}
          onChange={(e) => setSearchType(e.target.value)}

        >
          <option value="email">Tìm theo Email</option>
          <option value="id">Tìm theo ID</option>
        </select>
        <div className="admin-count">
          Hiển thị {displayedUsers.length} / {filteredUsers.length}
        </div>
      </div>

      <div className="admin-table admin-users-table" tabIndex={0} role="region" aria-label="Bảng người dùng">
        <div className="admin-table-head admin-users-table-head">
          {/* BỔ SUNG CỘT TIÊU ĐỀ ID Ở ĐẦU */}
          <span>ID</span>
          <span>Email</span>
          <span>Họ tên</span>
          <span>Quyền</span>
          <span>Trạng thái</span>
          <span></span>
        </div>

        {loading ? <div className="admin-loading" role="status">Đang tải…</div> : null}
        {!loading && !error && !filteredUsers.length && <p className="admin-empty">Không có tài khoản phù hợp.</p>}

        {!loading && displayedUsers.map((user) => (
          <div key={user.id} className="admin-table-row admin-users-table-row">
            {/* BỔ SUNG DỮ LIỆU CỘT ID (định dạng font chữ nhỏ gọn chuyên nghiệp) */}
            <span className="admin-id">
              {user.id}
            </span>
            <span>{user.email}</span>
            <span>{user.fullName || '-'}</span>
            <span>{(user.roles || []).join(', ')}</span>
            <span>{user.enabled ? 'Hoạt động' : 'Tạm khóa'}</span>

            <div className="admin-actions admin-users-actions">
              <button
                onClick={() => navigate(`/admin/users/${user.id}/edit`)}
                className="admin-btn-edit"
              >
                Chi tiết
              </button>

              <button
                disabled={Boolean(protectedAdminEmail) && user.email === protectedAdminEmail}
                onClick={() => updateStatus(user.id, !user.enabled)}
                className={user.enabled ? "admin-danger" : "admin-ghost"}
              >
                {user.enabled ? 'Khóa' : 'Mở'}
              </button>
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
            Xem thêm ({displayedUsers.length}/{filteredUsers.length})
          </button>
        </div>
      ) : null}
    </AdminLayout>
  )
}
