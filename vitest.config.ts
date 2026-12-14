import { defineConfig } from 'vitest/config';
import path from 'node:path';
export default defineConfig({
  define: { __DEV__: 'false' },
  resolve: { alias: [
    { find: /^react-native$/, replacement: path.resolve(__dirname, 'tests/mocks/react-native.ts') },
    { find: /^@react-native-async-storage\/async-storage$/, replacement: path.resolve(__dirname, 'tests/mocks/async-storage.ts') },
    { find: /^expo-secure-store$/, replacement: path.resolve(__dirname, 'tests/mocks/expo-secure-store.ts') },
  ] },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
