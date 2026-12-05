import React, { useEffect, useRef, useState } from 'react'
import { fetchOutfitOptions, OUTFIT_SOURCE_LABELS, validateSearchImage } from '../../lib/imageSearch'
import { productTypeLabel } from '../../lib/productTypeLabels'
import { genderOptions } from '../../lib/searchProducts'

const imageButtonClass = 'rounded-xl border border-slate-300 px-3 py-2 font-medium disabled:opacity-50 sm:px-4'
const TABS = [['similar', 'Tìm sản phẩm tương tự'], ['outfit', 'Tìm sản phẩm phối cùng']]
const TARGET_GROUPS = [['BOTTOM', 'Đồ mặc dưới'], ['TOP', 'Áo'], ['OUTERWEAR', 'Áo khoác']]

function targetsFor(options, source) {
  if (!source || !options) return []
  const upper = source === 'TOP' || source === 'OUTERWEAR'
  return options.filter(option => upper === (option.role === 'BOTTOM'))
}

export default function ImageSearchModal({ onClose, onSearch, onResetError, pending, error }) {
  const dialog = useRef(null)
  const input = useRef(null)
  const selection = useRef(0)
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState('')
  const [validationError, setValidationError] = useState('')
  const [validating, setValidating] = useState(false)
  const [mode, setMode] = useState('similar')
  const [sourceType, setSourceType] = useState('')
  const [targetTypes, setTargetTypes] = useState([])
  const [targetGender, setTargetGender] = useState('Tất cả')
  const [options, setOptions] = useState(null)
  const [optionsError, setOptionsError] = useState('')
  const [optionsRetry, setOptionsRetry] = useState(0)
  const isOutfit = mode === 'outfit'
  const availableTargets = targetsFor(options, sourceType)
  const allSelected = availableTargets.length > 0 && targetTypes.length === availableTargets.length

  useEffect(() => {
    dialog.current.showModal()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { selection.current += 1; document.body.style.overflow = previousOverflow }
  }, [])
  useEffect(() => {
    if (!file) { setPreview(''); return undefined }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  useEffect(() => {
    if (!isOutfit || options) return undefined
    const controller = new AbortController()
    setOptionsError('')
    fetchOutfitOptions(controller.signal).then(result => {
      if (!controller.signal.aborted) setOptions(result)
    }).catch(failure => {
      if (!controller.signal.aborted) setOptionsError(failure.message || 'Không thể tải loại sản phẩm phối cùng.')
    })
    return () => controller.abort()
  }, [isOutfit, options, optionsRetry])

  const switchTab = next => {
    setMode(next)
    onResetError()
  }
  const selectSource = next => {
    setSourceType(next)
    const allowed = new Set(targetsFor(options, next).map(option => option.code))
    setTargetTypes(current => current.filter(code => allowed.has(code)))
    onResetError()
  }
  const toggleTarget = code => {
    setTargetTypes(current => current.includes(code) ? current.filter(item => item !== code) : [...current, code])
    onResetError()
  }

  const photo = useRef(null)
  const drag = useRef(null)
  const [box, setBox] = useState(null)

  const point = event => {
    const rect = photo.current.getBoundingClientRect()
    const clamp = value => Math.max(0, Math.min(1, value))
    return [clamp((event.clientX - rect.left) / rect.width), clamp((event.clientY - rect.top) / rect.height)]
  }
  const startDrag = event => {
    if (pending || validating || !event.isPrimary) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const [x, y] = point(event)
    const action = event.target.dataset.action
    drag.current = { x, y, box, action }
  }
  const moveDrag = event => {
    const initial = drag.current
    if (!initial || !event.isPrimary) return
    const [x, y] = point(event)
    const old = initial.box
    if (initial.action === 'move') {
      setBox({ ...old, x: Math.max(0, Math.min(1 - old.w, old.x + x - initial.x)),
        y: Math.max(0, Math.min(1 - old.h, old.y + y - initial.y)) })
    } else {
      const left = initial.action === 'resize' ? old.x : initial.x
      const top = initial.action === 'resize' ? old.y : initial.y
      setBox({ x: Math.min(left, x), y: Math.min(top, y), w: Math.abs(x - left), h: Math.abs(y - top) })
    }
  }
  const submit = async () => {
    const outfitOptions = isOutfit
      ? { sourceType, targetTypes, gender: targetGender === 'Tất cả' ? undefined : targetGender }
      : undefined
    if (!box) return onSearch(file, mode, outfitOptions)
    const current = selection.current
    setValidating(true)
    try {
      const img = photo.current
      const canvas = document.createElement('canvas')
      const width = box.w * img.naturalWidth, height = box.h * img.naturalHeight
      if (width < 1 || height < 1) throw new Error('Hãy khoanh vùng lớn hơn.')
      const scale = Math.min(1, 2048 / Math.max(width, height))
      canvas.width = Math.max(1, Math.round(width * scale))
      canvas.height = Math.max(1, Math.round(height * scale))
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, box.x * img.naturalWidth, box.y * img.naturalHeight, width, height, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9))
      if (!blob) throw new Error('Không thể đọc vùng ảnh đã chọn.')
      if (current === selection.current) {
        await onSearch(new File([blob], 'vung-da-chon.jpg', { type: blob.type }), mode, outfitOptions)
      }
    } catch (failure) {
      if (current === selection.current) setValidationError(failure.message)
    } finally {
      if (current === selection.current) setValidating(false)
    }
  }

  const select = async (candidate) => {
    const current = ++selection.current
    onResetError()
    setValidationError('')
    setBox(null)
    setFile(null)
    setValidating(true)
    try {
      await validateSearchImage(candidate)
      if (current === selection.current) setFile(candidate)
    } catch (failure) {
      if (current === selection.current) setValidationError(failure.message)
    } finally {
      if (current === selection.current) setValidating(false)
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="image-search-title" onCancel={(event) => { event.preventDefault(); onClose() }}
      className="m-auto w-[calc(100%_-_2rem)] max-w-3xl max-h-[94dvh] flex-col overflow-hidden rounded-xl bg-white p-3 sm:p-6 text-slate-900 backdrop:bg-slate-950/60 open:flex">
      <div className="flex shrink-0 items-center justify-between gap-4">
        <h2 id="image-search-title" className="text-xl font-semibold">Tìm bằng ảnh</h2>
        <button type="button" onClick={onClose} aria-label="Đóng tìm bằng ảnh" className="rounded-lg px-3 py-2 text-2xl">x</button>
      </div>

      <div role="tablist" aria-label="Chức năng tìm bằng ảnh" className="mt-3 grid shrink-0 grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
        {TABS.map(([value, label], index) => (
          <button key={value} id={`image-search-tab-${value}`} type="button" role="tab" aria-selected={mode === value}
            aria-controls="image-search-panel" tabIndex={mode === value ? 0 : -1}
            disabled={Boolean(pending) || validating}
            onClick={() => switchTab(value)}
            onKeyDown={event => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
              event.preventDefault()
              const target = TABS[event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - index][0]
              switchTab(target)
              dialog.current.querySelector(`#image-search-tab-${target}`)?.focus()
            }}
            className={`min-w-0 rounded-lg px-2 py-2.5 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-slate-700 ${mode === value ? 'bg-white text-slate-950 ' : 'text-slate-600 hover:text-slate-950'}`}>
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="image-search-panel" aria-labelledby={`image-search-tab-${mode}`} className="mt-4 flex min-h-0 flex-col">
        <div role="region" aria-label="Ảnh và tùy chọn tìm kiếm" tabIndex={0}
          className="min-h-0 overflow-y-auto overscroll-contain px-1 pb-1 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 sm:px-0">
          <div className="rounded-xl border-2 border-dashed border-slate-300 p-2 text-center sm:p-4"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => { event.preventDefault(); if (!pending && event.dataTransfer.files.length) select(event.dataTransfer.files[0]) }}>
            {preview && <div className="mb-3">
              <div className="relative inline-block max-w-full touch-none select-none align-top"
                onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={() => { drag.current = null }}
                onPointerCancel={() => { drag.current = null }}>
                <img ref={photo} draggable={false} src={preview} alt="Ảnh xem trước"
                  className={`block max-w-full cursor-crosshair ${isOutfit
                    ? 'max-h-[min(24dvh,13rem)] sm:max-h-[35dvh]'
                    : 'max-h-[min(36dvh,18rem)] sm:max-h-[min(58dvh,36rem)]'}`} />
                {box && <div data-action="move" className="absolute cursor-move border-2 border-white bg-white/10 outline outline-1 outline-black"
                  style={{left: box.x * 100 + '%', top: box.y * 100 + '%', width: box.w * 100 + '%', height: box.h * 100 + '%'}}>
                  <span data-action="resize" className="absolute -bottom-2 -right-2 h-5 w-5 cursor-nwse-resize rounded-full border bg-white" />
                </div>}
              </div>
            </div>}
            <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Chọn ảnh tìm kiếm" className="sr-only"
              disabled={pending} onChange={(event) => { const candidate = event.target.files?.[0]; event.target.value = ''; if (candidate) select(candidate) }} />
            <div className="flex justify-center gap-2">
              <button type="button" disabled={Boolean(pending)} onClick={() => input.current.click()}
                className={imageButtonClass}>{file ? 'Đổi ảnh' : 'Chọn ảnh'}</button>
              <button type="button" disabled={!box || validating || Boolean(pending)} onClick={() => setBox(null)}
                className={imageButtonClass}>Dùng toàn ảnh</button>
            </div>
            <p className="mt-3 text-xs text-slate-500">Tối đa 5 MB và 25 megapixel. Kéo trên ảnh để khoanh một món đồ.</p>
          </div>
          {isOutfit && <div className="mt-4 space-y-3">
            <label className="block text-sm font-semibold">
              Loại trang phục trong ảnh
              <select value={sourceType} onChange={event => selectSource(event.target.value)}
                disabled={Boolean(pending) || validating} className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal sm:max-w-xs">
                <option value="">Chọn loại trang phục</option>
                {Object.entries(OUTFIT_SOURCE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {optionsError && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-700">
              <span>{optionsError}</span>
              <button type="button" onClick={() => setOptionsRetry(value => value + 1)} className="font-semibold underline">Thử lại</button>
            </div>}
            {!options && !optionsError && <p role="status" className="text-sm text-slate-600">Đang tải loại sản phẩm…</p>}
            {sourceType && availableTargets.length > 0 && <fieldset disabled={Boolean(pending) || validating}
              className="min-w-0 rounded-xl border border-slate-200 px-3 pb-2 pt-1">
              <legend className="px-1 text-sm font-semibold">Loại sản phẩm muốn tìm</legend>
              <fieldset className="mb-2">
                <legend className="mb-1 text-sm text-slate-700">Giới tính sản phẩm muốn tìm</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {genderOptions.map(({ value, label }) => (
                    <label key={value} className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                      <input type="radio" name="outfit-target-gender" value={value} checked={targetGender === value}
                        onChange={() => { setTargetGender(value); onResetError() }}
                        className="h-4 w-4 accent-slate-900" />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="flex items-center justify-between gap-2 text-sm">
                <button type="button" className="rounded-md py-1 font-semibold underline"
                  onClick={() => { setTargetTypes(allSelected ? [] : availableTargets.map(option => option.code)); onResetError() }}>
                  {allSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
                </button>
                <span aria-live="polite" className="text-slate-600">Đã chọn {targetTypes.length}/{availableTargets.length}</span>
              </div>
              <div className="space-y-2 py-1 sm:max-h-[min(24dvh,15rem)] sm:overflow-y-auto sm:overscroll-contain sm:pr-1">
                {TARGET_GROUPS.map(([role, label]) => {
                  const group = availableTargets.filter(option => option.role === role)
                  return group.length > 0 && <div key={role}>
                    <p className="mb-1 text-xs font-semibold text-slate-600">{label}</p>
                    <div className="grid grid-cols-1 gap-1 min-[360px]:grid-cols-2 sm:grid-cols-3">
                      {group.map(({ code }) => <label key={code}
                        className="flex min-h-9 min-w-0 items-center gap-2 rounded-lg bg-slate-50 px-2 py-1 text-sm hover:bg-slate-100">
                        <input type="checkbox" checked={targetTypes.includes(code)} onChange={() => toggleTarget(code)}
                          className="h-4 w-4 shrink-0 accent-slate-900" />
                        <span>{productTypeLabel(code).split(' – ')[0]}</span>
                      </label>)}
                    </div>
                  </div>
                })}
              </div>
            </fieldset>}
          </div>}
        </div>
        <div className="shrink-0 space-y-2 border-t border-slate-200 pt-3 sm:border-transparent sm:pt-4">
          {validating && <p role="status" className="text-sm">Đang kiểm tra ảnh…</p>}
          {(validationError || error) && <p role="alert" className="text-sm text-red-600">{validationError || error}</p>}
          <button type="button" disabled={!file || Boolean(pending) || validating || (isOutfit && (!sourceType || !targetTypes.length))}
            onClick={submit}
            className="store-button w-full">
            {isOutfit ? 'Tìm sản phẩm phối cùng' : 'Tìm sản phẩm tương tự'}
          </button>
          {pending && <p role="status" className="text-center text-sm text-slate-600">
            {pending === 'outfit' ? 'Đang tìm đồ phối cùng…' : 'Đang so sánh ảnh với sản phẩm…'}
          </p>}
        </div>
      </div>
    </dialog>
  )
}
