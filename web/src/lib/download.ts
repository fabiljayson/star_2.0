import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { API_BASE, ApiError, getAccessToken, getStoredRefreshToken, setAccessToken, storeRefreshToken } from './api'

// ── Authenticated file download (private storage has no public URLs) ──
//
// Works on desktop browsers, mobile browsers and in-app web views:
// - desktop / mobile Safari / Chrome: a temporary <a download> on a blob URL;
// - installed PWA or embedded web view (where <a download> is ignored or
//   strands the user in a viewer): the native share sheet when it accepts
//   files ("Save to Files", "Open in…"), otherwise the file opens in a new
//   tab / the system viewer.
// The blob URL is revoked after a delay: revoking it synchronously cancels
// the download on mobile Safari and Firefox for Android.

const REVOKE_DELAY_MS = 60_000

async function refreshAccessToken(): Promise<string | null> {
  const stored = getStoredRefreshToken()
  if (!stored) return null
  try {
    const response = await fetch(`${API_BASE}/auth/token/refresh/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh: stored }),
    })
    if (!response.ok) return null
    const data = (await response.json()) as { access: string; refresh?: string }
    setAccessToken(data.access)
    if (data.refresh) storeRefreshToken(data.refresh)
    return data.access
  } catch {
    return null
  }
}

/** Parse the filename out of a Content-Disposition header (RFC 6266 / 5987). */
export function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null
  const extended = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(header)
  if (extended) {
    try {
      return decodeURIComponent(extended[1].trim().replace(/^"|"$/g, ''))
    } catch {
      // fall through to the plain parameter
    }
  }
  const plain = /filename\s*=\s*("([^"]*)"|[^;]+)/i.exec(header)
  if (!plain) return null
  const value = (plain[2] ?? plain[1]).trim()
  return value || null
}

export type FetchedFile = { blob: Blob; filename: string | null }

export async function fetchBlob(path: string): Promise<FetchedFile> {
  const doFetch = (token: string | null): Promise<Response> =>
    fetch(`${API_BASE}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })

  let response: Response
  try {
    response = await doFetch(getAccessToken())
    if (response.status === 401) {
      const fresh = await refreshAccessToken()
      if (fresh) response = await doFetch(fresh)
    }
  } catch {
    throw new ApiError('Network error. Check your connection and try again.', {
      code: 'network_error',
    })
  }

  if (!response.ok) {
    const messages: Record<number, string> = {
      401: 'Your session has expired. Sign in again to download this file.',
      403: 'You do not have access to this file.',
      404: 'This file was not found.',
      410: 'This file has expired and can no longer be downloaded.',
    }
    throw new ApiError(
      messages[response.status] ?? `Download failed with status ${response.status}.`,
      {
        code: response.status === 410 ? 'artifact_expired' : `http_${response.status}`,
        status: response.status,
      },
    )
  }
  return {
    blob: await response.blob(),
    filename: filenameFromDisposition(response.headers.get('Content-Disposition')),
  }
}

/** Installed PWA (standalone) or an in-app web view, where <a download> is unreliable. */
export function isEmbeddedBrowser(): boolean {
  if (typeof window === 'undefined') return false
  const nav = window.navigator as Navigator & { standalone?: boolean }
  if (nav.standalone === true) return true
  if (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) {
    return true
  }
  const ua = nav.userAgent || ''
  if (/; wv\)/.test(ua)) return true // Android WebView
  // iOS web views report AppleWebKit without the "Safari/" token.
  if (/(iPhone|iPad|iPod)/.test(ua) && /AppleWebKit/.test(ua) && !/Safari\//.test(ua)) return true
  return false
}

export type SaveOutcome = 'downloaded' | 'shared' | 'opened'

function typedBlob(blob: Blob, filename: string): Blob {
  if (blob.type) return blob
  if (/\.pdf$/i.test(filename)) return new Blob([blob], { type: 'application/pdf' })
  return blob
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result ?? '')
      resolve(result.slice(result.indexOf(',') + 1))
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/**
 * Capacitor webview: <a download> and blob URLs cannot save files, so the
 * blob is written to the app cache and handed to the native share sheet
 * ("Save to Files" / "Open in…").
 */
async function saveNative(blob: Blob, filename: string): Promise<SaveOutcome> {
  const safeName = filename.replace(/[\\/]/g, '_') || 'download'
  const path = `downloads/${safeName}`
  await Filesystem.writeFile({
    path,
    data: await blobToBase64(blob),
    directory: Directory.Cache,
    recursive: true,
  })
  const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache })
  try {
    await Share.share({ title: safeName, files: [uri], dialogTitle: 'Save file' })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return 'shared'
    throw error
  }
  return 'shared'
}

export async function saveBlob(input: Blob, filename: string): Promise<SaveOutcome> {
  const blob = typedBlob(input, filename)

  if (Capacitor.isNativePlatform()) {
    return saveNative(blob, filename)
  }

  const embedded = isEmbeddedBrowser()

  if (embedded && typeof navigator.share === 'function' && typeof File === 'function') {
    const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' })
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename })
        return 'shared'
      } catch (error) {
        // The user closed the share sheet: nothing more to do.
        if (error instanceof DOMException && error.name === 'AbortError') return 'shared'
        // Otherwise (e.g. the tap's activation expired) fall back to opening it.
      }
    }
  }

  const url = URL.createObjectURL(blob)
  window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS)
  const anchor = document.createElement('a')

  if (embedded || !('download' in anchor)) {
    const opened = window.open(url, '_blank')
    if (!opened) window.location.assign(url)
    return 'opened'
  }

  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  return 'downloaded'
}

/**
 * Download a protected file. `filename` is used as given unless
 * `preferServerFilename` is set, in which case the server's
 * Content-Disposition name wins and `filename` is the fallback.
 */
export async function downloadFile(
  path: string,
  filename: string,
  options: { preferServerFilename?: boolean } = {},
): Promise<SaveOutcome> {
  const fetched = await fetchBlob(path)
  const name = options.preferServerFilename ? (fetched.filename ?? filename) : filename
  return saveBlob(fetched.blob, name)
}
