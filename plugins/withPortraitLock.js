const { withAndroidManifest, withInfoPlist } = require('@expo/config-plugins');

// Portrait lock on every screen. The chat was seen rotated and squeezed in
// landscape on Android even though app.json says orientation portrait.
// app.json alone only reaches the generated MainActivity and the iPhone
// plist. This plugin hardens both native sides so the next native build
// cannot drift.
// Android: MainActivity gets explicit portrait plus resizeableActivity
// false so split screen cannot squeeze the layout sideways. Launcher
// activity aliases inherit orientation from their target activity.
// iOS: iPhone and iPad orientation lists are portrait only and full
// screen is required so iPad multitasking cannot override the lock.
// Camera and fullscreen video keep their own native activities and are
// not touched here.
function withPortraitLock(config) {
  config = withAndroidManifest(config, cfg => {
    const app = cfg.modResults.manifest.application[0];
    for (const activity of app.activity || []) {
      if (activity.$['android:name'] === '.MainActivity') {
        activity.$['android:screenOrientation'] = 'portrait';
        activity.$['android:resizeableActivity'] = 'false';
      }
    }
    return cfg;
  });
  config = withInfoPlist(config, cfg => {
    cfg.modResults.UISupportedInterfaceOrientations = [
      'UIInterfaceOrientationPortrait',
    ];
    cfg.modResults['UISupportedInterfaceOrientations~ipad'] = [
      'UIInterfaceOrientationPortrait',
    ];
    cfg.modResults.UIRequiresFullScreen = true;
    return cfg;
  });
  return config;
}

module.exports = withPortraitLock;
