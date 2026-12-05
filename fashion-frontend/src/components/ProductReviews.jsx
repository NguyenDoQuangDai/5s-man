import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiGet, apiRequest } from '../lib/api'
import { showToast } from '../lib/toastManager'
import { getUser } from '../lib/auth'
import ReviewMediaDialog from './ReviewMediaDialog'

export default function ProductReviews({ productId }) {
  const user = getUser()
  const [reviewStatus, setReviewStatus] = useState('loading')
  const [reviews, setReviews] = useState([])
  const [reviewImages, setReviewImages] = useState([])
  const [reviewImagePreviews, setReviewImagePreviews] = useState([])
  const [selectedReviewMedia, setSelectedReviewMedia] = useState(null)
  const [isSubmittingReview, setIsSubmittingReview] = useState(false)
  const [reviewForm, setReviewForm] = useState({
    guestName: user?.fullName || '',
    guestEmail: user?.email ||'',
    rating: 5,
    comment: ''
  })

  useEffect(() => {
    if (user?.email || user?.fullName) {
      setReviewForm(prev => ({
        ...prev,
        guestName: prev.guestName || user.fullName || '',
        guestEmail: user.email || ''
      }))
    }
  }, [user?.email, user?.fullName])

  useEffect(() => {
    const urls = reviewImages.map((file) => URL.createObjectURL(file))
    setReviewImagePreviews(urls)
    return () => urls.forEach((url) => URL.revokeObjectURL(url))
  }, [reviewImages])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    apiGet('/api/reviews?productId=' + encodeURIComponent(productId), { signal })
      .then(items => {
        if (signal.aborted) return
        setReviews(Array.isArray(items) ? items : [])
        setReviewStatus('ready')
      })
      .catch(() => { if (!signal.aborted) setReviewStatus('error') })
    return () => controller.abort()
  }, [productId])

  const handleReviewSubmit = async (e) => {
    e.preventDefault()

    if (!user) {
      showToast('Vui lòng đăng nhập để gửi đánh giá', 'error')
      return
    }

    if (!reviewForm.guestName || !reviewForm.guestEmail || !reviewForm.comment) {
      showToast('Vui lòng điền đầy đủ thông tin đánh giá', 'error')
      return
    }

    if (reviewImages.length > 3 || reviewImages.some((file) => file.size > 5 * 1024 * 1024)) {
      showToast('Tối đa 3 ảnh, mỗi ảnh không quá 5MB', 'error')
      return
    }
    try {
      setIsSubmittingReview(true)
      const formData = new FormData()
      formData.append('review', new Blob([JSON.stringify({
        productId,
        rating: reviewForm.rating,
        comment: reviewForm.comment
      })], { type: 'application/json' }))
      reviewImages.forEach((file) => formData.append('images', file))
      await apiRequest('/api/reviews', { method: 'POST', body: formData })
      setReviewForm(prev => ({ ...prev, comment: '' }))
      setReviewImages([])
      showToast('Đánh giá đã được gửi và đang chờ admin duyệt', 'success')
    } catch (error) {
      console.error('Submit review failed', error)
      showToast(error?.message || 'Không thể gửi đánh giá', 'error')
    } finally {
      setIsSubmittingReview(false)
    }
  }

  return (
    <>
      <section className="mt-12 grid grid-cols-1 gap-8 lg:grid-cols-[1.15fr_0.85fr]">
        {/* HIỂN THỊ DANH SÁCH REVIEW */}
        <div className="space-y-4">
          <div className="text-sm uppercase tracking-[0.24em] text-slate-500 mb-2">Đánh giá từ khách hàng ({reviews.length})</div>

          {reviewStatus === 'loading' ? <p role="status">Đang tải đánh giá…</p>
            : reviewStatus === 'error' ? <p role="alert">Không tải được đánh giá.</p>
            : reviews.length === 0 ? (
            <div className="store-panel p-8 text-center text-slate-500 italic">
              Chưa có đánh giá nào cho sản phẩm này. Hãy là người đầu tiên đánh giá!
            </div>
          ) : (
            <div className="space-y-4 max-h-[600px] overflow-y-auto pr-2">
              {reviews.map((rev) => (
                <div key={rev.id} className="store-panel p-5">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div>
                      <span className="font-semibold text-slate-900">Anh/chị: {rev.guestName}</span>
                      <span className="text-xs text-slate-400 block">Ngày viết: {new Date(rev.createdAt).toLocaleDateString('vi-VN')}</span>
                    </div>
                    <div className="flex text-amber-400 font-bold text-sm bg-amber-50 px-2.5 py-1 rounded-full ring-1 ring-amber-100">
                      {'★'.repeat(rev.rating)}{'☆'.repeat(5 - rev.rating)}
                    </div>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-slate-600">{rev.comment}</p>
                  {rev.images?.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {rev.images.map((image) => (
                        <button
                          key={image.id || image.imageUrl}
                          type="button"
                          onClick={() => setSelectedReviewMedia(image.imageUrl)}
                          className="h-16 w-16 overflow-hidden rounded-lg border border-slate-200 bg-slate-50 transition hover:border-slate-900 hover:shadow-sm"
                          aria-label="Phóng to ảnh đánh giá"
                        >
                          <img
                            src={image.imageUrl}
                            alt="Ảnh khách hàng đánh giá sản phẩm"
                            className="h-full w-full object-cover"
                            onError={(event) => { event.currentTarget.style.visibility = 'hidden' }}
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="store-panel p-6 h-fit">
          <h3 className="text-lg font-semibold text-slate-900 mb-4 uppercase tracking-wide">Viết đánh giá của bạn</h3>

          {user ? (
            /* 🌟 NẾU ĐÃ ĐĂNG NHẬP: HIỂN THỊ FORM */
            <form onSubmit={handleReviewSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-500 uppercase">Tên của bạn *</label>
                  <input
                    type="text"
                    required
                    value={reviewForm.guestName}
                    onChange={(e) => setReviewForm({...reviewForm, guestName: e.target.value})}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-950/10"
                    placeholder="Nguyễn Văn A"
                  />
                </div>
                <div>
                  {/* Ô INPUT EMAIL CHỈ HIỂN THỊ */}
                  <label className="text-xs font-medium text-slate-400 uppercase">Email tài khoản</label>
                  <input
                    type="email"
                    disabled
                    value={user.email || ''}
                    className="mt-1 w-full rounded-xl border border-slate-100 bg-slate-100 px-3 py-2 text-sm text-slate-400 cursor-not-allowed select-none"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-500 uppercase">Số sao đánh giá</label>
                <select
                  value={reviewForm.rating}
                  onChange={(e) => setReviewForm({...reviewForm, rating: Number(e.target.value)})}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none bg-white"
                >
                  <option value={5}>⭐⭐⭐⭐⭐ (5/5 Đóng gói đẹp, chất lượng tốt)</option>
                  <option value={4}>⭐⭐⭐⭐ (4/5 Hài lòng)</option>
                  <option value={3}>⭐⭐⭐ (3/5 Tạm ổn)</option>
                  <option value={2}>⭐⭐ (2/2 Chưa tốt)</option>
                  <option value={1}>⭐ (1/5 Rất tệ)</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-500 uppercase">Nội dung bình luận *</label>
                <textarea
                  rows="3"
                  required
                  value={reviewForm.comment}
                  onChange={(e) => setReviewForm({...reviewForm, comment: e.target.value})}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-950/10 resize-none"
                  placeholder="Chia sẻ trải nghiệm của bạn về sản phẩm này..."
                ></textarea>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-500 uppercase">Ảnh đính kèm (tối đa 3 ảnh, mỗi ảnh ko quá 5MB)</label>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={(e) => setReviewImages(Array.from(e.target.files || []).slice(0, 3))}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
                {reviewImagePreviews.length > 0 && (
                  <div className="mt-3 grid grid-cols-5 gap-2">
                    {reviewImagePreviews.map((url) => (
                      <img key={url} src={url} alt="Ảnh đánh giá" className="aspect-square rounded-lg object-cover" />
                    ))}
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={isSubmittingReview}
                className="store-button w-full"
              >
                Gửi đánh giá
              </button>
            </form>
          ) : (
            <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-6 text-center space-y-3">
              <p className="text-sm text-slate-600">Bạn cần đăng nhập bằng tài khoản để có thể gửi đánh giá cho sản phẩm này.</p>
              <Link
                to="/login"
                className="store-button"
              >
                Đăng nhập ngay
              </Link>
            </div>
          )}
        </div>
      </section>
      {selectedReviewMedia && <ReviewMediaDialog url={selectedReviewMedia} onClose={() => setSelectedReviewMedia(null)} />}
    </>
  )
}
