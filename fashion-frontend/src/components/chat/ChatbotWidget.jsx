import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiRequest, formatPrice } from '../../lib/api'
import { getUser } from '../../lib/auth'

const STORAGE_KEY = 'fashion-chatbot-history'
const storageKey = () => `${STORAGE_KEY}:${getUser()?.id || 'guest'}`

const buildId = () => `${Date.now()}-${Math.random().toString(16).slice(2)}`

const getStoredMessages = () => {
  try {
    const raw = sessionStorage.getItem(storageKey())
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(m => ['user', 'assistant'].includes(m?.role) && typeof m.content === 'string').slice(-100) : []
  } catch (error) {
    return []
  }
}

const persistMessages = (messages) => {
  try {
    sessionStorage.setItem(storageKey(), JSON.stringify(messages.slice(-100)))
  } catch (error) {
    // Ignore storage failures (private mode, quota, etc.)
  }
}

export default function ChatbotWidget({ inlineOnMobile = false }) {
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState(() => getStoredMessages())
  const [context, setContext] = useState(() => {
    try { return sessionStorage.getItem(`${storageKey()}:context`) }
    catch { return null }
  })
  const [pending, setPending] = useState(false)
  const listEndRef = useRef(null)
  const textareaRef = useRef(null)
  const requestRef = useRef(null)
  const epochRef = useRef(0)

  useEffect(() => {
    const clearConversation = () => {
      epochRef.current += 1
      requestRef.current?.abort()
      requestRef.current = null
      setPending(false)
      setMessages([])
      setContext(null)
      setInput('')
    }
    window.addEventListener('fashion-auth-changed', clearConversation)
    const onStorage = (event) => {
      if (event.key === 'fashion-demo-auth') clearConversation()
    }
    window.addEventListener('storage', onStorage)
    return () => {
      epochRef.current += 1
      requestRef.current?.abort()
      window.removeEventListener('fashion-auth-changed', clearConversation)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  // Lưu lịch sử riêng theo tài khoản và tab.
  useEffect(() => {
    persistMessages(messages)
  }, [messages])

  useEffect(() => {
    try {
      const key = `${storageKey()}:context`
      if (context) sessionStorage.setItem(key, context)
      else sessionStorage.removeItem(key)
    } catch {
      // Chat can continue without persistence.
    }
  }, [context])

  // Tự động cuộn xuống tin nhắn mới nhất
  useEffect(() => {
    if (!open) return
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [open, messages, pending])

  // Tự động điều chỉnh chiều cao của ô nhập liệu (Tối đa 120px)
  useEffect(() => {
    const textarea = textareaRef.current
    if (textarea) {
      textarea.style.height = 'auto'
      textarea.style.height = `${Math.min(textarea.scrollHeight, 120)}px`
    }
  }, [input])

  const canSend = !pending && input.trim().length > 0

  const handleToggle = () => {
    setOpen((prev) => !prev)
  }

  // Hàm xử lý reset đoạn chat
  const handleReset = () => {
    epochRef.current += 1
    requestRef.current?.abort()
    requestRef.current = null
    setPending(false)
    setMessages([])
    setContext(null)
    setInput('')
  }

  const handleSend = async () => {
    const message = input.trim()
    if (!message || message.length > 1200 || pending || requestRef.current) return
    const epoch = epochRef.current
    const controller = new AbortController()
    requestRef.current = controller
    // Backend accepts at most six messages and 4,800 total characters.
    let remaining = 4800 - message.length
    const history = []
    for (const previous of messages.filter(m => !m.status).slice(-6).reverse()) {
      const content = previous.content.slice(0, 1200)
      if (content.length > remaining) break
      history.unshift({ role: previous.role, content })
      remaining -= content.length
    }

    const userMessage = {
      id: buildId(),
      role: 'user',
      content: message,
      createdAt: new Date().toISOString()
    }

    setMessages((prev) => [...prev, userMessage])
    setInput('')
    setPending(true)

    try {
      const data = await apiRequest('/api/chat', {
        method: 'POST',
        body: JSON.stringify({ message, history, ...(context ? { context } : {}) }),
        signal: controller.signal
      })
      if (epoch !== epochRef.current || controller.signal.aborted) return
      setContext(data?.context || null)

      const assistantMessage = {
        id: buildId(),
        role: 'assistant',
        content: data?.reply || 'Xin lỗi, tôi chưa thể trả lời lúc này.',
        suggestedProducts: Array.isArray(data?.suggestedProducts) ? data.suggestedProducts : [],
        createdAt: new Date().toISOString()
      }

      setMessages((prev) => [...prev, assistantMessage])
    } catch (error) {
      if (epoch !== epochRef.current || controller.signal.aborted) return
      const assistantMessage = {
        id: buildId(),
        role: 'assistant',
        content: 'Hệ thống đang bận, vui lòng thử lại sau.',
        status: 'error',
        createdAt: new Date().toISOString(),
        suggestedProducts: []
      }
      setMessages((prev) => [...prev, assistantMessage])
    } finally {
      if (epoch === epochRef.current) {
        requestRef.current = null
        setPending(false)
      }
    }
  }

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      if (canSend) {
        handleSend()
      }
    }
  }

  const panelClasses = useMemo(() => {
    return open
      ? 'pointer-events-auto translate-y-0 opacity-100 scale-100'
      : 'pointer-events-none translate-y-6 opacity-0 scale-95'
  }, [open])

  return (
      /* THÀNH PHẦN QUAN TRỌNG: Thêm 'pointer-events-none' vào div cha để chuột click xuyên qua vùng trống an toàn */
      <div className={`z-[45] flex flex-col items-end gap-3 pointer-events-none ${inlineOnMobile
        ? 'relative mx-auto max-w-7xl bg-[#f7f4ef] px-4 pb-5 sm:fixed sm:bottom-6 sm:right-6 sm:bg-transparent sm:p-0'
        : 'fixed bottom-6 right-6'}`}>

        {/* Khung hội thoại Chatbot */}
        <div className={`transition duration-200 ${panelClasses} ${inlineOnMobile && !open ? 'hidden sm:block' : ''}`}>
          <div className="w-[22rem] max-w-[calc(100vw-2rem)] overflow-hidden store-panel text-slate-900  shadow-slate-900/10">

            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-4">
              <div>
                <div className="text-xs uppercase tracking-[0.28em] text-slate-400">Chatbot</div>
                <div className="mt-1 text-lg font-semibold">Trợ lý mua sắm</div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleReset}
                  className="rounded-full border border-red-200 bg-white px-3 py-1 text-xs font-medium text-red-600 transition hover:bg-red-50"
                >
                  Reset
                </button>
                <button
                  type="button"
                  onClick={handleToggle}
                  className="rounded-full border border-black-200 bg-white px-3 py-1 text-xs text-black-600 transition hover:bg-black-100"
                >
                  Đóng
                </button>
              </div>
            </div>

            <div className="max-h-96 space-y-4 overflow-y-auto px-5 py-4">
              {messages.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                  Xin chào! Bạn cần tìm hay tư vấn sản phẩm?
                </div>
              ) : (
                messages.map((message) => (
                  <ChatMessageBubble key={message.id} message={message} />
                ))
              )}
              {pending && <TypingIndicator />}
              <div ref={listEndRef} />
            </div>

            <div className="border-t border-slate-200 bg-white px-4 py-4">
              <div className="flex items-end gap-2 rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2.5  focus-within:border-slate-300 focus-within:bg-white transition-all">
                <textarea
                  ref={textareaRef}
                  rows={1}
                  maxLength={1200}
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Nhập tin nhắn..."
                  disabled={pending}
                  className="flex-1 max-h-[120px] resize-none bg-transparent py-1 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none break-words overflow-y-auto"
                  style={{
                    scrollbarWidth: 'none',
                    msOverflowStyle: 'none',
                  }}
                />

                <button
                  type="button"
                  onClick={handleSend}
                  disabled={!canSend}
                  className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:bg-amber-400/40 disabled:text-slate-950/50 shrink-0 mb-0.5"
                >
                  Gửi
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Hàng chứa các nút bấm: Kích hoạt lại 'pointer-events-auto' để nhận lệnh click */}
        <div className="flex items-center gap-3 pointer-events-auto">

          <a
            href="https://zalo.me/0947228516"
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-16 w-16 items-center justify-center rounded-full bg-[#0068ff]  shadow-slate-900/30 transition hover:scale-105 active:scale-95 cursor-pointer"
            aria-label="Nhận tư vấn qua Zalo"
          >
            <img
              src="/assets/zalo_icon.svg.png"
              alt="Zalo"
              className="h-10 w-10 object-contain"
            />
          </a>

          {/* NÚT MỞ/ĐÓNG CHATBOT BAN ĐẦU */}
          <button
            type="button"
            onClick={handleToggle}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-amber-400 text-base font-semibold text-slate-950  shadow-slate-900/30 transition hover:bg-amber-300 hover:scale-105 active:scale-95 cursor-pointer"
            aria-label="Mở chatbot"
          >
            <img src="/assets/chat_bubble_icon.png" alt="Chat" className="h-8 w-8" />
          </button>

        </div>
      </div>
    )
  }

