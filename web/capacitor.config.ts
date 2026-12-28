import type { CapacitorConfig } from '@capacitor/cli'

// The native shell serves the Vite build from the local filesystem, so API
// calls must go to an absolute origin: build with
// `VITE_API_BASE=https://<api-host>/api/v1 npm run build` (see `build:cap`).
const config: CapacitorConfig = {
  appId: 'dev.starapp.star',
  appName: 'STAR',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
}

export default config
