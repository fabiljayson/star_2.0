import type { CapacitorConfig } from '@capacitor/cli'

// The native shell serves the Vite build from the local filesystem, so API
// calls must go to an absolute origin. `npm run build:cap` requires
// VITE_API_BASE — set it in the environment or in `web/.env.capacitor`
// (copy `.env.capacitor.example`; the file is gitignored). Production:
// `https://api.<domain>/api/v1`; local dev: `http://<host>:8002/api/v1`.
const config: CapacitorConfig = {
  appId: 'dev.starapp.star',
  appName: 'STAR',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
}

export default config
