const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

const resolverExtensions = [
  '.android.ts',
  '.android.tsx',
  '.android.d.ts',
  '.android.js',
  '.android.jsx',
  '.ios.ts',
  '.ios.tsx',
  '.ios.d.ts',
  '.ios.js',
  '.ios.jsx',
  '.native.ts',
  '.native.tsx',
  '.native.d.ts',
  '.native.js',
  '.native.jsx',
  '.ts',
  '.tsx',
  '.d.ts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.node',
];

const resolverConditions = [
  'react-native',
  'types',
  'import',
  'require',
  'node',
  'default',
];

module.exports = defineConfig([
  expoConfig,
  {
    settings: {
      'import/resolver': {
        typescript: {
          alwaysTryTypes: true,
          conditionNames: resolverConditions,
          extensions: resolverExtensions,
          mainFields: ['react-native', 'types', 'typings', 'module', 'main'],
        },
        node: {
          conditions: resolverConditions,
          extensions: resolverExtensions,
          moduleDirectory: ['node_modules'],
        },
      },
    },
  },
  {
    files: ['**/*.cjs'],
    languageOptions: {
      globals: {
        __dirname: 'readonly',
        Buffer: 'readonly',
        console: 'readonly',
        process: 'readonly',
        require: 'readonly',
        module: 'writable',
        exports: 'writable',
      },
    },
  },
  { ignores: ['dist/**', 'dist-ios/**', '.expo/**', 'playwright-report/**', 'reshape-ios/**', '.scaffold-backup/**', 'android/**', 'ios/**'] },
]);
