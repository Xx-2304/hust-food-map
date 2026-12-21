import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { preorderPlugin } from './server/preorders.mjs'

export default defineConfig({
  plugins: [react(), tailwindcss(), preorderPlugin()],
})
