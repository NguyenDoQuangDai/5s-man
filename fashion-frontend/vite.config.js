import { defineConfig } from 'vite'

export default defineConfig({
  define: { 'import.meta.env.VITE_CATALOG_PREVIEW': JSON.stringify(Boolean(process.env.CATALOG_PREVIEW_API)) },
  server: {
    headers: process.env.CATALOG_PREVIEW_API ? { 'Content-Security-Policy': "img-src 'self' https: data: blob:" } : {},
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.CATALOG_PREVIEW_API || 'http://127.0.0.1:8080',
        changeOrigin: true
      }
    }
  }
})
