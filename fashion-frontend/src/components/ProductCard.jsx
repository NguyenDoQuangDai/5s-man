import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { formatPrice } from '../lib/api'
import { getProductCover, preferVerifiedOriginal } from '../lib/catalogImages'

const PLACEHOLDER = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="100%" height="100%" fill="%23e2e8f0"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="%2394a3b8" font-family="Arial" font-size="28">Ảnh sản phẩm</text></svg>'

export default function ProductCard({ product, imageOverride, colorId }) {
  const detailUrl = `/product/${product.slug}${colorId ? `?${new URLSearchParams({ colorId })}` : ''}`
  const defaultImage = getProductCover(product)
  const matchedColor = product.colors?.find((color) => color.colorId === colorId)
  const matchedCover = matchedColor?.coverImage || product.coverImage
  const sources = [...new Set([preferVerifiedOriginal(imageOverride, matchedCover), imageOverride, defaultImage].filter(Boolean))]
  // Key the image state by both product and source so a new query cannot retain an old fallback.
  const sourceKey = JSON.stringify([product.id, ...sources])

  return (
    <article className="flex h-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
      <Link to={detailUrl} className="block">
        <div className="aspect-[4/5] overflow-hidden bg-slate-100">
          <ProductImage key={sourceKey} sources={sources} title={product.title} />
        </div>
      </Link>
      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <h3 className="line-clamp-2 text-base font-semibold leading-6 text-slate-900">
          <Link to={detailUrl} className="hover:underline">
            {product.title}
          </Link>
        </h3>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="text-lg font-semibold text-slate-950">{formatPrice(product.price)}</div>
          {typeof product.soldCount === 'number' && <span className="text-xs text-slate-600">{product.soldCount} đã bán</span>}
        </div>
        <div className="mt-auto pt-4">
          <Link to={detailUrl} className="store-button w-full">Xem chi tiết</Link>
        </div>
      </div>
    </article>
  )
}

export function ProductImage({ sources, title }) {
  const [index, setIndex] = useState(0)
  return <img src={sources[index] || PLACEHOLDER} alt={title} loading="lazy"
    className="h-full w-full object-cover"
    onError={() => setIndex(current => Math.min(current + 1, sources.length))} />
}
