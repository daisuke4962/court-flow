import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// The organiser's page is /host/, staff devices' /staff/, and the view-only pages (monitors, phones) /view/.
// Keep Vite on loopback: its proxy connects to the Node server as HQ. LAN devices use port 8790.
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
