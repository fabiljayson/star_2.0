import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken } from './api'
import { downloadFile, filenameFromDisposition, saveBlob } from './download'
import { stubFetch } from '../test/helpers'

const ANDROID_WEBVIEW_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/UQ1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36'

describe('filenameFromDisposition', () => {
  it('reads quoted, bare and RFC 5987 filenames', () => {
    expect(filenameFromDisposition('attachment; filename="post-op-report-STAR-1.pdf"')).toBe(
      'post-op-report-STAR-1.pdf',
    )
    expect(filenameFromDisposition('attachment; filename=report.pdf')).toBe('report.pdf')
    expect(filenameFromDisposition("attachment; filename*=UTF-8''rapport%20op%C3%A9ratoire.pdf")).toBe(
      'rapport opératoire.pdf',
    )
    expect(filenameFromDisposition(null)).toBeNull()
  })
})

describe('saveBlob', () => {
  let createUrl: ReturnType<typeof vi.fn>
  let revokeUrl: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.useFakeTimers()
    createUrl = vi.fn(() => 'blob:mock-url')
    revokeUrl = vi.fn()
    URL.createObjectURL = createUrl as unknown as typeof URL.createObjectURL
    URL.revokeObjectURL = revokeUrl as unknown as typeof URL.revokeObjectURL
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('downloads through an <a download> and revokes the URL only later (mobile Safari)', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const outcome = await saveBlob(new Blob(['%PDF'], { type: 'application/pdf' }), 'r.pdf')
    expect(outcome).toBe('downloaded')
    expect(click).toHaveBeenCalledTimes(1)
    const anchor = click.mock.contexts[0] as HTMLAnchorElement
    expect(anchor.download).toBe('r.pdf')
    expect(revokeUrl).not.toHaveBeenCalled()
    vi.advanceTimersByTime(60_000)
    expect(revokeUrl).toHaveBeenCalledWith('blob:mock-url')
  })

  it('uses the share sheet inside a web view when files can be shared', async () => {
    vi.stubGlobal('navigator', {
      ...window.navigator,
      userAgent: ANDROID_WEBVIEW_UA,
      canShare: vi.fn(() => true),
      share: vi.fn(async () => {}),
    })
    const outcome = await saveBlob(new Blob(['%PDF']), 'r.pdf')
    expect(outcome).toBe('shared')
    const shared = (navigator.share as ReturnType<typeof vi.fn>).mock.calls[0][0] as ShareData
    expect(shared.files?.[0].name).toBe('r.pdf')
    expect(shared.files?.[0].type).toBe('application/pdf')
  })

  it('opens the file in a web view that cannot share files', async () => {
    vi.stubGlobal('navigator', { ...window.navigator, userAgent: ANDROID_WEBVIEW_UA })
    const open = vi.spyOn(window, 'open').mockImplementation(() => ({}) as Window)
    const outcome = await saveBlob(new Blob(['%PDF']), 'r.pdf')
    expect(outcome).toBe('opened')
    expect(open).toHaveBeenCalledWith('blob:mock-url', '_blank')
  })
})

describe('downloadFile', () => {
  it('sends the bearer token and prefers the server filename when asked', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x') as unknown as typeof URL.createObjectURL
    URL.revokeObjectURL = vi.fn() as unknown as typeof URL.revokeObjectURL
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    setAccessToken('access-1')
    const fetcher = stubFetch()
    fetcher.on('/pdf/', () =>
      new Response('%PDF', {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'attachment; filename="post-op-report-STAR-9.pdf"',
        },
      }),
    )
    await downloadFile('/procedures/p/post-op-report/pdf/', 'fallback.pdf', {
      preferServerFilename: true,
    })
    const headers = fetcher.calls[0].init?.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer access-1')
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe('post-op-report-STAR-9.pdf')
    setAccessToken(null)
  })
})
