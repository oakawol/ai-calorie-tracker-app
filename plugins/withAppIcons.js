const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const ICONS = [
  'default', 'theme-midnight-farm', 'theme-stardew-night', 'theme-parchment-day',
  'theme-matcha-forest', 'diwali', 'holi', 'eid', 'christmas', 'new-year',
  'independence-day', 'republic-day', 'raksha-bandhan', 'janmashtami', 'navratri',
  'halloween', 'birthday', 'mango-summer', 'monsoon', 'winter',
];
const aliasName = slug => `.icon.${slug.replace(/-/g, '_')}`;
const resourceName = slug => `@mipmap/ic_launcher_${slug.replace(/-/g, '_')}`;

function withAppIcons(config) {
  config = withDangerousMod(config, ['android', async cfg => {
    const source = path.join(cfg.modRequest.projectRoot, 'plugins', 'app-icons-res');
    const target = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res');
    fs.cpSync(source, target, { recursive: true });
    return cfg;
  }]);
  config = withAndroidManifest(config, cfg => {
    const app = cfg.modResults.manifest.application[0];
    app.$['android:label'] = 'Oakawol Tracker';
    const main = (app.activity || []).find(a => a.$['android:name'] === '.MainActivity');
    if (main && Array.isArray(main['intent-filter'])) {
      main['intent-filter'] = main['intent-filter'].filter(filter => {
        const actions = (filter.action || []).map(a => a.$['android:name']);
        const categories = (filter.category || []).map(c => c.$['android:name']);
        return !(actions.includes('android.intent.action.MAIN') && categories.includes('android.intent.category.LAUNCHER'));
      });
    }
    app['activity-alias'] = ICONS.map(slug => ({
      $: {
        'android:name': aliasName(slug),
        'android:enabled': slug === 'default' ? 'true' : 'false',
        'android:exported': 'true',
        'android:icon': resourceName(slug),
        'android:roundIcon': resourceName(slug),
        'android:label': 'Oakawol Tracker',
        'android:targetActivity': '.MainActivity',
      },
      'intent-filter': [{
        action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
        category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
      }],
    }));
    return cfg;
  });
  return config;
}
module.exports = withAppIcons;
module.exports.ICONS = ICONS;
