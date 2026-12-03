import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// The organiser's page is /host/, staff devices' /staff/, and the view-only pages (monitors, phones) /view/.
// In dev, API and WebSocket calls are proxied to the Node server on 8790.
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        root: resolve(__dirname, 'index.html'),
        host: resolve(__dirname, 'host/index.html'),
        staff: resolve(__dirname, 'staff/index.html'),
        view: resolve(__dirname, 'view/index.html'),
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
