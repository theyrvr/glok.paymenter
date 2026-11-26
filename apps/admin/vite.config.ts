import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// A deliberately separate browser build. Shared visual primitives are imported
// from the public web app; no dashboard session or native-app code is bundled.
export default defineConfig({
  plugins: [react()],
  publicDir: '../web/public',
  resolve: { dedupe: ['react', 'react-dom'] },
  server: { host: '127.0.0.1', port: 5176, proxy: { '/api': 'http://127.0.0.1:3000' } },
})
