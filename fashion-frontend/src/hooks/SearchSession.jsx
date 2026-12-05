import React, { createContext, useContext, useEffect, useRef, useState } from 'react'

const SearchSession = createContext(null)

export function SearchSessionProvider({ children }) {
  const [state, setState] = useState({
    searchResult: null, searchTypeOptions: null, imageDisplay: null, sortMode: 'none',
    searchInput: '', activeSearch: '', price: 'Tất cả', gender: 'Tất cả',
    category: 'Tất cả', typeSearch: '', selectedTypes: [], imageActive: null,
  })
  const scrollY = useRef(0)
  const active = state.imageActive

  // The session owns the preview; leaving Search must not invalidate it.
  useEffect(() => () => {
    if (active?.previewUrl) URL.revokeObjectURL(active.previewUrl)
  }, [active])

  return <SearchSession.Provider value={{ state, setState, scrollY }}>{children}</SearchSession.Provider>
}

export function useSearchSession() {
  const session = useContext(SearchSession)
  if (!session) throw new Error('SearchSessionProvider is required')
  return session
}

export function useSearchField(key) {
  const { state, setState } = useSearchSession()
  return [state[key], value => setState(previous => {
    const next = typeof value === 'function' ? value(previous[key]) : value
    return Object.is(previous[key], next) ? previous : { ...previous, [key]: next }
  })]
}
