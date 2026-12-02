import { defineConfig } from 'vite';

/**
 * Vite configuration for Shatter Shot (Phase 7 Optimized Chunking).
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
    chunkSizeWarningLimit: 3200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('@babylonjs/loaders')) return 'babylon-loaders';
          if (id.includes('@babylonjs/havok')) return 'babylon-havok';
          if (id.includes('@babylonjs/core')) return 'babylon-core';
          if (id.includes('socket.io-client') || id.includes('engine.io-client')) return 'multiplayer';
          return undefined;
        },
      },
    },
  },
});
