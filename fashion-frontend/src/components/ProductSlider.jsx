import React, { useRef } from 'react'
import ProductCard from './ProductCard'

export const SLIDER_LIMIT = 24

export default function ProductSlider({ products, getCardProps }) {
  const track = useRef(null)
  const slides = products.slice(0, SLIDER_LIMIT)
  if (!slides.length) return null

  const scroll = direction => {
    const element = track.current
    const last = element.scrollWidth - element.clientWidth
    if (last <= 1) return
    const gap = Number.parseFloat(getComputedStyle(element).columnGap) || 0
    let left = element.scrollLeft + direction * (element.clientWidth + gap)
    if (direction < 0 && element.scrollLeft <= 1) left = last
    if (direction > 0 && element.scrollLeft >= last - 1) left = 0
    element.scrollTo({ left })
  }

  return (
    <div className="product-slider" data-count={slides.length}>
      {slides.length > 1 && <div className="product-slider-controls">
        <button type="button" className="store-button-secondary" onClick={() => scroll(-1)} aria-label="Trang sản phẩm trước">←</button>
        <button type="button" className="store-button-secondary" onClick={() => scroll(1)} aria-label="Trang sản phẩm tiếp theo">→</button>
      </div>}
      <div ref={track} className="product-slider-track" tabIndex={0} role="region" aria-label="Danh sách sản phẩm cuộn ngang">
        {slides.map(product => (
          <div key={product.id} className="product-slider-item">
            <ProductCard product={product} {...getCardProps?.(product)} />
          </div>
        ))}
      </div>
    </div>
  )
}
