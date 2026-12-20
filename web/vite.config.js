import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    // Puerto fijo: el servidor de Railway autoriza este origen exacto (ALLOWED_ORIGINS).
    port: 5180,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:3001', '/d/': 'http://127.0.0.1:3001' },
  },
});
