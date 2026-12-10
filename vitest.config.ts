import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: { '~': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    include: ['tests/terrain/**/*.test.ts', 'tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
