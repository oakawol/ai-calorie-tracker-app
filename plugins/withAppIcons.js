const { withAndroidManifest, withDangerousMod, withInfoPlist, withXcodeProject } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const ICONS = [
  'default', 'diwali', 'holi', 'eid', 'christmas', 'new-year', 'independence-day', 'republic-day', 'raksha-bandhan', 'janmashtami', 'navratri', 'halloween', 'mango-summer', 'monsoon', 'winter', 'makar-sankranti', 'lohri', 'pongal', 'basant-panchami', 'maha-shivratri', 'ram-navami', 'hanuman-jayanti', 'ganesh-chaturthi', 'durga-puja', 'dussehra', 'valentine', 'ramadan', 'eid-al-adha',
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

  config = withDangerousMod(config, ['ios', async cfg => {
    const source = path.join(cfg.modRequest.projectRoot, 'plugins', 'app-icons-ios');
    const projectName = cfg.modRequest.projectName;
    const target = path.join(cfg.modRequest.platformProjectRoot, projectName, 'Images.xcassets');
    fs.mkdirSync(target, { recursive: true });
    fs.cpSync(source, target, { recursive: true });
    const primarySource = path.join(source, 'default.appiconset');
    const primaryTarget = path.join(target, 'AppIcon.appiconset');
    fs.rmSync(primaryTarget, { recursive: true, force: true });
    fs.cpSync(primarySource, primaryTarget, { recursive: true });
    fs.rmSync(path.join(target, 'default.appiconset'), { recursive: true, force: true });
    return cfg;
  }]);
  config = withInfoPlist(config, cfg => {
    const alternate = {};
    for (const slug of ICONS.filter(item => item !== 'default')) {
      alternate[slug] = { CFBundleIconFiles: [slug], UIPrerenderedIcon: false };
    }
    cfg.modResults.CFBundleIcons = {
      ...(cfg.modResults.CFBundleIcons || {}),
      CFBundleAlternateIcons: alternate,
    };
    if (cfg.modResults['CFBundleIcons~ipad']) {
      cfg.modResults['CFBundleIcons~ipad'] = {
        ...cfg.modResults['CFBundleIcons~ipad'],
        CFBundleAlternateIcons: alternate,
      };
    }
    return cfg;
  });
  config = withXcodeProject(config, cfg => {
    const alternate = ICONS.filter(item => item !== 'default').join(' ');
    const configurations = cfg.modResults.pbxXCBuildConfigurationSection();
    for (const key of Object.keys(configurations)) {
      const item = configurations[key];
      if (!item || typeof item !== 'object' || !item.buildSettings) continue;
      if (!item.buildSettings.ASSETCATALOG_COMPILER_APPICON_NAME) continue;
      item.buildSettings.ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES = `"${alternate}"`;
      item.buildSettings.ASSETCATALOG_COMPILER_INCLUDE_ALL_APPICON_ASSETS = 'YES';
    }
    return cfg;
  });
  return config;
}
module.exports = withAppIcons;
module.exports.ICONS = ICONS;
