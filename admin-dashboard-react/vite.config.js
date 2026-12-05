import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' so the built files work from any folder (and as a hosted preview)
export default defineConfig({ plugins: [react()], base: './' });
