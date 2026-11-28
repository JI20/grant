import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const target = process.env.GRANT_SERVER ?? 'http://localhost:8080';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: Number(process.env.VITE_PORT ?? 5173),
    allowedHosts: true,
    proxy: {
      '/ws': { target, ws: true, changeOrigin: true },
      '/tts': { target, changeOrigin: true },
      '/clips': { target, changeOrigin: true },
      '/api': { target, changeOrigin: true },
      '/healthz': { target, changeOrigin: true },
    },
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
