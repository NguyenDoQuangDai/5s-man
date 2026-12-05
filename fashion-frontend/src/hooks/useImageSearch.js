import { useCallback, useEffect, useRef, useState } from 'react'
import { requestImageSearch } from '../lib/imageSearch'
import { useSearchField } from './SearchSession'

export default function useImageSearch() {
  const [active, setActive] = useSearchField('imageActive')
  const [pending, setPending] = useState(null)
  const [error, setError] = useState('')
  const request = useRef(null)
  const sequence = useRef(0)

  const cancel = useCallback(() => {
    sequence.current += 1
    request.current?.abort()
    setPending(null)
  }, [])

  useEffect(() => () => { sequence.current += 1; request.current?.abort() }, [])

  const search = async (file, mode = 'similar', options) => {
    cancel()
    setError('')
    const current = sequence.current
    const controller = new AbortController()
    request.current = controller
    setPending(mode)
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; controller.abort() }, mode === 'outfit' ? 95000 : 35000)
    try {
      const response = await requestImageSearch(file, controller.signal, mode, options)
      if (current !== sequence.current) return null
      return { ...response, file, previewUrl: URL.createObjectURL(file) }
    } catch (failure) {
      if (current === sequence.current) {
        setActive(null)
        setError(timedOut
          ? 'Tìm kiếm bằng ảnh mất quá nhiều thời gian. Vui lòng thử lại.'
          : failure.message || 'Không thể kết nối dịch vụ tìm ảnh.')
      }
      return null
    } finally {
      clearTimeout(timer)
      if (current === sequence.current) setPending(null)
    }
  }

  return { active, pending, error, search, cancel, resetError: () => setError(''),
    clear: () => { cancel(); setActive(null); setError('') } }
}
