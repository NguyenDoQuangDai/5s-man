import React, { useEffect, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import Layout from '../components/Layout'
import PaymentSummary from '../components/PaymentSummary'
import { apiRequest, formatPrice } from '../lib/api'
import { formatOrderDate, formatShippingFee, getStatusMeta } from '../lib/orderStatus'

export default function OrderDetail() {
  const { id } = useParams()
  const [order, setOrder] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [itemImages, setItemImages] = useState({})

  useEffect(() => {
    const load = async () => {
      setLoading(true)
      setError('')
      try {
        const data = await apiRequest(`/api/orders/${id}`)
        setOrder(data)

        if (data?.items && data.items.length > 0) {
          const imagesMap = {}

          // Lấy danh sách productId unique để tránh gọi trùng API
          const uniqueProductIds = [...new Set(data.items.map(it => it.productId))]

          // Chạy fetch song song tất cả các sản phẩm có trong đơn hàng
          const productPromises = uniqueProductIds.map(prodId =>
            apiRequest(`/api/products/${prodId}`).catch(() => null)
          )
          const productsData = await Promise.all(productPromises)

          // Tạo bản đồ sản phẩm theo ID để dễ tra cứu
          const productMap = {}
          uniqueProductIds.forEach((prodId, idx) => {
            if (productsData[idx]) productMap[prodId] = productsData[idx]
          })

          data.items.forEach(item => {
            const productDetail = productMap[item.productId]
            if (productDetail) {
              // Tìm màu khớp với thuộc tính color (tên màu) - không phân biệt hoa thường
              const matchedColor = productDetail.colors?.find(
                c => c.colorName?.toLowerCase() === item.color?.toLowerCase()
              )

              // Key định danh duy nhất dựa trên ID sản phẩm và Tên màu
              const key = `${item.productId}_${item.color}`

              // Lấy ảnh: Ưu tiên coverImage của màu -> ảnh đầu tiên của màu -> ảnh bìa sản phẩm
              imagesMap[key] = matchedColor?.coverImage || matchedColor?.images?.[0] || productDetail.coverImage || productDetail.generalImages?.[0] || ''
            }
          })
          setItemImages(imagesMap)
        }
      } catch (err) {
        setError(err.message || 'Không tải được chi tiết đơn hàng')
      } finally {
        setLoading(false)
      }
    }
    if (id) {
      load()
    }
  }, [id])

  const statusMeta = getStatusMeta(order?.status)
  const createdAt = order?.createdAt || order?.orderDate
  const updatedAt = order?.updatedAt

  return (
    <Layout>
      <section className="store-panel p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-xs uppercase tracking-[0.24em] text-slate-500">Mã đơn hàng</div>
            <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              #{id || order?.id}
            </h1>
            <p className="mt-2 text-xs text-slate-500">
              Ngày đặt: <span className="font-medium text-slate-700">{formatOrderDate(createdAt)}</span>
              {updatedAt && updatedAt !== createdAt ? (
                <> · Cập nhật: <span className="font-medium text-slate-700">{formatOrderDate(updatedAt)}</span></>
              ) : null}
            </p>
          </div>
          {statusMeta ? (
            <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ring-1 ${statusMeta.classes}`}>
              {statusMeta.label}
            </span>
          ) : null}
        </div>

        {error ? (
          <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
            {error}
          </div>
        ) : null}

        {loading ? (
          <div className="mt-8 text-center text-sm text-slate-500">Đang tải chi tiết đơn hàng...</div>
        ) : null}

        {!loading && !order && !error ? (
          <div className="mt-8 text-center text-sm text-slate-500">Không tìm thấy thông tin đơn hàng này.</div>
        ) : null}

        {order ? (
          /* ĐÃ ĐỔI: Chuyển cấu trúc layout 2 cột giống như bên OrderSuccess */
          <div className="mt-8 grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">

            {/* === CỘT TRÁI: DANH SÁCH SẢN PHẨM === */}
            <div className="space-y-4">
              <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Sản phẩm</div>

              {order.items?.map((item, idx) => {
                // Lấy ảnh đã được fetch và match ở useEffect bằng key định danh
                const itemImage = itemImages[`${item.productId}_${item.color}`]

                return (
                  <div key={idx} className="store-panel p-4">
                    <div className="flex gap-4">
                      {/* THAY THẾ KHỐI HIỂN THỊ ẢNH ĐÃ MATCH */}
                      <div className="h-20 w-20 flex-shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                        {itemImage ? (
                          <img
                            src={itemImage}
                            alt={item.title || item.productTitle || 'Sản phẩm'}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[10px] text-slate-400">Chưa có ảnh</div>
                        )}
                      </div>

                      <div className="flex flex-1 flex-col justify-between">
                        <div>
                          <h4 className="text-sm font-semibold text-slate-900">
                            {item.title || item.productTitle || 'Sản phẩm'}
                          </h4>
                          <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] text-slate-600">
                            {item.color ? (
                              <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5">
                                Màu: {item.color}
                              </span>
                            ) : null}
                            {item.sizeName || item.size ? (
                              <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5">
                                Size: {item.sizeName || item.size}
                              </span>
                            ) : null}
                          </div>
                        </div>
                        <div className="mt-2 text-xs text-slate-500">
                          Số lượng: <span className="font-semibold text-slate-800">{item.quantity}</span>
                        </div>
                      </div>

                      <div className="flex flex-col items-end justify-between">
                        <span className="text-xs text-slate-500">
                          {formatPrice(item.price || 0)}
                        </span>
                        <span className="text-sm font-semibold text-slate-900">
                          {formatPrice((item.price || 0) * (item.quantity || 0))}
                        </span>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* === CỘT PHẢI: THÔNG TIN GIAO HÀNG & TỔNG THANH TOÁN === */}
            <aside className="space-y-4">
              <PaymentSummary order={order} />

              {/* --- THÔNG TIN GIAO HÀNG (Style OrderSuccess) --- */}
              <div className="store-panel p-6">
                <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Giao nhận</div>
                <h2 className="mt-2 text-xl font-semibold text-slate-900">Thông tin nhận hàng</h2>
                <div className="mt-4 space-y-2 text-sm text-slate-600">
                  <div className="font-semibold text-slate-900">
                    {order.fullName || order.name || '-'}
                  </div>
                  <div>Điện thoại: <span className="font-medium text-slate-800">{order.phone || '-'}</span></div>
                  {order.email ? (
                    <div>Email: <span className="font-medium text-slate-800">{order.email}</span></div>
                  ) : null}
                  <div className="leading-relaxed">
                    Địa chỉ: <span className="font-medium text-slate-800">{order.deliveryFormattedAddress || order.addressLine || order.address || '-'}</span>
                    {!order.deliveryFormattedAddress && order.city ? `, ${order.city}` : ''}
                  </div>
                  {order.note ? (
                    <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs italic text-slate-500 border border-slate-100">
                      Ghi chú: {order.note}
                    </div>
                  ) : null}
                </div>
              </div>

              {/* --- TỔNG THANH TOÁN (Style OrderSuccess) --- */}
              <div className="store-panel p-6">
                <div className="flex items-center justify-between text-sm text-slate-600">
                  <span>Tạm tính</span>
                  <strong className="text-slate-900">{order.total == null ? 'Chưa có thông tin' : formatPrice(order.itemsSubtotal ?? order.total)}</strong>
                </div>
                <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
                  <span>Vận chuyển</span>
                  <span>{formatShippingFee(order.shippingFee)}</span>
                </div>
                <div className="mt-4 flex items-center justify-between text-base font-semibold text-slate-900">
                  <span>Tổng cộng</span>
                  <span>{order.total == null ? 'Chưa có thông tin' : formatPrice(order.total)}</span>
                </div>
              </div>

              <div className="pt-2">
                <Link
                  className="inline-flex w-full justify-center rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
                  to="/orders"
                >
                  Quay về Đơn hàng của tôi
                </Link>
                <Link
                  className="inline-flex w-full justify-center rounded-full border border-slate-200 bg-black text-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-700"
                  to="/"
                >
                  Tiếp tục mua sắm
                </Link>
              </div>

            </aside>
          </div>
        ) : null}
      </section>
    </Layout>
  )
}
