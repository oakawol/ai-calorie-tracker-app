const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
module.exports = defineConfig([
  expoConfig,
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
  { ignores: ['dist/**', 'dist-ios/**', 'server/supabase/functions/**', 'supabase/functions/**', '.expo/**', 'playwright-report/**', 'reshape-ios/**', '.scaffold-backup/**', 'android/**', 'ios/**'] },
]);
