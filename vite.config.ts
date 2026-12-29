import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api/chesscom': {
        target: 'https://api.chess.com/pub',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/chesscom/, ''),
        headers: {
          'User-Agent': 'Chessalys/1.0 (Local Chess Game Review Tool)',
        },
      },
      '/api/lichess': {
        target: 'https://lichess.org/api',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/lichess/, ''),
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
  },
});
