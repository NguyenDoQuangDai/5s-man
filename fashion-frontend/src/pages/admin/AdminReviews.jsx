import React, { useEffect, useState } from 'react'
import AdminLayout from '../../components/AdminLayout'
import { apiRequest } from '../../lib/api'
import ReviewMediaDialog from '../../components/ReviewMediaDialog'

const visibilityOptions = ['', 'HIDDEN', 'VISIBLE']

export default function AdminReviews() {
  const [reviews, setReviews] = useState([])
  const [visibility, setVisibility] = useState('')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [displayCount, setDisplayCount] = useState(20)
  const [selectedMedia, setSelectedMedia] = useState(null)

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const data = await apiRequest('/api/admin/reviews')
      setReviews(Array.isArray(data) ? data : [])
      setDisplayCount(20)
    } catch (err) {
      setError(err.message || 'Không thể tải danh sách đánh giá')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const setReviewVisibility = async (review) => {
    const nextVisibility = review.visibility === 'VISIBLE' ? 'HIDDEN' : 'VISIBLE'
    try {
      await apiRequest(`/api/admin/reviews/${review.id}/visibility`, {
        method: 'PUT',
        body: JSON.stringify(nextVisibility)
      })
      await load()
    } catch (err) {
      setError(err.message || 'Không thể cập nhật trạng thái review')
    }
  }

  const normalizedQuery = query.toLowerCase().trim()
  const filtered = reviews.filter((review) => {
    if (visibility && review.visibility !== visibility) return false
    if (!normalizedQuery) return true
    return [review.productId, review.guestName, review.comment]
      .some((value) => String(value || '').toLowerCase().includes(normalizedQuery))
  })
  const displayed = filtered.slice(0, displayCount)

  return (
    <AdminLayout>
      <div className="admin-header">
        <div>
          <div className="admin-eyebrow">Đánh giá</div>
          <h1>Quản lý toàn bộ đánh giá</h1>
        </div>
      </div>
      <div className="admin-search-section">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm sản phẩm, người gửi hoặc nội dung" />
        <select value={visibility} onChange={(e) => setVisibility(e.target.value)}>
          {visibilityOptions.map((item) => <option key={item} value={item}>{item || 'Tất cả trạng thái'}</option>)}
        </select>
      </div>
      {error && <div className="admin-error" role="alert">
        {error} <button type="button" className="admin-ghost" onClick={load}>Thử lại</button>
      </div>}
      {loading ? <div className="admin-loading" role="status">Đang tải…</div> : (
        <div className="admin-review-table" tabIndex={0} role="region" aria-label="Bảng đánh giá">
          <div className="admin-review-table-head"><span>Sản phẩm</span><span>Người gửi</span><span>Đánh giá</span><span>Ngày tạo</span><span>Ảnh</span><span>Hiển thị</span><span>Thao tác</span></div>
          {displayed.map((review) => (
            <div key={review.id} className="admin-review-row">
              <span>{review.productId}</span>
              <span>{review.guestName || '-'}</span>
              <span>{review.rating == null ? '—' : `${review.rating}/5`}</span>
              <span>{review.createdAt ? new Date(review.createdAt).toLocaleDateString('vi-VN') : '-'}</span>
              <div className="admin-review-media-cell">
                {review.images?.length > 0 ? (
                  <div className="admin-review-images">
                    {review.images.map((media) => (
                      <button key={media.id || media.imageUrl} type="button" onClick={() => setSelectedMedia(media.imageUrl)} title="Xem ảnh">
                        <img src={media.imageUrl} alt="Review media" />
                      </button>
                    ))}
                  </div>
                ) : <span className="review-no-media">Không có</span>}
              </div>
              <span>{review.visibility}</span>
              <div className="admin-actions">
                <button onClick={() => setReviewVisibility(review)}>{review.visibility === 'VISIBLE' ? 'Ẩn' : 'Hiện'}</button>
              </div>
              <div className="admin-review-comment"><strong>Nội dung:</strong> {review.comment || 'Không có nội dung'}</div>
            </div>
          ))}
          {!error && !filtered.length && <p className="admin-empty">Không có đánh giá phù hợp.</p>}
          {displayed.length < filtered.length && <div className="admin-pagination">
            <button type="button" className="admin-ghost" onClick={() => setDisplayCount(count => count + 20)}>Xem thêm</button>
          </div>}
        </div>
      )}
      {selectedMedia && <ReviewMediaDialog url={selectedMedia} onClose={() => setSelectedMedia(null)} />}
    </AdminLayout>
  )
}
