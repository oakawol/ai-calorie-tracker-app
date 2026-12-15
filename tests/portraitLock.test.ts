import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);

describe('portrait lock', () => {
  it('keeps portrait orientation and the lock plugin in app config', () => {
    const config = JSON.parse(readFileSync('app.json', 'utf8')).expo;
    expect(config.orientation).toBe('portrait');
    expect(config.plugins).toContain('./plugins/withPortraitLock.js');
  });

  it('locks MainActivity and both iOS orientation lists to portrait', async () => {
    const withPortraitLock = require('../plugins/withPortraitLock.js');
    const config = withPortraitLock({ name: 'test', slug: 'test' });

    const manifest = {
      manifest: {
        application: [{
          activity: [
            { $: { 'android:name': '.MainActivity' } },
            { $: { 'android:name': 'expo.modules.video.FullscreenPlayerActivity' } },
          ],
        }],
      },
    };
    const androidMod = config.mods.android.manifest;
    const androidResult = await androidMod({ modResults: manifest });
    const activities = androidResult.modResults.manifest.application[0].activity;
    expect(activities[0].$['android:screenOrientation']).toBe('portrait');
    expect(activities[0].$['android:resizeableActivity']).toBe('false');
    expect(activities[1].$['android:screenOrientation']).toBeUndefined();

    const iosMod = config.mods.ios.infoPlist;
    const iosResult = await iosMod({ modResults: {} });
    expect(iosResult.modResults.UISupportedInterfaceOrientations).toEqual([
      'UIInterfaceOrientationPortrait',
    ]);
    expect(iosResult.modResults['UISupportedInterfaceOrientations~ipad']).toEqual([
      'UIInterfaceOrientationPortrait',
    ]);
    expect(iosResult.modResults.UIRequiresFullScreen).toBe(true);
  });
});
