import { readFileSync } from 'node:fs'
import path from 'node:path'

const htmlPath = path.resolve(process.cwd(), 'dist', 'index.html')
const html = readFileSync(htmlPath, 'utf8')
const match = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)
const policy = match?.[1] ?? ''
const required = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
]
const failures = [
  ...required.filter((directive) => !policy.includes(directive)).map((directive) => `missing ${directive}`),
  ...(policy.includes('__EYADATY_CSP__') ? ['placeholder not replaced'] : []),
  ...(policy.includes('unsafe-inline') ? ['production policy allows inline script/style'] : []),
  ...(html.includes('fonts.googleapis.com') || html.includes('fonts.gstatic.com') ? ['external font host present'] : []),
]

if (failures.length > 0) {
  console.error(`Built frontend CSP check FAILED: ${failures.join(', ')}`)
  process.exitCode = 1
} else {
  console.log('Built frontend CSP check passed.')
}
