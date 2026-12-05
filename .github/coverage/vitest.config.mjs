import { defineConfig } from 'vitest/config';
import base from '../../vite.config.ts';
export default defineConfig({
  ...base,
  test: { ...base.test, include: ['src/**/*.test.ts', '.github/coverage/*.test.mjs'] },
});
