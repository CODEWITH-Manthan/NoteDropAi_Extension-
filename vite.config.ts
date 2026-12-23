import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    target: 'chrome116',
    rollupOptions: {
      input: {
        panel: 'index.html',
        'service-worker': 'src/background/service-worker.ts',
        'youtube-detector': 'src/content/youtube-detector.ts',
      },
      // Chrome reads the two script names directly from the manifest.
      output: { entryFileNames: '[name].js' },
    },
  },
})
