import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { buildFrontendCsp } from './src/lib/frontendCsp.ts'

function frontendCsp(): Plugin {
  let policy = ''
  return {
    name: 'eyadaty-frontend-csp',
    configResolved(config) {
      const env = loadEnv(config.mode, config.envDir, 'VITE_')
      const host = typeof config.server.host === 'string' ? config.server.host : undefined
      policy = buildFrontendCsp({
        apiBaseUrl: env.VITE_API_BASE_URL,
        additionalConnectOrigins: (env.VITE_CSP_CONNECT_ORIGINS ?? '').split(/\s+/),
        dev: config.command === 'serve',
        host,
        port: config.server.port,
      })
    },
    transformIndexHtml(html) {
      return html.replace('__EYADATY_CSP__', policy)
    },
  }
}

export default defineConfig({
  plugins: [frontendCsp(), react(), tailwindcss()],
})
