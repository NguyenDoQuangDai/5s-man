import React, { useCallback, useEffect, useRef, useState } from 'react'
import { apiRequest } from '../lib/api'
import { formatVietnamDateTime } from '../lib/orderStatus'
import { paymentLabel } from '../lib/payments'

const failureLabels = {
  CANCELLED: 'Khách đã hủy thanh toán',
  GATEWAY_FAILED: 'VNPay xác nhận giao dịch không thành công',
  ADMIN_CONFIRMED_FAILURE: 'Admin đối soát và xác nhận giao dịch không thành công',
}

export default function AdminPaymentPanel({
  orderId, order, busy, savingOrder, orderHasChanges, onBusyChange, onPaymentLoaded,
}) {
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [note, setNote] = useState('')
  const [checked, setChecked] = useState(false)
  const [outcome, setOutcome] = useState('PAID')
  const [resolving, setResolving] = useState(false)
  const [message, setMessage] = useState('')
  const lifetime = useRef(null)

  const fetchPayment = useCallback(async signal => {
    setLoadError('')
    try {
      const result = await apiRequest(`/api/admin/orders/${orderId}/payment`, { cache: 'no-store', signal })
      if (signal.aborted) return
      if (!result?.payment?.paymentStatus) throw new Error('Dữ liệu thanh toán không hợp lệ.')
      setData(result)
      onPaymentLoaded(result.payment)
    } catch (err) {
      if (!signal.aborted) setLoadError(err.message || 'Không tải được thông tin thanh toán.')
    }
  }, [orderId, onPaymentLoaded])

  const reload = useCallback(async signal => {
    onBusyChange(true)
    try {
      await fetchPayment(signal)
    } finally {
      if (!signal.aborted) onBusyChange(false)
    }
  }, [fetchPayment, onBusyChange])

  useEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    reload(controller.signal)
    return () => {
      controller.abort()
      onBusyChange(false)
    }
  }, [reload, onBusyChange])

  const pending = order.paymentStatus === 'PENDING'
  const paid = order.paymentStatus === 'PAID'
  const cancelled = order.status === 'cancelled'
  const needsReview = order.paymentRequiresReview || (pending && cancelled)
  const eligible = pending && needsReview
  const canReload = pending || needsReview
  const controlsDisabled = busy || savingOrder
  const reviewDisabled = controlsDisabled || orderHasChanges

  const resolve = async () => {
    const signal = lifetime.current.signal
    onBusyChange(true)
    setResolving(true)
    setActionError('')
    setMessage('')
    try {
      const payment = await apiRequest(`/api/admin/orders/${orderId}/payment/resolve`, {
        method: 'POST',
        body: JSON.stringify({ status: outcome, note: note.trim(), sandboxChecked: checked }),
        signal,
      })
      if (signal.aborted) return
      onPaymentLoaded(payment)
      setNote('')
      setChecked(false)
      setMessage('Đã lưu kết luận đối soát và lịch sử người thực hiện.')
      await fetchPayment(signal)
    } catch (err) {
      if (signal.aborted) return
      setActionError(err.message || 'Không lưu được kết luận.')
      await fetchPayment(signal)
    } finally {
      if (!signal.aborted) {
        setResolving(false)
        onBusyChange(false)
      }
    }
  }

  return <section className="admin-form-section" data-testid="admin-payment-panel">
    <h2 className="text-lg font-semibold">Thanh toán VNPay</h2>
    {loadError && <p role="alert" className="text-rose-700">{loadError}</p>}
    {actionError && <p role="alert" className="text-rose-700">{actionError}</p>}
    {message && <p role="status" className="text-emerald-700">{message}</p>}
    <div className="space-y-2 text-sm">
      <p>Trạng thái: <strong>{paymentLabel(order)}</strong></p>
      {paid && order.paidAt && <p>Ghi nhận thanh toán lúc: <time dateTime={order.paidAt}>{formatVietnamDateTime(order.paidAt)}</time></p>}
      {pending && order.paymentExpiresAt && <p>Hết hạn: {formatVietnamDateTime(order.paymentExpiresAt)}</p>}
      {needsReview && <p className="font-semibold text-amber-700">Cần đối soát giao dịch</p>}
      {paid && cancelled && <p>Đơn đã hủy. Việc hoàn tiền, nếu có, được xử lý riêng.</p>}
      {needsReview && <>
        <p>Mã tham chiếu: <strong className="break-all">{order.paymentTxnRef || '—'}</strong></p>
        <p><a href="https://sandbox.vnpayment.vn/merchantv2/" target="_blank" rel="noreferrer" className="underline">Mở VNPay để kiểm tra</a></p>
      </>}
    </div>
    {(canReload || loadError) && <button type="button" className="admin-ghost" disabled={controlsDisabled}
      onClick={() => reload(lifetime.current.signal)}>
      {busy && !resolving ? 'Đang tải…' : canReload ? 'Tải lại thông tin thanh toán' : 'Thử lại thông tin thanh toán'}
    </button>}
    {eligible && <div className="space-y-3 rounded-xl bg-amber-50 p-4">
      <p className="text-sm">Chỉ lưu kết luận sau khi đã kiểm tra đúng mã giao dịch và số tiền trên VNPay.</p>
      {orderHasChanges && <p className="text-sm text-amber-800">Vui lòng lưu hoặc bỏ các thay đổi đơn hàng trước khi đối soát.</p>}
      <label className="block">Kết luận đối soát
        <select aria-label="Kết luận đối soát" value={outcome} onChange={e => setOutcome(e.target.value)} disabled={reviewDisabled}>
          <option value="PAID">PAID — đã thanh toán</option>
          <option value="FAILED">FAILED — giao dịch đã kết thúc không thành công</option>
        </select>
      </label>
      <label className="block">Ghi chú đối soát (bắt buộc)
        <textarea aria-label="Ghi chú đối soát" value={note} onChange={e => setNote(e.target.value)} maxLength={2000} rows={3} disabled={reviewDisabled} />
      </label>
      <label className="admin-payment-confirmation text-sm"><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} disabled={reviewDisabled} />Tôi đã kiểm tra giao dịch trên VNPAY và xác nhận kết luận trên.</label>
      <button type="button" onClick={resolve} disabled={reviewDisabled || !checked || !note.trim()} className="admin-button">{resolving ? 'Đang lưu…' : 'Lưu kết luận đối soát'}</button>
    </div>}
    <div className="text-sm">
      <h3 className="font-semibold">Chi tiết giao dịch</h3>
      <div className="mt-2 space-y-2">
        {!needsReview && <p>Mã tham chiếu: <strong className="break-all">{order.paymentTxnRef || '—'}</strong></p>}
        {data?.transactionNo && <p>Số giao dịch VNPay: {data.transactionNo}</p>}
        {data?.responseCode && <p>Mã phản hồi VNPay: {data.responseCode}</p>}
        {data?.transactionStatus && <p>Mã trạng thái giao dịch: {data.transactionStatus}</p>}
        {order.paymentFailureReason && <p>Lý do: {failureLabels[order.paymentFailureReason] || order.paymentFailureReason}</p>}
        <h3 className="font-semibold">Lịch sử xử lý thanh toán</h3>
        {!data?.history?.length ? <p className="text-slate-500">Chưa có lịch sử xử lý.</p> : <ol className="space-y-3">
          {data.history.map(entry => <li key={entry.id} className="rounded border p-3">
            <p>{formatVietnamDateTime(entry.createdAt)} · {entry.source === 'ADMIN' ? entry.actorName : 'Thông báo IPN VNPay'}</p>
            <p>{entry.previousStatus} → {entry.newStatus}</p>
            <p className="whitespace-pre-wrap">{entry.note}</p>
            {entry.evidence && <div className="mt-2">
              <p className="font-medium">Bằng chứng đối soát</p>
              <p className="break-all whitespace-pre-wrap">{entry.evidence}</p>
            </div>}
          </li>)}
        </ol>}
      </div>
    </div>
  </section>
}
