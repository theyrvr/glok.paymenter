import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { webSeo } from './seo'

// Dev runs through scripts/dev.ts (one process, host-routed). Standalone `vite` still works for UI-only work.
export default defineConfig({
  plugins: [react(), webSeo()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000', '/mcp': 'http://localhost:3000' } },
})
