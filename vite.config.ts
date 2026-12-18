import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Served from https://himeshahuja.github.io/Coach/
export default defineConfig({
  base: '/Coach/',
  plugins: [react()],
  // @yowasp/clang finds its .wasm files next to itself via import.meta.url,
  // so it must not be pre-bundled.
  optimizeDeps: { exclude: ['@yowasp/clang'] },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 8000 },
});
