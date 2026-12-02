import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// The organiser's page is /host/. Later stages add the staff, monitor and public pages beside it.
// In dev, API and WebSocket calls are proxied to the Node server on 8790.
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        root: resolve(__dirname, 'index.html'),
        host: resolve(__dirname, 'host/index.html'),
      },
    },
  },
  server: {
    port: 5176,
    proxy: {
      '/api': 'http://localhost:8790',
      '/ws': { target: 'ws://localhost:8790', ws: true },
    },
  },
});
