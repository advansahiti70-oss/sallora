import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// The back end's port, wherever it is set: in backend/.env or in the terminal.
const { API_PORT = '3000' } = loadEnv('development', fileURLToPath(new URL('../backend', import.meta.url)), 'API_')

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // The screens call the back end as /api/…. In development Vite forwards those calls to it.
    proxy: { '/api': `http://localhost:${API_PORT}` },
  },
})
