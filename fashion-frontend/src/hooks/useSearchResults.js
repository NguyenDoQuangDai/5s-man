import { useEffect, useState } from 'react'
import { apiGet } from '../lib/api'
import { useSearchSession } from './SearchSession'

export const SEARCH_PAGE_SIZE = 12
const PREFETCH_SIZE = SEARCH_PAGE_SIZE * 3

export default function useSearchResults(key) {
  const { state: { searchResult }, setState } = useSearchSession()
  const [attempt, setAttempt] = useState(0)
  const [failedRequest, setFailedRequest] = useState(null)
  const result = key && searchResult?.key === key ? searchResult : null
  const offset = result?.items.length ?? 0
  const visibleCount = result?.visibleCount ?? 0
  const limit = result ? PREFETCH_SIZE : SEARCH_PAGE_SIZE
  const shouldLoad = Boolean(key && (!result || (result.hasMore && visibleCount === offset)))
  const requestId = shouldLoad ? JSON.stringify([key, offset, attempt]) : null
  const error = Boolean(requestId && failedRequest === requestId)

  useEffect(() => {
    setState(previous => previous.searchResult && previous.searchResult.key !== key
      ? { ...previous, searchResult: null }
      : previous)
  }, [key, setState])

  useEffect(() => {
    if (!requestId) return
    const controller = new AbortController()
    const { signal } = controller
    const load = async () => {
      try {
        const { criteria, ids } = JSON.parse(key)
        let data
        if (ids) {
          const items = await apiGet('/api/search/filter', {
            method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids, criteria }),
          })
          if (!Array.isArray(items) || items.some(id => typeof id !== 'string')) {
            throw new Error('Invalid image search results')
          }
          data = { items, hasMore: false }
        } else {
          const { types, ...filters } = criteria
          const params = new URLSearchParams({ ...filters, offset, limit })
          types.forEach(type => params.append('types', type))
          data = await apiGet(`/api/search?${params}`, { signal })
          if (!Array.isArray(data?.items) || data.items.length > limit || typeof data.hasMore !== 'boolean' ||
            data.hasMore && data.items.length === 0) {
            throw new Error('Invalid search page')
          }
        }
        if (signal.aborted) return
        setState(previous => {
          if (signal.aborted) return previous
          const prior = previous.searchResult
          if (offset && (prior?.key !== key || prior.items.length !== offset)) return previous
          return { ...previous, searchResult: {
            key,
            items: offset ? [...prior.items, ...data.items] : data.items,
            visibleCount: offset ? prior.visibleCount : Math.min(SEARCH_PAGE_SIZE, data.items.length),
            hasMore: data.hasMore,
          } }
        })
      } catch {
        if (!signal.aborted) setFailedRequest(requestId)
      }
    }
    load()
    return () => controller.abort()
  }, [requestId, key, offset, limit, setState])

  return {
    items: result?.items,
    visibleCount,
    hasMore: visibleCount < offset || Boolean(result?.hasMore),
    pending: shouldLoad && !error,
    error,
    loadMore: () => setState(previous => {
      const current = previous.searchResult
      if (!current || current.key !== key || current.visibleCount >= current.items.length) return previous
      return { ...previous, searchResult: {
        ...current, visibleCount: Math.min(current.visibleCount + SEARCH_PAGE_SIZE, current.items.length),
      } }
    }),
    retry: () => setAttempt(value => value + 1),
  }
}
