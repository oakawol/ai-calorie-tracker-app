const fs = require('node:fs');
const path = require('node:path');
const base = require('./app.json');
const appVersion = require('./shared/appVersion.json');

module.exports = () => {
  const expo = JSON.parse(JSON.stringify(base.expo));
  expo.version = appVersion.otaVersion;
  expo.extra = {
    ...(expo.extra || {}),
    appVersion,
  };
  const googleServicesFile = path.join(__dirname, 'google-services.json');
  if (fs.existsSync(googleServicesFile)) {
    expo.android = { ...expo.android, googleServicesFile: './google-services.json' };
  }
  expo.android = {
    ...expo.android,
    versionCode: appVersion.nativeBuild,
  };
  expo.ios = {
    ...expo.ios,
    buildNumber: String(appVersion.nativeBuild),
    entitlements: {
      ...(expo.ios?.entitlements || {}),
      'aps-environment': process.env.APNS_ENV === 'sandbox' ? 'development' : 'production',
    },
    infoPlist: {
      ...(expo.ios?.infoPlist || {}),
      UIBackgroundModes: Array.from(new Set([
        ...((expo.ios?.infoPlist || {}).UIBackgroundModes || []),
        'remote-notification',
      ])),
    },
  };
  return { expo };
};
