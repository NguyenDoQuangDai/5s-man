import { formatPrice } from './api'

const STATUS_META = {
  processing: { label: 'Đang xử lý', classes: 'bg-sky-50 text-sky-700 ring-sky-100' },
  shipping: { label: 'Đang giao', classes: 'bg-indigo-50 text-indigo-700 ring-indigo-100' },
  completed: { label: 'Hoàn tất', classes: 'bg-emerald-50 text-emerald-700 ring-emerald-100' },
  cancelled: { label: 'Đã hủy', classes: 'bg-rose-50 text-rose-700 ring-rose-100' },
}

export function getStatusMeta(status) {
  return STATUS_META[status] || { label: status || '-', classes: 'bg-slate-100 text-slate-600 ring-slate-200' }
}

export function formatShippingFee(fee) {
  if (fee == null) return 'Chưa có thông tin'
  return Number(fee) === 0 ? 'Miễn phí' : formatPrice(fee)
}

export function canSelectDeliveryStatus(order, status) {
  return order.paymentMethod !== 'VNPAY' || order.paymentStatus === 'PAID' ||
    (status !== 'shipping' && status !== 'completed')
}

const vietnamDateTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

export function formatVietnamDateTime(value) {
  const date = new Date(value || '')
  return Number.isNaN(date.getTime()) ? '—' : vietnamDateTime.format(date).replace(',', '')
}

export function formatOrderDate(value) {
  if (!value) return ''
  try {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return value
    return new Intl.DateTimeFormat('vi-VN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date)
  } catch {
    return value
  }
}
