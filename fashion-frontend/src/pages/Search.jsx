import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Layout from '../components/Layout'
import ProductCard from '../components/ProductCard'
import { apiGet } from '../lib/api'
import ImageSearchModal from '../components/search/ImageSearchModal'
import useImageSearch from '../hooks/useImageSearch'
import { OUTFIT_IMAGE_MODEL, OUTFIT_SOURCE_LABELS } from '../lib/imageSearch'
import { storefrontProductTypeLabel } from '../lib/productTypeLabels'
import { useSearchField, useSearchSession } from '../hooks/SearchSession'
import useSearchResults, { SEARCH_PAGE_SIZE } from '../hooks/useSearchResults'
import { normalizeText } from '../lib/searchText'
import SearchFilters from '../components/search/SearchFilters'

const DEFAULT_FILTERS = {
  price: 'Tất cả', gender: 'Tất cả', category: 'Tất cả', selectedTypes: [], typeSearch: '',
}

export default function Search() {
  const imageSearch = useImageSearch()
  const [imageModalOpen, setImageModalOpen] = useState(false)
  const [typesError, setTypesError] = useState(false)
  const [typesAttempt, setTypesAttempt] = useState(0)
  const isImageMode = imageSearch.active !== null
  const isOutfitImage = imageSearch.active?.model === OUTFIT_IMAGE_MODEL
  const defaultOrderLabel = isOutfitImage ? 'Phối phù hợp nhất' : isImageMode ? 'Tương tự nhất' : 'Sắp xếp giá'
  const imageItems = useMemo(() => new Map(imageSearch.active?.items.map(item =>
    [item.product.id, item]) || []), [imageSearch.active])
  const [sortMode, setSortMode] = useSearchField('sortMode')

  const [searchInput, setSearchInput] = useSearchField('searchInput')
  const [activeSearch, setActiveSearch] = useSearchField('activeSearch')

  const [price, setPrice] = useSearchField('price')
  const [gender, setGender] = useSearchField('gender')
  const [category, setCategory] = useSearchField('category')

  const [typeSearch, setTypeSearch] = useSearchField('typeSearch')
  const [selectedTypes, setSelectedTypes] = useSearchField('selectedTypes')
  const imageSummary = useRef(null)
  const showNewImageSummary = useRef(false)
  const { scrollY, setState, state: { imageDisplay, searchTypeOptions } } = useSearchSession()

  const criteria = {
    q: activeSearch.trim() || undefined,
    price: price === 'Tất cả' ? undefined : price,
    gender: gender === 'Tất cả' || gender === imageSearch.active?.requestedGender ? undefined : gender,
    category: category === 'Tất cả' ? undefined : category,
    types: selectedTypes,
    sort: sortMode === 'none' ? undefined : sortMode,
  }
  const hasConditions = Boolean(criteria.q || criteria.price || criteria.gender || criteria.category || criteria.types.length)
  const hasSearch = hasConditions || isImageMode
  const request = isImageMode
    ? ((hasConditions || criteria.sort) && imageItems.size > 0 && {
        criteria, ids: Array.from(imageItems.keys()), image: imageSearch.active.previewUrl,
      })
    : (hasConditions && { criteria })
  const requestKey = request ? JSON.stringify(request) : null
  const results = useSearchResults(requestKey)
  const imageViewKey = isImageMode ? requestKey ?? imageSearch.active.previewUrl : null
  const imageDisplayCount = imageDisplay?.key === imageViewKey ? imageDisplay.count : SEARCH_PAGE_SIZE

  useEffect(() => {
    if (searchInput === activeSearch) return

    const timeout = setTimeout(() => {
      setState(previous => ({
        ...previous,
        activeSearch: searchInput,
      }))
    }, 500)

    return () => clearTimeout(timeout)
  }, [searchInput, activeSearch, setState])

  useLayoutEffect(() => {
    const savedY = scrollY.current
    window.scrollTo(0, savedY)
    const frame = requestAnimationFrame(() => window.scrollTo(0, savedY))
    return () => {
      cancelAnimationFrame(frame)
      scrollY.current = window.scrollY
    }
  }, [scrollY])

  useEffect(() => {
    setState(previous => {
      if ((previous.imageDisplay?.key ?? null) === imageViewKey) return previous
      return { ...previous, imageDisplay: imageViewKey ? { key: imageViewKey, count: SEARCH_PAGE_SIZE } : null }
    })
  }, [imageViewKey, setState])

  useEffect(() => {
    if (imageModalOpen || !showNewImageSummary.current) return
    showNewImageSummary.current = false
    if (!window.matchMedia('(max-width: 639px)').matches) return
    const frame = requestAnimationFrame(() => {
      const summary = imageSummary.current
      const header = summary?.closest('main')?.parentElement.querySelector('header')
      if (summary && header) {
        window.scrollBy(0, summary.getBoundingClientRect().top - header.offsetHeight - 12)
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [imageModalOpen])

  const clearFilters = () => {
    setState(previous => ({ ...previous, ...DEFAULT_FILTERS }))
  }

  const closeImageModal = () => { imageSearch.cancel(); setImageModalOpen(false) }
  const submitImage = async (file, mode, options) => {
    const result = await imageSearch.search(file, mode, options)
    if (!result) return
    const requestedGender = mode === 'outfit' ? options?.gender : undefined
    setState(previous => ({
      ...previous, ...DEFAULT_FILTERS,
      gender: requestedGender ?? DEFAULT_FILTERS.gender,
      imageActive: { ...result, requestedGender },
      searchInput: '', activeSearch: '', sortMode: 'none',
    }))
    showNewImageSummary.current = true
    setImageModalOpen(false)
  }

  useEffect(() => {
    if (searchTypeOptions !== null) return
    const controller = new AbortController()
    const { signal } = controller
    apiGet('/api/search/options', { signal }).then(options => {
      if (!Array.isArray(options)) throw new Error('Invalid product types')
      if (!signal.aborted) setState(previous => ({ ...previous, searchTypeOptions: options }))
    }).catch(() => {
      if (!signal.aborted) setTypesError(true)
    })
    return () => controller.abort()
  }, [searchTypeOptions, typesAttempt, setState])

  const handleCategoryChange = (val) => {
    setCategory(val)
    if (val !== 'Tất cả') {
      setSelectedTypes(current => current.filter(code =>
        searchTypeOptions?.some(option => option.code === code && option.categoryCode === val)))
    }
  }

  const availableTypes = useMemo(() => {
    const query = normalizeText(typeSearch).trim()
    return searchTypeOptions?.filter(option => category === 'Tất cả' || option.categoryCode === category)
      .map(({ code }) => ({ code, label: storefrontProductTypeLabel(code) }))
      .filter(({ label }) => normalizeText(label).includes(query))
      .sort((a, b) => a.label.localeCompare(b.label, 'vi')) ?? null
  }, [searchTypeOptions, category, typeSearch])

  const toggleType = (code) => {
    setSelectedTypes(prev =>
      prev.includes(code)
        ? prev.filter(type => type !== code)
        : [...prev, code].sort()
    )
  }

  const products = isImageMode
    ? (request ? (results.items ?? []).map(id => imageItems.get(id)).filter(Boolean) : Array.from(imageItems.values()))
        .map(item => item.product)
    : results.items ?? []
  const displayedProducts = products.slice(0, isImageMode ? imageDisplayCount : results.visibleCount)

  const showMoreImageResults = () => setState(previous => {
    const display = previous.imageDisplay
    if (display?.key !== imageViewKey || display.count >= products.length) return previous
    return { ...previous, imageDisplay: {
      ...display, count: Math.min(display.count + SEARCH_PAGE_SIZE, products.length),
    } }
  })

  const toggleSortMode = () => {
    setSortMode(prev => prev === 'none' ? 'desc' : prev === 'desc' ? 'asc' : 'none')
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') setActiveSearch(searchInput)
  }

  return (
    <Layout>
      {/* HEADER BANNER */}
      <section className="rounded-xl bg-gradient-to-br from-slate-950 via-slate-900 to-black-900 p-6 text-white lg:p-10">
        <div className="max-w-3xl space-y-4">
          <div className="inline-flex rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xs uppercase tracking-[0.24em] text-white/80">Tìm kiếm sản phẩm</div>
          <h1 className="text-3xl font-semibold leading-tight lg:text-5xl">
            <span className="whitespace-normal sm:whitespace-nowrap">Tìm đúng sản phẩm, đúng mẫu mã,</span>
            {" "}
            <span className="whitespace-normal sm:whitespace-nowrap">đúng phong cách.</span>
          </h1>
          <p className="max-w-2xl text-sm leading-6 text-slate-200 lg:text-base">
            Sử dụng bộ lọc thông minh hoặc nhập từ khóa để tìm ngay trang phục bạn yêu thích.
          </p>
        </div>
      </section>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[320px_minmax(0,1fr)]">

        <SearchFilters price={price} gender={gender} category={category} typeSearch={typeSearch}
          selectedTypes={selectedTypes} availableTypes={availableTypes} showClear={hasSearch || Boolean(typeSearch)}
          onClear={clearFilters} onPrice={setPrice} onGender={setGender}
          onCategory={handleCategoryChange} onTypeSearch={setTypeSearch} onToggleType={toggleType}
          onRetryTypes={typesError ? () => { setTypesError(false); setTypesAttempt(value => value + 1) } : null} />

        {/* CONTENT KẾT QUẢ */}
        <section className="min-w-0 space-y-6">

          {/* Thanh Search*/}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative basis-full min-w-0 sm:flex-1 sm:basis-0">
            <svg className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input
              className="w-full min-w-0 store-panel py-4 pl-12 pr-4 text-base focus:border-black-500 focus:outline-none focus:ring-1 focus:ring-black-500 transition-all"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={isImageMode ? 'Tìm trong kết quả ảnh...' : 'Nhập tên sản phẩm để tìm kiếm...'}
            />
            </div>
            <button type="button" onClick={() => setImageModalOpen(true)}
              className="flex flex-1 items-center justify-center gap-2 whitespace-nowrap store-panel px-4 py-4 text-sm font-semibold hover:bg-slate-50 sm:flex-none">
              <svg aria-hidden="true" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 6h4l2-3h4l2 3h4v14H4V6z" />
                <circle cx="12" cy="12" r="3" strokeWidth={1.8} />
              </svg>
              Tìm bằng ảnh
            </button>
            <button
              onClick={toggleSortMode}
              className={`flex-shrink-0 rounded-xl border px-4 py-4  transition ${
                sortMode === 'none'
                  ? 'border-slate-200 bg-white text-slate-400 hover:border-slate-300'
                  : 'border-black-500 bg-black-50 text-black-600 hover:bg-black-100'
              }`}
              aria-label={sortMode === 'none' ? defaultOrderLabel : sortMode === 'desc' ? 'Giá cao → thấp' : 'Giá thấp → cao'}
              title={sortMode === 'none' ? defaultOrderLabel : sortMode === 'desc' ? 'Giá cao → thấp' : 'Giá thấp → cao'}
            >
              {sortMode === 'none' && (
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
                </svg>
              )}
              {sortMode === 'desc' && (
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v14m0 0l7-7m-7 7l-7-7" />
                </svg>
              )}
              {sortMode === 'asc' && (
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19V5m0 0L5 12m7-7l7 7" />
                </svg>
              )}
            </button>
          </div>

          {isImageMode && (
            <div ref={imageSummary} className="flex items-center gap-4">
              <div className="relative inline-block shrink-0">
                <img src={imageSearch.active.previewUrl} alt="Ảnh tìm kiếm" className="h-20 w-20 rounded-xl border border-slate-200 object-contain" />
                <button type="button" aria-label="Bỏ ảnh tìm kiếm" onClick={imageSearch.clear}
                  className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-lg">×</button>
              </div>
              {isOutfitImage && <p className="text-sm font-medium">
                Phối cùng {OUTFIT_SOURCE_LABELS[imageSearch.active.sourceTypes[0]].toLowerCase()}
                <span className="mt-1 block font-normal">
                  {imageSearch.active.targetTypes.map(storefrontProductTypeLabel).join(', ')}
                </span>
              </p>}
              {imageSearch.error && !imageModalOpen && <p role="alert">{imageSearch.error}</p>}

            </div>
          )}

          {/* Kết quả */}
          {imageSearch.error ? (
            <div className="store-panel p-5">
              {!imageModalOpen && <p role="alert">{imageSearch.error}</p>}
              <button type="button" className="underline" onClick={() => setImageModalOpen(true)}>Tìm lại bằng ảnh</button>
            </div>
          ) : results.error && !results.items ? (
            <div className="store-panel p-5" role="alert">
              Không tải được kết quả tìm kiếm.{' '}
              <button type="button" className="underline" onClick={results.retry}>Thử lại</button>
            </div>
          ) : results.pending && !results.items ? (
            <p role="status">Đang tải sản phẩm…</p>
          ) : !hasSearch ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 py-20 text-center">
              <svg className="h-16 w-16 text-slate-300 mb-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 002-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
              </svg>
              <h3 className="text-lg font-medium text-slate-700">Chưa có kết quả hiển thị</h3>
              <p className="mt-1 text-sm text-slate-500 max-w-sm">Hãy nhập nội dung vào ô tìm kiếm bên trên hoặc chọn các bộ lọc bên trái để tìm ngay sản phẩm bạn cần.</p>
            </div>
          ) : (
            <>
              {isImageMode && (
                <h2 className="border-b border-slate-200 pb-4 text-lg font-semibold text-slate-900">
                  {isOutfitImage
                    ? `Tìm thấy ${products.length} sản phẩm phối cùng`
                    : `Tìm thấy ${products.length} sản phẩm tương tự về hình dạng và/hoặc màu sắc`}
                </h2>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {displayedProducts.map(p => {
                  const image = imageItems.get(p.id)?.matchedImage
                  return <ProductCard key={p.id} product={p} imageOverride={image?.url} colorId={image?.colorId} />
                })}
              </div>

              {displayedProducts.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
                  <p className="text-slate-600">Không có sản phẩm phù hợp với điều kiện hiện tại.</p>
                  <div className="mt-4 flex flex-wrap justify-center gap-4">
                    <button type="button" onClick={clearFilters} className="text-sm font-medium text-blue-600 hover:underline">Xóa bộ lọc</button>
                    {criteria.q && <button type="button" onClick={() => { setSearchInput(''); setActiveSearch('') }}
                      className="text-sm font-medium text-blue-600 hover:underline">Xóa từ khóa</button>}
                  </div>
                </div>
              )}

              {(isImageMode ? imageDisplayCount < products.length : results.hasMore) && (
                <div className="flex justify-center mt-8">
                  <button
                    className="store-button"
                    disabled={results.pending}
                    onClick={isImageMode ? showMoreImageResults
                      : results.error ? results.retry : results.loadMore}
                  >
                    {results.error ? 'Thử tải thêm' : results.pending ? 'Đang tải…' : 'Xem thêm sản phẩm'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {imageModalOpen && <ImageSearchModal onClose={closeImageModal} onSearch={submitImage}
        onResetError={imageSearch.resetError} pending={imageSearch.pending} error={imageSearch.error} />}
    </Layout>
  )
}
