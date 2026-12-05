import React from 'react'
import { useLocation } from 'react-router-dom'
import ChatbotWidget from './ChatbotWidget'
import { useSearchSession } from '../../hooks/SearchSession'

export default function ChatbotHost() {
  const { pathname } = useLocation()
  const { state } = useSearchSession()
  if (pathname.startsWith('/admin')) {
    return null
  }

  return <ChatbotWidget inlineOnMobile={pathname === '/search' && state.imageActive !== null} />
}
