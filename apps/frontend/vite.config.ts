import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

process.env.TZ = 'Europe/Warsaw';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: process.env.API_PROXY_TARGET ?? 'http://localhost:3000',
        // So the API can rate-limit by the browser address, not the web container.
        xfwd: true,
      },
    },
  },
  test: {
    env: {
      TZ: 'Europe/Warsaw',
    },
  },
});
