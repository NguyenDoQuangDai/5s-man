import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import Layout from '../components/Layout'
import { apiRequest, formatPrice } from '../lib/api'
import { paymentAccess, paymentHeaders, redirectToPayment } from '../lib/payments'

export default function PaymentResult() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const query = params.toString()
  const txnRef = params.get('vnp_TxnRef') || params.get('txnRef') || ''
  const [payment, setPayment] = useState(null)
  const [error, setError] = useState('')
  const [returnWarning, setReturnWarning] = useState('')
  const [gatewayOutcome, setGatewayOutcome] = useState('')
  const [loading, setLoading] = useState(true)
  const [paying, setPaying] = useState(false)
  const [now, setNow] = useState(Date.now())
  const [polling, setPolling] = useState(true)
  const [redirectSeconds, setRedirectSeconds] = useState(5)
  const latestPayment = useRef(payment)
  latestPayment.current = payment
  const activeTxnRef = useRef(txnRef)
  const requestVersion = useRef(0)
  activeTxnRef.current = txnRef

  const goToOrderSuccess = useCallback(() => {
    const result = latestPayment.current
    if (!result?.orderId) return
    const order = {
      ...paymentAccess(txnRef).order,
      id: result.orderId, total: result.total, status: result.orderStatus,
      paymentMethod: 'VNPAY', paymentStatus: result.paymentStatus,
      paymentTxnRef: txnRef, paidAt: result.paidAt,
      paymentRequiresReview: result.requiresReview,
    }
    navigate(`/order-success?orderId=${encodeURIComponent(result.orderId)}&txnRef=${encodeURIComponent(txnRef)}`, {
      replace: true, state: { orderId: result.orderId, order },
    })
  }, [navigate, txnRef])

  useEffect(() => {
    if (!payment?.orderId || paying) return
    setRedirectSeconds(5)
    const countdown = window.setInterval(() => setRedirectSeconds(value => Math.max(0, value - 1)), 1000)
    const timer = window.setTimeout(goToOrderSuccess, 5000)
    return () => { window.clearInterval(countdown); window.clearTimeout(timer) }
  }, [payment?.orderId, goToOrderSuccess, paying])

  const reload = useCallback(async () => {
    const version = ++requestVersion.current
    const current = () => activeTxnRef.current === txnRef && requestVersion.current === version
    setError('')
    try {
      const result = await apiRequest(`/api/payments/vnpay/${encodeURIComponent(txnRef)}/status`, { headers: paymentHeaders(txnRef), cache: 'no-store' })
      if (!current()) return null
      setPayment(result)
      return result
    } catch (err) { if (current()) setError(err.message || 'Không tải được kết quả thanh toán.'); return null }
    finally { if (current()) setLoading(false) }
  }, [txnRef])

  useEffect(() => {
    let stopped = false, timer
    const started = Date.now()
    setPayment(null); setLoading(true); setPolling(true); setReturnWarning(''); setGatewayOutcome('')
    if (!txnRef) { setError('Thiếu mã giao dịch. Vui lòng mở kết quả từ đơn hàng.'); setLoading(false); setPolling(false); return }
    const tick = async () => {
      const result = await reload()
      if (stopped) return
      if (result?.paymentStatus === 'PENDING' && Date.now() - started < 60000) timer = window.setTimeout(tick, 3000)
      else setPolling(false)
    }
    tick()
    return () => { stopped = true; requestVersion.current++; window.clearTimeout(timer) }
  }, [txnRef, reload])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const returned = new URLSearchParams(query)
    if (!returned.has('vnp_SecureHash')) return
    const fields = {}
    for (const [key, value] of returned) {
      if (!key.startsWith('vnp_')) continue
      if (Object.hasOwn(fields, key)) { setReturnWarning('Dữ liệu trả về có tham số trùng. Chỉ sử dụng trạng thái đã lưu tại hệ thống.'); return }
      fields[key] = value
    }
    let stopped = false
    apiRequest('/api/payments/vnpay/verify-return', {
      method: 'POST', headers: paymentHeaders(txnRef), body: JSON.stringify(fields),
    }).then(data => { if (!stopped) setGatewayOutcome(data.gatewayOutcome) })
      .catch(() => { if (!stopped) setReturnWarning('Không xác minh được dữ liệu Return. Kết quả bên dưới được lấy từ hệ thống.') })
    return () => { stopped = true }
  }, [query, txnRef])

  const expired = payment?.expired || (payment?.expiresAt && now >= new Date(payment.expiresAt).getTime())
  const pending = payment?.paymentStatus === 'PENDING'
  const canPay = payment?.canPay && !expired && pending
  const seconds = payment?.expiresAt ? Math.max(0, Math.ceil((new Date(payment.expiresAt).getTime() - now) / 1000)) : 0
  let title = 'Đang tải kết quả thanh toán'
  if (payment?.paymentStatus === 'PAID') title = 'Thanh toán thành công'
  else if (payment?.paymentStatus === 'FAILED') title = payment.failureReason === 'CANCELLED' ? 'Đã hủy thanh toán' : 'Thanh toán không thành công'
  else if (pending) title = expired ? 'Đã hết thời gian thanh toán — đang chờ xác minh' : 'Đang chờ xác nhận thanh toán'
  else if (!loading) title = 'Chưa tải được kết quả thanh toán'

  const pay = async () => {
    setPaying(true); setError('')
    try { await redirectToPayment(txnRef, payment.orderId) }
    catch (err) { await reload(); setError(err.message); setPaying(false) }
  }

  return <Layout><section className="mx-auto max-w-2xl space-y-5 store-panel p-8">
    <div className="text-xs uppercase tracking-widest text-slate-500">VNPAY</div>
    <h1 className="text-2xl font-semibold" data-testid="payment-result-title">{title}</h1>
    {error ? <p role="alert" className="rounded-xl bg-rose-50 p-3 text-rose-700">{error}</p> : null}
    {returnWarning ? <p className="text-sm text-amber-700">{returnWarning}</p> : null}
    {payment ? <div className="space-y-3 text-sm text-slate-700">
      <p className="break-all">Mã đơn: <strong>{payment.orderId}</strong></p>
      <p className="break-all">Mã giao dịch: {payment.txnRef}</p>
      <p>Tổng đơn: <strong>{formatPrice(payment.total)}</strong></p>
      {payment.paymentStatus === 'PAID' ? <p>Cần thu khi giao: <strong>{formatPrice(0)}</strong></p> : null}
      {pending && payment.orderStatus !== 'cancelled' ? <p>Hệ thống chưa xác nhận kết quả cuối cùng. Đơn hàng và tồn kho vẫn được giữ.</p> : null}
      {pending && payment.orderStatus === 'cancelled' ? <p>Đơn đã hủy nhưng kết quả thanh toán chưa được xác minh. Vui lòng liên hệ cửa hàng để đối soát.</p> : null}
      {pending && gatewayOutcome === 'CANCELLED' ? <p>Bạn đã hủy tại cổng VNPAY; hệ thống đang chờ xác nhận kết quả.</p> : null}
      {pending && gatewayOutcome === 'FAILED' ? <p>Cổng VNPAY báo không thành công; hệ thống đang chờ xác nhận kết quả.</p> : null}
      {pending && gatewayOutcome === 'SUCCESS' ? <p>Cổng VNPAY báo thành công; hệ thống đang chờ xác nhận thanh toán.</p> : null}
      {pending && !expired ? <p>Thời gian còn lại: {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</p> : null}
      {payment.requiresReview ? <p className="text-amber-700">Giao dịch cần được cửa hàng đối soát. Vui lòng liên hệ và cung cấp mã đơn.</p> : null}
      {payment.orderStatus === 'cancelled' ? <p>Đơn hàng đã hủy. Hoàn tiền, nếu có, được xử lý riêng.</p> : null}
      {pending && !polling ? <p>Hệ thống đang chờ xác nhận kết quả thanh toán.</p> : null}
      <p>Tự động chuyển đến thông tin đơn hàng sau {redirectSeconds} giây.</p>
    </div> : null}
    <div className="flex flex-wrap gap-3">
      {canPay ? <button type="button" disabled={paying} onClick={pay} className="store-button">{paying ? 'Đang chuyển hướng...' : 'Tiếp tục thanh toán VNPAY'}</button> : null}
      <button type="button" onClick={goToOrderSuccess} disabled={!payment?.orderId || paying} className="rounded-full border px-5 py-3 disabled:opacity-50">Xem thông tin đơn hàng</button>
    </div>
  </section></Layout>
}
