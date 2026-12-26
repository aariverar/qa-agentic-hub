import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { loadEnvFile, resolveConfig } from './server/config.js';

loadEnvFile('.env');
const { port, frameworkDirectory } = resolveConfig();

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    watch: {
      ignored: ['**/framework-automation-als-main/**', `${frameworkDirectory.replaceAll('\\', '/')}/**`],
    },
    proxy: {
      '/api': `http://127.0.0.1:${port}`,
    },
  },
});
