import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Served at the root of docs.<domain>. In production the files live under /docs/ of the shared Vercel output,
// so assets are built with that base while routes stay at "/". UI components are shared from apps/web.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/docs/' : '/',
  plugins: [react()],
  resolve: { dedupe: ['react', 'react-dom'] },
  publicDir: '../web/public', // same favicon + provider logos
}))
