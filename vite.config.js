import { defineConfig } from 'vite';

// Usa public/ como raíz visual sin transformar ni empaquetar el HTML.
export default defineConfig({
  root: 'public',
  publicDir: false,
  server: {
    port: 5173,
  },
  preview: {
    port: 4173,
  },
});
