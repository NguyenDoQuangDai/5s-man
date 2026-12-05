import React from 'react'
import { Link } from 'react-router-dom'
import { formatPrice } from '../lib/api'

export default function CartItems({ items, loading, unavailable, disabled, onChangeQuantity, onRemove }) {
  return (
    <section className="space-y-4">
      {loading ? (
        <div className="store-panel p-6 text-sm text-slate-500" role="status">
          Đang tải giỏ hàng...
        </div>
      ) : null}

      {!loading && !unavailable && items.length === 0 ? (
        <div className="store-panel p-6 text-center">
          <div className="text-lg font-semibold text-slate-900">Giỏ hàng đang trống</div>
          <p className="mt-2 text-sm text-slate-600">Hãy chọn sản phẩm yêu thích để tiếp tục.</p>
          <Link className="store-button mt-4" to="/search">
            Khám phá sản phẩm
          </Link>
        </div>
      ) : null}

      {items.map((it) => (
        <div key={it.variantKey || it.productId} className="store-panel p-4">
          <div className="flex flex-wrap gap-4">
            <div className="h-24 w-24 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
              {it.image ? (
                <img src={it.image} alt={it.title} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-xs text-slate-400">Chưa có ảnh</div>
              )}
            </div>
            <div className="min-w-[180px] flex-1">
              <div className="text-base font-semibold text-slate-900">{it.title || 'Sản phẩm'}</div>
              <div className="mt-2 flex flex-wrap gap-2 text-xs text-slate-600">
                {it.colorName ? (
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1">Màu: {it.colorName}</span>
                ) : null}
                {it.sizeName || it.size ? (
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1">Size: {it.sizeName || it.size}</span>
                ) : null}
              </div>
              <div className="mt-3 text-sm text-slate-600">Đơn giá: {formatPrice(it.price || 0)}</div>
            </div>
            <div className="flex flex-col items-end gap-3">
              <div className="flex items-center gap-2">
                <input
                  className="h-10 w-20 rounded-lg border border-slate-200 bg-white text-center text-sm font-medium text-slate-700"
                  type="number"
                    aria-label={`Số lượng ${it.title || 'sản phẩm'}`}
                  disabled={disabled}
                  min={1}
                  value={it.quantity}
                  onChange={(e) => onChangeQuantity(it.productId, it.variantKey, e.target.value)}
                />
                <button
                  className="text-sm font-semibold text-rose-600"
                  disabled={disabled}
                  onClick={() => onRemove(it.productId, it.variantKey)}
                >
                  Xóa
                </button>
              </div>
              <div className="text-sm font-semibold text-slate-900">
                Tạm tính: {formatPrice((it.price || 0) * (it.quantity || 0))}
              </div>
            </div>
          </div>
        </div>
      ))}
    </section>
  )
}
