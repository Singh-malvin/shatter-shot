import { defineConfig } from 'vite';

/**
 * Vite configuration for Shatter Shot.
 * `base` matches the GitHub Pages repository path (`/shatter-shot/`) so all
 * static models, Draco decoders, and Havok WASM files resolve cleanly online.
 */
export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? '/shatter-shot/',
  optimizeDeps: {
    // Havok loads a WASM binary at runtime; exclude it from esbuild pre-bundling.
    exclude: ['@babylonjs/havok'],
  },
  server: {
    port: 5173,
    open: false,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 3000,
  },
});
