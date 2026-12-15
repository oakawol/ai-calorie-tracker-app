const fs = require('node:fs');
const path = require('node:path');
const base = require('./app.json');

module.exports = () => {
  const expo = JSON.parse(JSON.stringify(base.expo));
  const googleServicesFile = path.join(__dirname, 'google-services.json');
  if (fs.existsSync(googleServicesFile)) {
    expo.android = { ...expo.android, googleServicesFile: './google-services.json' };
  }
  expo.ios = {
    ...expo.ios,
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
