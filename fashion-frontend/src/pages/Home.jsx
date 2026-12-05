import React, { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import Layout from '../components/Layout'
import ProductSlider, { SLIDER_LIMIT } from '../components/ProductSlider'
import ProductCard, { ProductImage } from '../components/ProductCard'
import { formatPrice, apiGet, apiRequest } from '../lib/api'
import { getUser } from '../lib/auth'
import { getProductCover } from '../lib/catalogImages'
import { useNavigate } from 'react-router-dom'

const categoryCards = [
  { title: 'Áo thun', description: 'Dễ mặc, dễ phối, hợp đi học và đi làm.' },
  { title: 'Áo polo', description: 'Lịch sự vừa đủ, phù hợp mọi dịp thường ngày.' },
  { title: 'Quần jeans', description: 'Form gọn, bền vải, giữ phom tốt.' },
  { title: 'Phụ kiện', description: 'Điểm nhấn nhỏ để hoàn thiện outfit.' },
]

export default function Home(){
  const [products, setProducts] = useState(null)
  const [catalogError, setCatalogError] = useState(false)
  const [catalogAttempt, setCatalogAttempt] = useState(0)
  const [owner, setOwner] = useState(() => getUser()?.id || null)
  const [recommendations, setRecommendations] = useState({ owner: null, items: null, error: false })

  useEffect(() => {
    const changed = () => setOwner(getUser()?.id || null)
    window.addEventListener('fashion-auth-changed', changed)
    window.addEventListener('storage', changed)
    return () => {
      window.removeEventListener('fashion-auth-changed', changed)
      window.removeEventListener('storage', changed)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setRecommendations({ owner, items: null, error: false })
    apiRequest('/api/recommendations?size=12', { signal: controller.signal })
      .then(items => {
        if (!controller.signal.aborted && (getUser()?.id || null) === owner) {
          if (!Array.isArray(items)) throw new Error('Invalid recommendations')
          setRecommendations({ owner, items, error: false })
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && (getUser()?.id || null) === owner) {
          setRecommendations({ owner, items: [], error: true })
        }
      })
    return () => controller.abort()
  }, [owner])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setCatalogError(false)
    apiGet('/api/products?page=0&size=45', { signal })
      .then(items => {
        if (!Array.isArray(items)) throw new Error('Invalid catalog')
        if (!signal.aborted) setProducts(items)
      })
      .catch(() => { if (!signal.aborted) setCatalogError(true) })
    return () => controller.abort()
  }, [catalogAttempt])

  const navigate = useNavigate();

  const sourceProducts = [...(products || [])].sort((a, b) => (b.soldCount || 0) - (a.soldCount || 0)).slice(0, SLIDER_LIMIT)
  const heroProduct = sourceProducts[0]
  const heroImage = getProductCover(heroProduct)
  const premiumProducts = [...(products || [])].sort((a, b) => (b.price || 0) - (a.price || 0)).slice(0, 12)

  const recommendationsLoading = recommendations.owner !== owner || recommendations.items === null
  const forYou = recommendationsLoading ? [] : recommendations.items

  return (
    <Layout>
      <section className="max-w-7xl mx-auto px-4">
          <div className="overflow-hidden rounded-xl bg-slate-950 text-white">
            <div className="grid gap-8 px-6 py-8 lg:grid-cols-[1.3fr_0.9fr] lg:px-10 lg:py-10">
              <div className="space-y-6">
                <div className="space-y-4">
                  <h1 className="max-w-2xl text-4xl font-semibold leading-tight tracking-tight lg:text-6xl">
                    Thời trang nam gọn gàng, dễ phối và rất dễ mặc mỗi ngày.
                  </h1>
                  <p className="max-w-xl text-base leading-7 text-slate-200 lg:text-lg">
                    Từ áo thun, polo đến quần jeans và phụ kiện, mọi thứ được chọn lọc để tạo nên outfit
                    cân đối, hiện đại và thoải mái trong nhịp sống hằng ngày.
                  </p>
                </div>
                <div className="flex flex-wrap gap-3">
                  {heroProduct && <a href="#ban-chay" className="store-button-accent">Xem sản phẩm nổi bật</a>}
                  <Link to="/search" className="store-button-secondary">
                    Khám phá bộ sưu tập
                  </Link>
                </div>
              </div>

              {heroProduct && <Link to={`/product/${heroProduct.slug}`} className="relative flex items-center justify-center group cursor-pointer">
                <div className="relative w-full max-w-md overflow-hidden rounded-xl border border-white/10 bg-white/8 p-4 transition group-hover:border-white/20 group-hover:bg-white/10">
                  <div className="aspect-[4/5] overflow-hidden rounded-xl bg-slate-800/70">
                    <ProductImage key={heroProduct.id} sources={heroImage ? [heroImage] : []} title={heroProduct.title} />
                  </div>
                  <div className="mt-4 flex items-start justify-between gap-4">
                    <div>
                      <div className="text-sm uppercase tracking-[0.24em] text-white/55">Sản phẩm nổi bật</div>
                      <h2 className="mt-2 text-2xl font-semibold text-white">{heroProduct?.title}</h2>
                      <p className="mt-2 text-sm leading-6 text-slate-300">{heroProduct?.shortDescription}</p>
                    </div>
                    <div className="rounded-xl bg-amber-400 px-4 py-3 text-right text-slate-950">
                      <div className="text-xs font-medium uppercase tracking-wide">Giá chỉ:</div>
                      <div className="text-lg font-semibold">{formatPrice(heroProduct?.price)}</div>
                    </div>
                  </div>
                </div>
              </Link>}
            </div>
          </div>
        </section>

        <section className="mx-auto mt-8 max-w-7xl px-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {categoryCards.map((item) => (
              <div key={item.title} className="store-panel p-5">
                <h3 className="mt-3 text-xl font-semibold text-slate-900">{item.title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">{item.description}</p>
              </div>
            ))}
          </div>
        </section>

        {(!recommendations.error || recommendationsLoading) && <section className="mx-auto mt-10 max-w-7xl px-4" aria-labelledby="for-you-heading" data-testid="for-you">
          <h2 id="for-you-heading" className="text-2xl font-semibold text-slate-900">Dành cho bạn</h2>
          <p className="mt-2 text-sm text-slate-600">
            {!owner ? 'Khám phá những sản phẩm được yêu thích.' : 'Gợi ý theo sở thích và những sản phẩm bạn quan tâm.'}
          </p>
          {recommendationsLoading ? <p className="mt-4 text-slate-500" role="status">Đang tải gợi ý…</p>
            : forYou.length ? <div className="mt-4 grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {forYou.map(product => <ProductCard key={product.id} product={product} />)}
            </div> : <p className="mt-4 text-slate-500">Chưa có sản phẩm phù hợp.</p>}
        </section>}

        {catalogError ? <div className="mx-auto mt-10 max-w-7xl px-4" role="alert">
          Không tải được danh mục sản phẩm.{' '}
          <button type="button" className="underline" onClick={() => setCatalogAttempt(value => value + 1)}>Thử lại</button>
        </div> : products === null ? <p className="mx-auto mt-10 max-w-7xl px-4" role="status">Đang tải sản phẩm…</p>
          : products.length === 0 && <p className="mx-auto mt-10 max-w-7xl px-4">Danh mục chưa có sản phẩm.</p>}

        {sourceProducts.length > 0 && <section id="ban-chay" className="mt-10 scroll-mt-28">
          <div className="max-w-7xl mx-auto px-4">
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Mua nhanh</div>
                <h2 className="mt-2 text-2xl font-semibold text-slate-900">Sản phẩm được bán chạy</h2>
              </div>
            </div>
          </div>
          <div className="mt-4 max-w-7xl mx-auto px-2">
            <ProductSlider products={sourceProducts} />
          </div>
        </section>}

        {premiumProducts.length > 0 && <section className="mt-12">
          <div className="max-w-7xl mx-auto px-4">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Bộ sưu tập</div>
                <h2 className="mt-2 text-2xl font-semibold text-slate-900">Sản phẩm cao cấp</h2>
              </div>
            </div>
          </div>
          <div className="mt-4 max-w-7xl mx-auto px-4">
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {premiumProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          </div>
        </section>}

        <section className="mx-auto mt-12 max-w-7xl px-4">
          <div className="rounded-xl bg-white p-6 ring-1 ring-slate-200 lg:flex lg:items-center lg:justify-between lg:p-8">
            <div className="max-w-2xl">
              <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Ưu đãi hôm nay</div>
              <h2 className="mt-3 text-2xl font-semibold text-slate-900">
                Đặt hàng nhanh, nhận tư vấn size và phối đồ trong một chạm.
              </h2>
              <p className="mt-3 text-sm leading-6 text-slate-600">
                Đừng bỏ lỡ cơ hội sở hữu những món đồ thời trang nam gọn gàng, dễ phối và rất dễ mặc mỗi ngày với ưu đãi đặc biệt hôm nay!
              </p>
            </div>
            <div className="mt-5 flex flex-wrap gap-3 lg:mt-0">
              <a
                href="https://zalo.me/0947228516"
                target="_blank"
                rel="noopener noreferrer"
                className="store-button"
              >
                <span>Nhận tư vấn qua Zalo</span>
                <img
                  src="/assets/zalo_icon.svg.png"
                  alt="Zalo Icon"
                  className="h-5 w-5 object-contain"
                />
              </a>
              <button onClick={() => navigate('/search')} className="rounded-full border border-slate-200 bg-slate-50 px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-100">
                Xem tất cả danh mục
              </button>
            </div>
          </div>
        </section>
    </Layout>
  )
}
