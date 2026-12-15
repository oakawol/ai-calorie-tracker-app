const { AndroidConfig, withAndroidManifest, withEntitlementsPlist, withGradleProperties, withInfoPlist } = require('@expo/config-plugins');

// Classify the app as health and fitness on both systems.
// Android: Health Connect queries. AAPT has no health appCategory value.
// iOS: App Store category healthcare fitness plus HealthKit entitlement.
function withHealthCategory(config) {
  config = withAndroidManifest(config, cfg => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    // Android appCategory has no health value in AAPT. Health class comes
    // from Health Connect permissions plus the Play health declaration.
    delete app.$['android:appCategory'];
    const manifest = cfg.modResults.manifest;
    manifest.queries = manifest.queries || [];
    const hasHealthConnectQuery = manifest.queries.some(q =>
      (q.package || []).some(p => p.$?.['android:name'] === 'com.google.android.apps.healthdata'));
    if (!hasHealthConnectQuery) {
      manifest.queries.push({ package: [{ $: { 'android:name': 'com.google.android.apps.healthdata' } }] });
    }
    return cfg;
  });
  config = withGradleProperties(config, cfg => {
    // Ship arm64 only. Modern phones are arm64 and the other three ABIs
    // added about 72 MB of native libraries nobody installs.
    cfg.modResults = cfg.modResults.filter(item => !(item.type === 'property' && item.key === 'reactNativeArchitectures'));
    cfg.modResults.push({ type: 'property', key: 'reactNativeArchitectures', value: 'arm64-v8a' });
    return cfg;
  });
  config = withInfoPlist(config, cfg => {
    cfg.modResults.LSApplicationCategoryType = 'public.app-category.healthcare-fitness';
    return cfg;
  });
  config = withEntitlementsPlist(config, cfg => {
    cfg.modResults['com.apple.developer.healthkit'] = true;
    cfg.modResults['com.apple.developer.healthkit.background-delivery'] = true;
    return cfg;
  });
  return config;
}

module.exports = withHealthCategory;
