import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Served at the root of docs.<domain> by its own Vercel service, so assets live at "/" too.
// UI components are shared from apps/web.
export default defineConfig(() => ({
  base: '/',
  plugins: [react()],
  resolve: { dedupe: ['react', 'react-dom'] },
  publicDir: '../web/public', // same favicon + provider logos
}))
