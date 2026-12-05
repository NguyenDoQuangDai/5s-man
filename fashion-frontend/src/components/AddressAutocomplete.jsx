import React, { useEffect, useRef, useState } from 'react'
import { createAddressSessionToken, resolveAddress, suggestAddresses } from '../lib/addresses'

export default function AddressAutocomplete({ onSelect, onInvalidate, onError, disabled = false }) {
  const sessionTokenRef = useRef(createAddressSessionToken())
  const requestControllerRef = useRef(null)
  const resolveControllerRef = useRef(null)
  const generationRef = useRef(0)
  const suppressNextSuggestRef = useRef(false)
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState([])
  const [loading, setLoading] = useState(false)
  const [resolving, setResolving] = useState(false)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [addressSource, setAddressSource] = useState('')
  const providerLabel = { GOGODUK: 'GoGoDuk', GEOAPIFY: 'Geoapify' }[addressSource] || addressSource
  const busy = loading || resolving

  useEffect(() => () => {
    generationRef.current += 1
    requestControllerRef.current?.abort()
    resolveControllerRef.current?.abort()
  }, [])

  useEffect(() => {
    if (suppressNextSuggestRef.current) {
      suppressNextSuggestRef.current = false
      setSuggestions([])
      setLoading(false)
      return undefined
    }

    const trimmedQuery = query.trim()
    if (trimmedQuery.length < 3) {
      setSuggestions([])
      setLoading(false)
      return undefined
    }

    const generation = generationRef.current
    const controller = new AbortController()
    requestControllerRef.current?.abort()
    requestControllerRef.current = controller
    const timer = window.setTimeout(async () => {
      setLoading(true)
      setError('')
      try {
        const payload = await suggestAddresses(trimmedQuery, sessionTokenRef.current, controller.signal)
        if (!controller.signal.aborted && generation === generationRef.current) {
          setAddressSource(payload?.source || '')
          setSuggestions(Array.isArray(payload?.predictions) ? payload.predictions : [])
          setOpen(true)
        }
      } catch (suggestError) {
        if (suggestError.name === 'AbortError' || controller.signal.aborted || generation !== generationRef.current) return
        const message = suggestError.code?.includes('RATE_LIMIT')
          ? 'Tìm kiếm đang quá tải, vui lòng thử lại sau.'
          : suggestError.message || 'Không tìm được địa chỉ'
        setSuggestions([])
        setError(message)
        onError?.(message)
      } finally {
        if (!controller.signal.aborted && generation === generationRef.current) setLoading(false)
      }
    }, 500)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [onError, query])

  const selectSuggestion = async (suggestion) => {
    if (disabled || !suggestion?.placeId) return
    const generation = ++generationRef.current
    requestControllerRef.current?.abort()
    resolveControllerRef.current?.abort()
    const controller = new AbortController()
    resolveControllerRef.current = controller
    onInvalidate?.()
    setSuggestions([])
    setLoading(false)
    setResolving(true)
    setError('')
    setOpen(false)
    try {
      const payload = await resolveAddress(suggestion.placeId, sessionTokenRef.current, controller.signal, suggestion)
      if (controller.signal.aborted || generation !== generationRef.current) return
      const result = payload?.result
      const latitude = Number(result?.lat)
      const longitude = Number(result?.lon)
      const validRawCoordinate = (value) =>
        (typeof value === 'number' || typeof value === 'string') && String(value).trim() !== ''
      if (typeof result?.address !== 'string' || !result.address.trim() || !validRawCoordinate(result.lat) || !validRawCoordinate(result.lon)
          || !Number.isFinite(latitude) || !Number.isFinite(longitude)
          || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
        throw new Error('Địa chỉ đã chọn chưa có tọa độ hợp lệ')
      }

      setAddressSource(result.source || suggestion.source || 'GOGODUK')
      suppressNextSuggestRef.current = true
      setQuery(result.address)
      setSuggestions([])
      onSelect({
        formattedAddress: result.address,
        providerPlaceId: result.placeId || suggestion.placeId,
        latitude,
        longitude,
        addressComponents: {
          district: result.district || null,
          city: result.city || null,
          country: result.country || null,
        },
        source: result.source || suggestion.source || 'GOGODUK',
        selectionToken: result.selectionToken || suggestion.selectionToken || null,
        sessionToken: sessionTokenRef.current,
      })
    } catch (resolveError) {
      if (resolveError.name === 'AbortError' || controller.signal.aborted || generation !== generationRef.current) return
      const message = resolveError.code?.includes('RATE_LIMIT')
        ? 'Tìm kiếm đang quá tải, vui lòng thử lại sau.'
        : resolveError.message || 'Không lấy được thông tin địa chỉ'
      setError(message)
      onError?.(message)
    } finally {
      if (generation === generationRef.current) setResolving(false)
    }
  }

  return (
    <div className="relative">
      <div className="relative" aria-busy={busy}>
        <input
          className={`w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900${busy ? ' pr-24' : ''}`}
          value={query}
          disabled={disabled}
          onChange={(event) => {
            generationRef.current += 1
            requestControllerRef.current?.abort()
            resolveControllerRef.current?.abort()
            suppressNextSuggestRef.current = false
            onInvalidate?.()
            setResolving(false)
            setLoading(false)
            setError('')
            setSuggestions([])
            setQuery(event.target.value)
            setOpen(true)
          }}
          onFocus={() => suggestions.length > 0 && setOpen(true)}
          placeholder="Tìm địa chỉ giao hàng"
          autoComplete="off"
          aria-label="Tìm địa chỉ giao hàng"
        />
        {busy ? (
          <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center whitespace-nowrap text-xs text-slate-500">
            Đang tìm...
          </span>
        ) : null}
      </div>
      {open && suggestions.length > 0 ? (
        <div className="absolute z-20 mt-2 w-full overflow-hidden store-panel ">
          {suggestions.map((suggestion) => (
            <button
              key={suggestion.placeId}
              type="button"
              disabled={disabled}
              className="block w-full border-b border-slate-100 px-4 py-3 text-left last:border-b-0 hover:bg-slate-50"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => selectSuggestion(suggestion)}
            >
              <span className="block text-sm font-medium text-slate-900">{suggestion.mainText || suggestion.text}</span>
              {suggestion.secondaryText ? <span className="mt-1 block text-xs text-slate-500">{suggestion.secondaryText}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
      {addressSource ? (
        <p className="mt-2 text-xs text-slate-500">
          {providerLabel}
        </p>
      ) : null}
      {error ? <div className="mt-1 text-xs text-rose-600">{error}</div> : null}
    </div>
  )
}