function ChatMessageBubble({ message }) {
  const isUser = message.role === 'user'
  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[80%] rounded-xl px-4 py-3 text-sm leading-6 ${
          isUser
            ? 'bg-amber-400 text-slate-950'
            : 'border border-slate-200 bg-slate-50 text-slate-700'
        } ${message.status === 'error' ? 'border-red-200 text-red-600' : ''}`}
      >
        <div className="whitespace-pre-wrap break-words">{message.content}</div>
        {Array.isArray(message.suggestedProducts) && message.suggestedProducts.length > 0 && (
          <div className="mt-3 space-y-2">
            <div className="text-[11px] uppercase tracking-[0.28em] text-slate-400">Gợi ý</div>
            <div className="space-y-2">
              {message.suggestedProducts.map((product) => (
                <SuggestedProductCard key={product.id} product={product} />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function SuggestedProductCard({ product }) {
  const image = product?.coverImage
  return (
    <Link
      to={`/product/${product.slug}`}
      className="flex items-center gap-3 store-panel p-2.5 transition hover:bg-slate-50"
    >
      <div className="h-12 w-12 overflow-hidden rounded-xl bg-slate-100">
        {image ? (
          <img src={image} alt={product?.title} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center text-[10px] text-slate-400">Chưa có ảnh</div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold text-slate-900">{product?.title}</div>
        <div className="mt-1 text-xs text-amber-600">{formatPrice(product?.price)}</div>
        {product?.matchedColor && (
          <div className="mt-1 text-xs text-slate-500">{product.matchedColor}{product.matchedSize ? ` · Size ${product.matchedSize}` : ''}</div>
        )}
      </div>
    </Link>
  )
}

function TypingIndicator() {
  return (
    <div className="flex items-center gap-2 text-xs text-slate-500">
      <div className="flex gap-1">
        <span className="h-2 w-2 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.2s]" />
        <span className="h-2 w-2 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.1s]" />
        <span className="h-2 w-2 animate-bounce rounded-full bg-slate-400" />
      </div>
      Đang trả lời...
    </div>
  )
}
