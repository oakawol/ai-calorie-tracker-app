const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
module.exports = defineConfig([expoConfig, { ignores: ['dist/**', 'dist-ios/**', 'server/supabase/functions/**', 'supabase/functions/**', '.expo/**', 'playwright-report/**', 'reshape-ios/**', '.scaffold-backup/**'] }]);
