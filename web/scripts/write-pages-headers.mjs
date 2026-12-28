// Post-build step for `npm run build`: rewrites dist/_headers so the CSP
// connect-src allows the API origin baked in via VITE_API_BASE.
//
// - VITE_API_BASE unset or relative ('/api/v1') → same-origin API, CSP stays
//   `connect-src 'self'` (correct for Vercel demo and any same-origin host).
// - VITE_API_BASE absolute (https://api.example.com/api/v1) → connect-src
//   becomes 'self' https://api.example.com (origin only, path stripped).
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const headersPath = join(webRoot, 'dist', '_headers')

const raw = process.env.VITE_API_BASE
let apiOrigin = null
if (raw) {
  try {
    const url = new URL(raw)
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      apiOrigin = url.origin
    }
  } catch {
    // relative path — same origin, nothing to add
  }
}

let headers = readFileSync(headersPath, 'utf8')
if (apiOrigin) {
  headers = headers.replace(
    /connect-src 'self'/,
    `connect-src 'self' ${apiOrigin}`,
  )
  console.log(`[pages-headers] CSP connect-src += ${apiOrigin}`)
} else {
  console.log('[pages-headers] same-origin API — CSP connect-src stays ' + "'self'")
}
writeFileSync(headersPath, headers)
