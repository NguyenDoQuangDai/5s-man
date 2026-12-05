import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useBeforeUnload, useNavigate, useParams } from 'react-router-dom'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import AdminLayout from '../../components/AdminLayout'
import PaymentSummary from '../../components/PaymentSummary'
import AdminPaymentPanel from '../../components/AdminPaymentPanel'
import { apiRequest, formatPrice } from '../../lib/api'
import { canSelectDeliveryStatus, getStatusMeta } from '../../lib/orderStatus'
import { showToast } from '../../lib/toastManager'
import { orderEditorSchema } from './editor/orderEditorSchema'
import {
  createEmptyOrder,
  decodeApiErrorMessage,
  mapBackendFieldToFormPath,
  normalizeOrderForSubmit,
  normalizeOrderFromApi,
  normalizeOrderMetaFromApi
} from './editor/orderEditorUtils'

const ALL_STATUS_OPTIONS = ['processing', 'shipping', 'completed', 'cancelled']

function normalizeDate(value) {
  if (!value) return '-'
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(new Date(value))
  } catch {
    return String(value)
  }
}

function normalizeMoney(value) {
  const numberValue = Number(value)
  return Number.isFinite(numberValue) ? numberValue : 0
}

export default function AdminOrderEditor() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [serverError, setServerError] = useState('')
  const [orderMeta, setOrderMeta] = useState(normalizeOrderMetaFromApi(null))
  const [itemImages, setItemImages] = useState({})
  const [paymentBusy, setPaymentBusy] = useState(false)
  const initialSnapshotRef = useRef(createEmptyOrder())

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    getValues,
    setValue,
    watch,
    formState: { errors, isSubmitting, isValid }
  } = useForm({
    resolver: zodResolver(orderEditorSchema),
    defaultValues: createEmptyOrder(),
    mode: 'onChange'
  })

  const originalStatus = orderMeta.status
  const isLocked = originalStatus !== 'processing' && originalStatus !== 'shipping'
  const statusOptions = originalStatus === 'shipping' ? ALL_STATUS_OPTIONS.slice(1) : ALL_STATUS_OPTIONS
  const allowedStatusOptions = isLocked ? [originalStatus]
    : statusOptions.filter(status => canSelectDeliveryStatus(orderMeta, status))

  useEffect(() => {
    let canceled = false

    const loadOrder = async () => {
      setLoading(true)
      setServerError('')
      try {
        const data = await apiRequest(`/api/admin/orders/${id}`)
        if (canceled) return

        const normalizedForm = normalizeOrderFromApi(data)
        const normalizedMeta = normalizeOrderMetaFromApi(data)
        initialSnapshotRef.current = normalizedForm
        setOrderMeta(normalizedMeta)
        reset(normalizedForm)

        const uniqueProductIds = [...new Set(normalizedMeta.items.map((item) => item.productId).filter(Boolean))]
        const productResponses = await Promise.all(
          uniqueProductIds.map((productId) => apiRequest(`/api/products/${productId}`).catch(() => null))
        )

        const productMap = {}
        uniqueProductIds.forEach((productId, index) => {
          if (productResponses[index]) {
            productMap[productId] = productResponses[index]
          }
        })

        const imagesMap = {}
        normalizedMeta.items.forEach((item) => {
          const productDetail = productMap[item.productId]
          const matchedColor = productDetail?.colors?.find(
            (color) => color?.colorName?.toLowerCase() === item.color?.toLowerCase()
          )
          imagesMap[`${item.productId}_${item.color}`] =
            matchedColor?.coverImage || matchedColor?.images?.[0] || productDetail?.coverImage || productDetail?.generalImages?.[0] || ''
        })
        if (!canceled) {
          setItemImages(imagesMap)
        }
      } catch (error) {
        if (!canceled) {
          setServerError(error.message || 'Không tải được dữ liệu đơn hàng')
        }
      } finally {
        if (!canceled) {
          setLoading(false)
        }
      }
    }

    loadOrder()

    return () => {
      canceled = true
    }
  }, [id, reset])

  const draft = normalizeOrderForSubmit(watch())
  const hasChanges = draft.status !== initialSnapshotRef.current.status || draft.note !== initialSnapshotRef.current.note
  const invalidDraftStatus = !allowedStatusOptions.includes(draft.status)

  const syncPayment = useCallback(payment => {
    if (!payment?.paymentStatus) return
    const savedStatus = initialSnapshotRef.current.status
    const latestStatus = payment.orderStatus || savedStatus
    if (latestStatus !== savedStatus) {
      const statusWasEdited = getValues('status') !== savedStatus
      initialSnapshotRef.current = { ...initialSnapshotRef.current, status: latestStatus }
      if (!statusWasEdited) setValue('status', latestStatus, { shouldValidate: true })
    }
    setOrderMeta(current => ({
      ...current,
      status: latestStatus,
      paymentStatus: payment.paymentStatus,
      paymentRequiresReview: Boolean(payment.requiresReview),
      paymentTxnRef: payment.txnRef ?? current.paymentTxnRef,
      paymentExpiresAt: payment.expiresAt ?? current.paymentExpiresAt,
      paymentFailureReason: payment.failureReason ?? null,
      paidAt: payment.paidAt ?? null,
    }))
  }, [getValues, setValue])

  const confirmNavigation = () => !hasChanges || window.confirm('Bạn chưa lưu thay đổi. Rời khỏi trang này?')

  useBeforeUnload(
    React.useCallback(
      (event) => {
        if (!hasChanges) return
        event.preventDefault()
        event.returnValue = ''
      },
      [hasChanges]
    )
  )

  const applyServerValidation = (payload) => {
    if (!payload || typeof payload !== 'object') return false
    if (payload.message !== 'Validation failed' || !payload.errors || typeof payload.errors !== 'object') {
      return false
    }

    let mapped = false
    Object.entries(payload.errors).forEach(([backendField, message]) => {
      const path = mapBackendFieldToFormPath(backendField)
      if (!path) return
      setError(path, {
        type: 'server',
        message: String(message || 'Giá trị không hợp lệ')
      })
      mapped = true
    })

    return mapped
  }

  const onSubmit = async (formValues) => {
    if (isLocked || paymentBusy || !allowedStatusOptions.includes(formValues.status)) return

    setServerError('')
    const { status, note } = normalizeOrderForSubmit(formValues)
    const payload = note === initialSnapshotRef.current.note ? { status } : { status, note }

    try {
      const saved = await apiRequest(`/api/admin/orders/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      })

      const normalizedForm = normalizeOrderFromApi(saved)
      initialSnapshotRef.current = normalizedForm
      setOrderMeta(normalizeOrderMetaFromApi(saved))
      reset(normalizedForm)
      showToast('Lưu đơn hàng thành công', 'success')
    } catch (error) {
      const parsedError = decodeApiErrorMessage(error.message)
      const hasMappedFieldError = applyServerValidation(parsedError)

      if (!hasMappedFieldError) {
        const errorMessage = parsedError?.message || error.message || 'Lưu đơn hàng thất bại'
        setServerError(errorMessage)
        showToast(errorMessage, 'error')
      } else {
        showToast('Vui lòng kiểm tra lại các trường dữ liệu', 'warning')
      }
    }
  }

  const onReset = () => {
    setServerError('')
    reset(initialSnapshotRef.current)
  }

  return (
    <AdminLayout confirmNavigation={confirmNavigation}>
      <div className="admin-header">
        <div>
          <div className="admin-eyebrow">Đơn hàng</div>
          <h1>Chỉnh sửa đơn hàng</h1>
        </div>
        <div className="admin-actions">
          <Link to="/admin/orders" onClick={event => { if (!confirmNavigation()) event.preventDefault() }}>Quay lại</Link>
        </div>
      </div>

      {loading ? <div className="admin-loading">Đang tải dữ liệu</div> : null}

      {!loading ? (
        <form className="admin-form admin-form-stacked" onSubmit={handleSubmit(onSubmit)}>
          <section className="admin-form-section">
            <h2>Trạng thái đơn</h2>
            <p>Hiện tại: {getStatusMeta(originalStatus).label}</p>
            <label>
              <span>Điều chỉnh trạng thái</span>
              <Controller name="status" control={control} render={({ field }) => (
                <select {...field} disabled={isLocked || isSubmitting}>
                  {invalidDraftStatus && <option value={draft.status} disabled>{getStatusMeta(draft.status).label}</option>}
                  {allowedStatusOptions.map(status => (
                    <option key={status} value={status}>{getStatusMeta(status).label}</option>
                  ))}
                </select>
              )} />
            </label>
            {invalidDraftStatus && !isLocked && <p className="admin-field-error" role="alert">
              Trạng thái đã chọn không còn hợp lệ. Vui lòng chọn lại.
            </p>}
            {isLocked && hasChanges && <p className="admin-field-error" role="alert">
              Đơn đã kết thúc. Thay đổi chưa lưu được giữ trên màn hình để bạn xem lại.
            </p>}
            {errors.status ? <p className="admin-field-error">{errors.status.message}</p> : null}
          </section>

          {orderMeta.paymentMethod === 'VNPAY' ? (
            <AdminPaymentPanel key={id} orderId={id} order={orderMeta} busy={paymentBusy}
              savingOrder={isSubmitting} orderHasChanges={hasChanges} onBusyChange={setPaymentBusy} onPaymentLoaded={syncPayment} />
          ) : <PaymentSummary order={orderMeta} />}

          <section className="admin-form-section">
            <h2>Thông tin chung</h2>
            <div className="admin-grid">
              <label>
                <span>Mã đơn</span>
                <input value={orderMeta.id || id || '-'} readOnly />
              </label>
              <label>
                <span>Ngày tạo</span>
                <input value={normalizeDate(orderMeta.createdAt)} readOnly />
              </label>
              <label>
                <span>Tổng tiền</span>
                <input value={orderMeta.total == null ? '-' : formatPrice(orderMeta.total)} readOnly />
              </label>
              <label>
                <span>Tiền hàng</span>
                <input value={orderMeta.itemsSubtotal == null ? '-' : formatPrice(orderMeta.itemsSubtotal)} readOnly />
              </label>
              <label>
                <span>Phí vận chuyển</span>
                <input value={formatPrice(orderMeta.shippingFee)} readOnly />
                {orderMeta.shippingRouteStatus === 'ESTIMATED' ? <p className="text-sm text-amber-700">Phí được tính từ khoảng cách ước tính.</p> : null}
              </label>
            </div>
          </section>

          <section className="admin-form-section">
            <h2>Thông tin giao hàng</h2>
            <div className="admin-grid">
              <label>
                <span>Tên người nhận</span>
                <input value={orderMeta.fullName || '-'} readOnly />
              </label>
              <label>
                <span>Số điện thoại</span>
                <input value={orderMeta.phone || '-'} readOnly />
              </label>
              <label>
                <span>Email</span>
                <input value={orderMeta.email || '-'} readOnly />
              </label>
              <label className="admin-form-field--full">
                <span>Địa chỉ giao hàng</span>
                <textarea value={orderMeta.deliveryAddress || '—'} readOnly rows={2} />
              </label>
              <label className="admin-form-field--full">
                <span>Ghi chú</span>
                <textarea {...register('note')} readOnly={isLocked || isSubmitting} maxLength={255} rows={3} />
                {errors.note ? <p className="admin-field-error">{errors.note.message}</p> : null}
              </label>
            </div>
          </section>

          <section className="admin-form-section">
            <h2>Sản phẩm trong đơn</h2>
            <div className="admin-table admin-order-items-table" tabIndex={0} role="region" aria-label="Sản phẩm trong đơn">
              <div className="admin-table-head admin-order-items-head">
                <span>Ảnh</span>
                <span>Tên</span>
                <span>Loại sản phẩm</span>
                <span>Đơn giá</span>
                <span>Số lượng</span>
                <span>Thành tiền</span>
              </div>
              {(orderMeta.items || []).length ? (
                orderMeta.items.map((item) => {
                  const itemImage = itemImages[`${item.productId}_${item.color}`]
                  const unitPrice = normalizeMoney(item.price)
                  const quantity = normalizeMoney(item.quantity, 0)

                  return (
                    <div key={`${item.productId}_${item.color}_${item.size}`} className="admin-table-row admin-order-items-row">
                      <span className="admin-order-items-cell admin-order-items-cell-image">
                        <div className="h-14 w-14 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                          {itemImage ? (
                            <img src={itemImage} alt={item.title || 'Sản phẩm'} className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[10px] text-slate-500">Chưa có ảnh</div>
                          )}
                        </div>
                      </span>
                      <span className="admin-order-items-cell admin-order-items-cell-title">{item.title || '-'}</span>
                      <span className="admin-order-items-cell admin-order-items-cell-variant">{[item.color, item.size].filter(Boolean).join(' / ') || '-'}</span>
                      <span className="admin-order-items-cell admin-order-items-cell-price">{formatPrice(unitPrice)}</span>
                      <span className="admin-order-items-cell admin-order-items-cell-qty">{quantity}</span>
                      <span className="admin-order-items-cell admin-order-items-cell-total">{formatPrice(unitPrice * quantity)}</span>
                    </div>
                  )
                })
              ) : (
                <div className="admin-loading">Đơn hàng chưa có sản phẩm</div>
              )}
            </div>
          </section>

          {serverError ? <div className="admin-error">{serverError}</div> : null}

          <div className="admin-toolbar">
            <button type="submit" disabled={!hasChanges || !isValid || isSubmitting || isLocked || invalidDraftStatus || paymentBusy}>
              {isSubmitting ? 'Đang lưu...' : 'Lưu'}
            </button>
            <button type="button" className="admin-ghost" onClick={onReset} disabled={!hasChanges || isSubmitting}>
              Reset
            </button>
            <button type="button" className="admin-ghost" onClick={() => { if (confirmNavigation()) navigate('/admin/orders') }}>
              Huỷ
            </button>
          </div>
        </form>
      ) : null}
    </AdminLayout>
  )
}
