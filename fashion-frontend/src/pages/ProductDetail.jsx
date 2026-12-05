import React, { useEffect, useMemo, useState } from 'react'
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom'
import Layout from '../components/Layout'
import ProductSlider, { SLIDER_LIMIT } from '../components/ProductSlider'
import { apiGet, apiRequest, formatPrice } from '../lib/api'
import ProductReviews from '../components/ProductReviews'
import { addToCart, getCart } from '../lib/cart'
import { showToast } from '../lib/toastManager'
import { getUser } from '../lib/auth'
import { preferVerifiedOriginal } from '../lib/catalogImages'

function getColorGallery(color) {
  const images = color?.images || []
  const cover = color?.coverImage
  if (!cover || !images.length) return images
  // Keep the indexed thumbnail URL in the API, but render its verified original in the gallery.
  return images.map((image) => preferVerifiedOriginal(image, cover))
}

export default function ProductDetail(){
  const { slug } = useParams()
  const [searchParams] = useSearchParams()
  const matchedColorId = searchParams.get('colorId')
  const navigate = useNavigate()
  const [product, setProduct] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [selectedColorId, setSelectedColorId] = useState(null)
  const [selectedSizeId, setSelectedSizeId] = useState(null)
  const [mainImage, setMainImage] = useState('')
  const [similar, setSimilar] = useState([])
  const [outfit, setOutfit] = useState(null)
  const [quantity, setQuantity] = useState(1)
  useEffect(() => {
    if(!slug) return
    const controller = new AbortController()
    const { signal } = controller
    const viewerId = getUser()?.id
    setIsLoading(true)
    setLoadError(false)
    setProduct(null)
    setSimilar([])
    setOutfit(null)
    apiGet(`/api/products/${encodeURIComponent(slug)}`, { signal })
      .then((data) => {
        if (signal.aborted) return
        if (data === null) return
        if (!data?.id) throw new Error('Invalid product')
        setProduct(data)

        if (viewerId && viewerId === getUser()?.id) {
          apiRequest('/api/users/me/product-views', {
            method: 'POST', signal, body: JSON.stringify({ productId: data.id }),
          }).catch(() => {})
        }

        apiGet(`/api/products/${encodeURIComponent(data.id)}/similar?size=${SLIDER_LIMIT}`, { signal })
          .then((list) => {
            if (!signal.aborted) setSimilar(list.filter((p) => p.id !== data.id))
          })
          .catch(() => {
            if (!signal.aborted) setSimilar([])
          })
      })
      .catch(error => { if (!signal.aborted && error.status !== 404) setLoadError(true) })
      .finally(() => {
        if (!signal.aborted) setIsLoading(false)
      })
    return () => controller.abort()
  }, [slug, loadAttempt])

  useEffect(() => {
    if (!product) return
    const defaultColor = product.colors?.find((color) => color.colorId === matchedColorId)
      || product.colors?.find((color) => color.current) || product.colors?.[0] || null
    const defaultImage = defaultColor?.coverImage || getColorGallery(defaultColor)[0] || product.coverImage || product.generalImages?.[0] || ''
    setSelectedColorId(defaultColor?.colorId || null)
    setSelectedSizeId(defaultColor?.sizes?.find((size) => size.available)?.sizeId || defaultColor?.sizes?.[0]?.sizeId || null)
    setMainImage(defaultImage)
  }, [product, matchedColorId])

  const selectedColor = useMemo(() => {
    if (!product?.colors?.length) return null
    return product.colors.find((color) => color.colorId === selectedColorId) || product.colors[0]
  }, [product, selectedColorId])
  const outfitColorId = selectedColor?.colorId
  const outfitProductId = product?.id
  const outfitKey = JSON.stringify([outfitProductId, outfitColorId])
  const outfitItems = outfit?.key === outfitKey ? outfit.items : []
  const outfitCards = new Map(outfitItems.map(item => [item.product.id, item]))

  useEffect(() => {
    if (isLoading || !outfitProductId || !outfitColorId) return
    const controller = new AbortController()
    const { signal } = controller
    const query = new URLSearchParams({ colorId: outfitColorId })
    apiGet(`/api/products/${encodeURIComponent(outfitProductId)}/outfit-suggestions?${query}`, { signal })
      .then(items => {
        if (!signal.aborted) setOutfit({ key: outfitKey, items: Array.isArray(items) ? items : [] })
      })
      .catch(() => {
        if (!signal.aborted) setOutfit({ key: outfitKey, items: [] })
      })
    return () => controller.abort()
  }, [isLoading, outfitKey, outfitProductId, outfitColorId])

  const selectedSize = useMemo(() => {
    if (!selectedColor?.sizes?.length) return null
    return selectedColor.sizes.find((size) => size.sizeId === selectedSizeId) || selectedColor.sizes[0]
  }, [selectedColor, selectedSizeId])

  const uniqueColors = useMemo(() => {
    const colors = product?.colors || []
    const seen = new Set()
    return colors.filter((color) => {
      const key = color.colorId || color.colorName || ''
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })
  }, [product])

  const galleryImages = useMemo(() => {
    const colorImages = getColorGallery(selectedColor)
    const productGalleryImages = product?.generalImages || []
    const images = [...colorImages, ...productGalleryImages].filter(Boolean)
    if (images.length === 0 && selectedColor?.coverImage) {
      images.unshift(selectedColor.coverImage)
    }
    return Array.from(new Set(images))
  }, [product, selectedColor])

  useEffect(() => {
    if (!galleryImages.length) return
    if (!galleryImages.includes(mainImage)) {
      setMainImage(galleryImages[0])
    }
  }, [galleryImages, mainImage])

  const priceToShow = product?.price ?? 0
  const inventoryToShow = typeof selectedSize?.inventory === 'number' ? selectedSize.inventory : null
  const availableSizeCount = selectedColor?.sizes?.filter((size) => size.available || size.inventory > 0).length || 0

  const extractFeatures = (desc) => {
    if (!desc) return []
    return desc.split('x').map((s) => s.trim()).filter(Boolean).slice(0, 3)
  }

  const features = extractFeatures(product?.shortDescription)
  const hasExternalDescription = /^(yody|canifa|ivy|nem)-/.test(product?.id || '')
  const activeImage = mainImage || galleryImages[0] || product?.coverImage || product?.generalImages?.[0] || ''
  const purchaseDisabled = product?.purchasable === false || !selectedSize || !(selectedSize.inventory > 0)


  const addSelectedProduct = async (buyNow) => {
    if (!selectedSize) return showToast('Vui lòng chọn size', 'error')
    if (!(selectedSize.inventory > 0)) return showToast('Sản phẩm hết hàng', 'error')
    const stock = selectedSize.inventory
    if (quantity <= 0 || quantity > stock) return showToast('Số lượng không hợp lệ', 'error')

    try {
      const inCart = getCart().filter(item => item.productId === product.id &&
        item.colorId === selectedColor?.colorId && item.sizeId === selectedSize.sizeId)
        .reduce((total, item) => total + (item.quantity || 0), 0)
      const toAdd = Math.max(0, Math.min(quantity, stock - inCart))
      const limited = toAdd < quantity
      const limitMessage = 'Bạn đã có số lượng tối đa hiện có của loại sản phẩm này (' + stock + ' sản phẩm) trong giỏ hàng.'
      if (toAdd > 0) {
        await addToCart(product, toAdd, {
          colorId: selectedColor?.colorId,
          colorName: selectedColor?.colorName,
          colorCode: selectedColor?.colorCode,
          sizeId: selectedSize.sizeId,
          size: selectedSize.size,
          sizeName: selectedSize.size,
          image: activeImage,
        })
      }

      const message = limited ? limitMessage : 'Đã thêm ' + toAdd + ' sản phẩm vào giỏ hàng.'
      const tone = limited ? 'warning' : 'success'
      if (buyNow) {
        showToast(message, tone, 1500)
        setTimeout(() => navigate('/cart'), 1500)
      } else if (toAdd > 0) {
        showToast(message, tone, 3000, { label: 'Xem giỏ hàng →', onClick: () => navigate('/cart') })
        setQuantity(1)
      } else {
        showToast(message, tone)
      }
    } catch (error) {
      showToast(error?.message || 'Có lỗi xảy ra. Vui lòng thử lại', 'error')
    }
  }

  if(isLoading) return (
    <Layout>
      <div className="store-panel p-8 text-slate-600">Đang tải sản phẩm...</div>
    </Layout>
  )

  if (loadError) return (
    <Layout>
      <div className="store-panel p-6" role="alert">
        Không tải được sản phẩm.{' '}
        <button type="button" className="underline" onClick={() => setLoadAttempt(value => value + 1)}>Thử lại</button>
      </div>
    </Layout>
  )

  if(!product) return (
    <Layout>
      <div className="store-panel p-6 text-slate-600">Không tìm thấy sản phẩm.</div>
    </Layout>
  )

  return (
    <Layout>
      <section className="grid grid-cols-1 gap-8 lg:grid-cols-[1.15fr_0.85fr]">
        {/* CỘT BÊN TRÁI: ẢNH VÀ MÔ TẢ CHI TIẾT */}
        <div className="space-y-5">
          <div className="store-panel p-4 lg:p-5">
            <div className="aspect-[4/5] overflow-hidden rounded-xl bg-slate-100">
              <img src={activeImage} alt={product.title} className="h-full w-full object-cover" />
            </div>
            <div className="mt-4 grid grid-cols-4 gap-3 sm:grid-cols-6">
              {galleryImages.slice(0, 8).map((imageUrl) => (
                <button key={imageUrl} type="button" onClick={() => setMainImage(imageUrl)} className={`aspect-[4/5] overflow-hidden rounded-xl border ${imageUrl === mainImage ? 'border-slate-950 ring-2 ring-slate-950/10' : 'border-slate-200'}`}>
                  <img src={imageUrl} alt={product.title} className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-sm uppercase tracking-[0.24em] text-slate-500 mb-3">Mô tả sản phẩm</div>
            <div className="store-panel p-6 text-sm leading-7 text-slate-600">
              {hasExternalDescription && product.description ? (
                <div className="space-y-3">
                  {product.description.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((paragraph, index) =>
                    /^(Mô tả|Chi tiết sản phẩm|Chất liệu|Hướng dẫn sử dụng|Hướng dẫn bảo quản)$/i.test(paragraph.trim())
                      ? <h4 key={index} className="font-semibold text-slate-900">{paragraph}</h4>
                      : <p key={index} className="whitespace-pre-line">{paragraph}</p>
                  )}
                </div>
              ) : (() => {
                let text = product.description || '';

                text = text.replace(/Sắm ngay tại[\s\S]*$/i, '');

                text = text.replace(/^\s*\.\s*$/gm, '');

                text = text.replace(/(-\s*\d+\.)\s*\n\s*(\d+)/g, '$1$2');

                text = text.replace(
                  /(thiết kế|chất liệu|màu sắc|size|cách sử dụng|cách bảo quản)\s*:/gi,
                  '\n[HEADER]$1:'
                );

                text = text.replace(
                  /(THIẾT KẾ|CHẤT LIỆU|MÀU SẮC|SIZE|CÁCH SỬ DỤNG|CÁCH BẢO QUẢN)(?!\s*:)/g,
                  '\n[HEADER]$1:'
                );

                text = text.replace(/([A-ZÀ-Ỹ0-9][A-ZÀ-Ỹ0-9\s\-,–]{10,}[A-ZÀ-Ỹ0-9])\s+([A-ZÀ-Ỹ][a-zà-ỹ])/g, '$1\n$2');

                text = text.replace(/(\S)\s+(-\s+)/g, '$1\n$2');

                const rawLines = text.split('\n').map(l => l.trim()).filter(Boolean);

                let skipMode = false;
                let hasProductTitle = false;
                const elements = [];

                rawLines.forEach((line, index) => {
                  // XỬ LÝ CÁC DÒNG LÀ TIÊU ĐỀ
                  if (line.startsWith('[HEADER]')) {
                    const headerText = line.replace('[HEADER]', '').trim();
                    const upperHeader = headerText.toUpperCase();

                    // ẨN CÁC PHẦN KHÔNG MONG MUỐN (Màu sắc, Size)
                    if (upperHeader.startsWith('MÀU SẮC') || upperHeader.startsWith('SIZE')) {
                      skipMode = true; // Bật cờ bỏ qua mọi thứ bên dưới mục này
                      return;
                    } else {
                      skipMode = false; // Tắt cờ khi gặp tiêu đề hợp lệ khác (VD: Cách sử dụng)
                    }

                    let displayHeader = headerText;
                    let contentAfter = '';

                    // Tách tên tiêu đề và nội dung đi kèm (nếu bị dính)
                    if (headerText.includes(':')) {
                      const parts = headerText.split(':');
                      displayHeader = parts[0].trim();
                      contentAfter = parts.slice(1).join(':').trim();
                    } else {
                      const matchedKw = ['THIẾT KẾ', 'CHẤT LIỆU', 'CÁCH SỬ DỤNG', 'CÁCH BẢO QUẢN'].find(k => upperHeader.startsWith(k));
                      if (matchedKw) {
                        displayHeader = headerText.substring(0, matchedKw.length).trim();
                        contentAfter = headerText.substring(matchedKw.length).trim();
                        if (contentAfter.startsWith('-')) contentAfter = contentAfter.substring(1).trim();
                      }
                    }

                    elements.push(
                      <div key={`header-${index}`} className="mt-8 first:mt-0">
                        <h4 className="text-slate-900 font-bold text-base mb-3 uppercase tracking-wide border-b border-slate-100 pb-2">
                          {displayHeader}
                        </h4>
                        {contentAfter && (
                          <p className="text-slate-600 pl-1 mb-2">
                            {contentAfter}
                          </p>
                        )}
                      </div>
                    );
                    return;
                  }

                  // Nếu đang ở trong vùng Màu Sắc hoặc Size -> Bỏ qua dòng này (Không hiển thị)
                  if (skipMode) return;

                  // XỬ LÝ DÒNG TÊN SẢN PHẨM (Viết hoa toàn bộ)
                  const isAllUpperCase = line === line.toUpperCase() && line.length > 10 && /[A-Z]/.test(line);

                  if (isAllUpperCase || !hasProductTitle) {
                    hasProductTitle = true; // Đánh dấu đã xử lý xong tên sản phẩm
                    elements.push(
                      <h3 key={`title-${index}`} className="text-slate-900 font-bold text-base mt-2 mb-3 uppercase">
                        {line} {/* Đã bọc class uppercase để tự động in hoa kể cả khi chuỗi gốc viết thường */}
                      </h3>
                    );
                    return;
                  }


                  elements.push(<p key={`line-${index}`} className="text-slate-600 pl-1 mt-3">{line}</p>);

                });

                return elements.length > 0 ? elements : <p className="text-slate-500 italic">Đang cập nhật mô tả...</p>;
              })()}
            </div>
          </div>
        </div>

        {/* CỘT BÊN PHẢI: THÔNG TIN VÀ CÁC CHỨC NĂNG MUA HÀNG */}
        <div className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          <div className="store-panel p-6">

            <p className="text-sm text-slate-500">5S Man</p>
            <h1 className="mt-4 text-3xl font-semibold leading-tight text-slate-950 lg:text-4xl">{product.title}</h1>

            <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="text-sm text-slate-500">{product.purchasable === false ? 'Giá tham khảo' : 'Giá bán'}</div>
                <div className="text-3xl font-semibold text-slate-950">{formatPrice(priceToShow)}</div>
              </div>
              <div className="rounded-full bg-amber-50 px-4 py-2 text-sm font-medium text-amber-700 ring-1 ring-amber-100">Đã bán {product.soldCount || 0}</div>
            </div>

            <div className="mt-6 space-y-5 border-t border-slate-100 pt-6">
              <div>
                <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Màu sắc</div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {uniqueColors.map((color) => (
                    <button
                      type="button"
                      key={color.colorId || color.colorName}
                      className={color.colorId === selectedColorId ? 'option-chip active' : 'option-chip'}
                      onClick={() => {
                        setSelectedColorId(color.colorId)
                        setSelectedSizeId(color.sizes?.find((size) => size.available)?.sizeId || color.sizes?.[0]?.sizeId || null)
                        setMainImage(color.coverImage || color.images?.[0] || product.generalImages?.[0] || '')
                      }}
                    >
                      {color.colorName}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Size</div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {(selectedColor?.sizes || []).map((size) => (
                    <button
                      type="button"
                      key={size.sizeId || size.size}
                      className={size.sizeId === selectedSizeId ? 'option-chip active' : 'option-chip'}
                      onClick={() => setSelectedSizeId(size.sizeId)}
                      disabled={!size.available && size.inventory <= 0}
                      title={size.inventory > 0 ? `Tồn kho: ${size.inventory}` : 'Hết hàng'}
                    >
                      {size.size}
                    </button>
                  ))}
                </div>
                <div className="mt-3 flex items-center justify-between text-sm text-slate-500">
                  <span>{availableSizeCount} size khả dụng</span>
                  <span>{inventoryToShow !== null ? `Tồn kho: ${inventoryToShow}` : ''}</span>
                </div>
              </div>

              <div>
                <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Số lượng</div>
                <div className="mt-3 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setQuantity(Math.max(1, quantity - 1))}
                    disabled={quantity <= 1 || selectedSize?.inventory <= 0}
                    className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    −
                  </button>
                  <input
                    type="text"
                    value={quantity}
                    readOnly
                    className="h-10 w-16 rounded-lg border border-slate-200 bg-white text-center text-sm font-medium text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => setQuantity(Math.min(selectedSize?.inventory || 1, quantity + 1))}
                    disabled={quantity >= (selectedSize?.inventory || 1) || selectedSize?.inventory <= 0}
                    className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={() => addSelectedProduct(false)}
                  disabled={purchaseDisabled}
                  className="flex-1 rounded-xl bg-red-600 px-4 py-3 font-medium text-white transition hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Thêm vào giỏ hàng
                </button>
                <button
                  type="button"
                  onClick={() => addSelectedProduct(true)}
                  disabled={purchaseDisabled}
                  className="flex-1 rounded-xl border border-slate-300 px-4 py-3 font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Mua ngay
                </button>
              </div>

              {product.purchasable === false && (
                <p className="text-sm text-slate-600">Sản phẩm chỉ để tham khảo.</p>
              )}
              {features.length > 0 && (
                <div>
                  <div className="text-sm uppercase tracking-[0.24em] text-slate-500">Đặc điểm nổi bật</div>
                  <div className="mt-3 grid gap-2">
                    {features.map((feature, idx) => (
                      <div key={idx} className="rounded-xl bg-slate-50 p-3 text-sm leading-6 text-slate-700 ring-1 ring-slate-100 flex items-start gap-2.5">
                        <span className="text-emerald-600 font-bold">✓</span>
                        <span>{feature}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            </div>
          </div>
        </div>
      </section>

      <ProductReviews key={product.id} productId={product.id} />

      {(outfitItems.length > 0 || similar.length > 0) && (
        <section className="mt-12 space-y-4">
          <h2 className="text-sm uppercase tracking-[0.24em] text-slate-500">Gợi ý thêm</h2>
          {outfitItems.length > 0 && (
            <section className="space-y-4">
              <h3 className="text-2xl font-semibold text-slate-900">Sản phẩm phối cùng</h3>
              <ProductSlider key={outfitKey} products={outfitItems.map(item => item.product)}
                getCardProps={item => ({
                  colorId: outfitCards.get(item.id).colorId,
                  imageOverride: outfitCards.get(item.id).image
                })} />
            </section>
          )}
          {similar.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-end justify-between gap-4">
                <h3 className="text-2xl font-semibold text-slate-900">Sản phẩm tương tự</h3>
              </div>
              <ProductSlider key={product.id} products={similar} />
            </section>
          )}
        </section>
      )}
    </Layout>
  )
}
