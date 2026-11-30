import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['engine/src/**/*.test.ts', 'corpus/src/**/*.test.ts', 'server/src/**/*.test.ts', 'client/src/lib/**/*.test.ts'],
    environment: 'node',
  },
  resolve: {
    alias: {
      '@mahjong/engine': new URL('./engine/src/index.ts', import.meta.url).pathname,
      '@mahjong/shared': new URL('./shared/src/index.ts', import.meta.url).pathname,
    },
  },
});
