import { defineConfig } from 'vitest/config';
import path from 'node:path';
export default defineConfig({
  resolve: { alias: { 'react-native': path.resolve(__dirname, 'tests/mocks/react-native.ts') } },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
