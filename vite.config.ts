import { defineConfig } from 'vite';

// No React plugin: esbuild compiles TSX with the automatic runtime.
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  // three.js goes in its own chunk (cached separately from game code).
  build: { chunkSizeWarningLimit: 800, rollupOptions: { output: { manualChunks: { three: ['three'] } } } },
  test: { environment: 'node', include: ['src/tests/**/*.test.ts'] },
} as Parameters<typeof defineConfig>[0]);
