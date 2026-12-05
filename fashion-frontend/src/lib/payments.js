import { apiRequest } from './api'

const PREFIX = '5sman-vnpay:'
export function rememberPayment(data) {
  if (!data.orderId || !data.txnRef || !data.paymentAccessToken) throw new Error('Thiếu thông tin truy cập giao dịch.')
  sessionStorage.setItem(PREFIX + data.txnRef, JSON.stringify({ orderId: data.orderId, token: data.paymentAccessToken, order: data.order || null }))
}
export function paymentAccess(txnRef) {
  try { return JSON.parse(sessionStorage.getItem(PREFIX + txnRef) || 'null') || {} } catch { return {} }
}
export function paymentHeaders(txnRef) {
  const { token } = paymentAccess(txnRef)
  return token ? { 'X-Payment-Token': token } : {}
}
export async function redirectToPayment(txnRef, orderId) {
  const access = paymentAccess(txnRef)
  const data = await apiRequest('/api/payments/vnpay/create', {
    method: 'POST', headers: paymentHeaders(txnRef), body: JSON.stringify({ orderId: orderId || access.orderId }),
  })
  if (data.txnRef !== txnRef) throw new Error('Mã giao dịch trả về không khớp đơn đang thanh toán.')
  const target = new URL(data.paymentUrl)
  if (target.origin !== 'https://sandbox.vnpayment.vn' || target.pathname !== '/paymentv2/vpcpay.html') {
    throw new Error('Địa chỉ thanh toán không hợp lệ.')
  }
  window.location.assign(target.href)
}
export function paymentLabel(order) {
  if (order?.paymentStatus === 'PAID') return 'Đã thanh toán'
  if (order?.paymentStatus === 'FAILED') return 'Thanh toán không hoàn tất'
  return order?.paymentMethod === 'VNPAY' ? 'Chờ xác nhận thanh toán' : 'Chưa thu tiền COD'
}
