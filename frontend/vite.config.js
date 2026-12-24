import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      "/orchestrate": {
        target: process.env.WHICHWAY_DEV_API || "http://127.0.0.1:8787",
        changeOrigin: false,
        timeout: 330_000,
        proxyTimeout: 330_000,
      },
    },
    watch: { usePolling: true, interval: 300 },
  },
});
