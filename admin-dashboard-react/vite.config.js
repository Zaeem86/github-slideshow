import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' so the built files work from any folder (and as a hosted preview).
// Two pages: index.html (Halo, glass sidebar) and orbit.html (Orbit, bento + dock).
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { rollupOptions: { input: { main: 'index.html', orbit: 'orbit.html' } } }
});
