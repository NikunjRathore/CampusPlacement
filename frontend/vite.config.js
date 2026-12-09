import { defineConfig, loadEnv } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'

function resolveApiUrl(env) {
  // Inside AI Studio / same-origin Express deployment, always use relative /api
  // so requests hit this server instead of a stale external Render deployment.
  if (env.K_SERVICE || env.APP_URL || env.GOOGLE_CLOUD_PROJECT) {
    return '/api'
  }

  const raw = (env.VITE_API_URL || '').trim()
  if (!raw) return '/api'

  const trimmed = raw.replace(/\/+$/, '')
  if (/^https?:\/\//i.test(trimmed) && !trimmed.endsWith('/api')) {
    return `${trimmed}/api`
  }
  return trimmed
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  const apiUrl = resolveApiUrl(env)

  return {
    plugins: [
      react(),
      tailwindcss(),
      babel({ presets: [reactCompilerPreset()] }),
    ],
    define: {
      'import.meta.env.VITE_API_URL': JSON.stringify(apiUrl),
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: 'all',
    },
  }
})
