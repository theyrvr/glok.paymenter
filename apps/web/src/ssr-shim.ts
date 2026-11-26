export {}
// Prerender only (src/prerender.tsx): the few browser globals the landing's modules touch while loading.
// Imported first, so it runs before them. Never part of the browser bundle.
const origin = process.env.PRERENDER_ORIGIN || 'https://www.sarah.rest'
const store = { getItem: () => null, setItem() {}, removeItem() {} }
Object.assign(globalThis, { window: globalThis, location: new URL(`${origin}/`), localStorage: store, sessionStorage: store })
