import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// COOP/COEP make the page cross-origin isolated, so the multi-threaded Stockfish can use SharedArrayBuffer.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  root: 'client',
  plugins: [react(), tailwindcss()],
  server: { port: 5190, headers: isolation, proxy: { '/api': 'http://localhost:5191' } },
  preview: { port: 5190, headers: isolation, proxy: { '/api': 'http://localhost:5191' } },
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  worker: { format: 'es' },
});
