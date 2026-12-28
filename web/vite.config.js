import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // `@/` apunta a web/src, como en los componentes de shadcn/ui (components/ui).
  resolve: { alias: { '@': path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'src') } },
  server: {
    // Puerto fijo: el servidor de Railway autoriza este origen exacto (ALLOWED_ORIGINS).
    port: 5180,
    strictPort: true,
    proxy: {
      '/agenda/': 'http://127.0.0.1:3001',
      '/privacidad': 'http://127.0.0.1:3001',
      '/eliminar-datos': 'http://127.0.0.1:3001',
      '/api': 'http://127.0.0.1:3001',
      '/d/': 'http://127.0.0.1:3001',
      '^/[a-fA-F0-9]{12}([/?]|$)': 'http://127.0.0.1:3001',
    },
  },
});
