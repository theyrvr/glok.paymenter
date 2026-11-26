import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Same components, tokens and public assets as the web app; a separate browser bundle and deploy.
export default defineConfig({
  plugins: [react()],
  publicDir: '../web/public',
  resolve: { dedupe: ['react', 'react-dom'] },
  server: { host: '127.0.0.1', port: 5174, proxy: { '/api': 'http://127.0.0.1:3000', '/mcp': 'http://127.0.0.1:3000' } },
})
