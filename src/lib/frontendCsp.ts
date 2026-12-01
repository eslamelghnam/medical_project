export type FrontendCspOptions = {
  apiBaseUrl?: string
  additionalConnectOrigins?: readonly string[]
  dev?: boolean
  host?: string
  port?: number
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value.length > 0))]
}

/**
 * Builds the document CSP for the Vite HTML entry point.
 *
 * Production keeps inline script/style disabled. The dev server injects its
 * client preamble, so dev-only inline allowances and the local HMR WebSocket
 * origin are added explicitly and never leak into a production build.
 */
export function buildFrontendCsp(options: FrontendCspOptions = {}): string {
  const connect: string[] = ["'self'"]

  const apiBaseUrl =
    options.apiBaseUrl ?? (options.dev ? 'http://127.0.0.1:3000/api/v1' : undefined)
  if (apiBaseUrl && /^https?:\/\//i.test(apiBaseUrl)) {
    try {
      connect.push(new URL(apiBaseUrl).origin)
    } catch {
      // An invalid API URL is ignored here; the application will surface it.
    }
  }

  for (const origin of options.additionalConnectOrigins ?? []) {
    const trimmed = origin.trim()
    if (trimmed) connect.push(trimmed)
  }

  if (options.dev) {
    const host = options.host && options.host !== '0.0.0.0' ? options.host : 'localhost'
    const port = options.port ?? 5173
    connect.push(`ws://${host}:${port}`)
    if (host === 'localhost') connect.push(`ws://127.0.0.1:${port}`)
  }

  const inline = options.dev ? " 'unsafe-inline'" : ''
  return [
    "default-src 'self'",
    `script-src 'self'${inline}`,
    `style-src 'self'${inline}`,
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${unique(connect).join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}
