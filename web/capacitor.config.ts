import type { CapacitorConfig } from '@capacitor/cli'

// The native shell serves the Vite build from the local filesystem, so API
// calls must go to an absolute origin. `npm run build:cap` injects
// VITE_API_BASE (defaulting to the Vercel deployment); override it to target
// a different API, e.g. `VITE_API_BASE=http://192.168.1.10:8002/api/v1 npm run build:cap`.
const config: CapacitorConfig = {
  appId: 'dev.starapp.star',
  appName: 'STAR',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
}

export default config
