import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __BUILD_ID__: JSON.stringify(new Date().toISOString().slice(5,16).replace(/[-:T]/g,"")) },
  server: {
    port: 5173,
    proxy: {
      // The API's launch profile serves https://localhost:7010 (and redirects http to it); its dev certificate is self-signed.
      '/api': { target: process.env.VITE_API_TARGET ?? 'https://localhost:7010', changeOrigin: true, secure: false }
    }
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-charts': ['recharts'],
          'vendor-motion': ['framer-motion'],
          'vendor-icons': ['lucide-react']
        }
      }
    }
  }
});
