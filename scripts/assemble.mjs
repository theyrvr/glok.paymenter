// Merges the frontend builds into the single Vercel output directory:
//   apps/web/dist  → dist/        (index.html renamed to app.html so "/" never matches a file
//                                  and the host-based rewrites in vercel.json always run)
//   apps/docs/dist → dist/docs/   (served on the docs.<domain> host)
import { cpSync, mkdirSync, renameSync, rmSync } from 'node:fs'

rmSync('dist', { recursive: true, force: true })
mkdirSync('dist', { recursive: true })
cpSync('apps/web/dist', 'dist', { recursive: true })
renameSync('dist/index.html', 'dist/app.html')
cpSync('apps/docs/dist', 'dist/docs', { recursive: true })
console.log('✓ dist/ assembled — app at <domain>, docs at docs.<domain>')
