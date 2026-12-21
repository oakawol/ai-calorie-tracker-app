const fs = require('fs');
const path = require('path');
const {
  AndroidConfig,
  withAndroidManifest,
  withDangerousMod,
  withEntitlementsPlist,
  withStringsXml,
  withXcodeProject,
} = require('@expo/config-plugins');

const APP_GROUP = 'group.app.reshape.nutrition.widget';
const WIDGET_NAME = 'OakawolWidget';
const WIDGET_BUNDLE_ID = 'app.reshape.nutrition.widget';

function copyFile(source, destination) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
}

function withIosWidgetFiles(config) {
  return withDangerousMod(config, [
    'ios',
    async cfg => {
      const sourceDir = path.join(cfg.modRequest.projectRoot, 'plugins/widget/ios');
      const targetDir = path.join(cfg.modRequest.platformProjectRoot, WIDGET_NAME);
      for (const file of ['OakawolWidget.swift', 'Info.plist', 'OakawolWidget.entitlements', 'OakawolLogo.png']) {
        copyFile(path.join(sourceDir, file), path.join(targetDir, file));
      }
      return cfg;
    },
  ]);
}

function withIosWidgetTarget(config) {
  config = withEntitlementsPlist(config, cfg => {
    const groups = cfg.modResults['com.apple.security.application-groups'] || [];
    cfg.modResults['com.apple.security.application-groups'] = [...new Set([...groups, APP_GROUP])];
    return cfg;
  });

  config = withXcodeProject(config, cfg => {
    const project = cfg.modResults;
    const existingEntry = Object.entries(project.pbxNativeTargetSection() || {})
      .find(([, target]) => target && typeof target === 'object' && String(target.name || '').includes(WIDGET_NAME));
    if (existingEntry) {
      const existingGroup = project.pbxGroupByName(WIDGET_NAME);
      const existingGroupUuid = Object.keys(project.hash.project.objects.PBXGroup || {})
        .find(uuid => project.hash.project.objects.PBXGroup[uuid] === existingGroup);
      project.addResourceFile('OakawolLogo.png', { target: existingEntry[0] }, existingGroupUuid);
      return cfg;
    }

    const target = project.addTarget(WIDGET_NAME, 'app_extension', WIDGET_NAME, WIDGET_BUNDLE_ID);
    project.addPbxGroup(
      ['OakawolWidget.swift', 'Info.plist', 'OakawolWidget.entitlements'],
      WIDGET_NAME,
      WIDGET_NAME
    );
    const mainGroup = project.getFirstProject().firstProject.mainGroup;
    const widgetGroup = project.pbxGroupByName(WIDGET_NAME);
    const mainGroupChildren = project.hash.project.objects.PBXGroup[mainGroup].children;
    const widgetGroupUuid = Object.keys(project.hash.project.objects.PBXGroup)
      .find(uuid => project.hash.project.objects.PBXGroup[uuid] === widgetGroup);
    if (widgetGroupUuid && !mainGroupChildren.some(child => child.value === widgetGroupUuid)) {
      mainGroupChildren.push({ value: widgetGroupUuid, comment: WIDGET_NAME });
    }

    project.addBuildPhase(
      [`${WIDGET_NAME}/OakawolWidget.swift`],
      'PBXSourcesBuildPhase',
      'Sources',
      target.uuid
    );
    project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);
    project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', target.uuid);
    project.addResourceFile('OakawolLogo.png', { target: target.uuid }, widgetGroupUuid);

    const configurations = project.pbxXCBuildConfigurationSection();
    for (const key of Object.keys(configurations)) {
      const item = configurations[key];
      if (!item || typeof item !== 'object' || !item.buildSettings) continue;
      if (item.buildSettings.PRODUCT_BUNDLE_IDENTIFIER !== `"${WIDGET_BUNDLE_ID}"`) continue;
      Object.assign(item.buildSettings, {
        ASSETCATALOG_COMPILER_GENERATE_SWIFT_ASSET_SYMBOL_EXTENSIONS: 'YES',
        CLANG_ENABLE_MODULES: 'YES',
        CODE_SIGN_ENTITLEMENTS: `${WIDGET_NAME}/OakawolWidget.entitlements`,
        CODE_SIGN_STYLE: 'Automatic',
        CURRENT_PROJECT_VERSION: '1',
        GENERATE_INFOPLIST_FILE: 'NO',
        INFOPLIST_FILE: `${WIDGET_NAME}/Info.plist`,
        IPHONEOS_DEPLOYMENT_TARGET: '17.0',
        LD_RUNPATH_SEARCH_PATHS: '"$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks"',
        MARKETING_VERSION: '1.0.0',
        PRODUCT_BUNDLE_IDENTIFIER: WIDGET_BUNDLE_ID,
        PRODUCT_NAME: `"${WIDGET_NAME}"`,
        SKIP_INSTALL: 'YES',
        SWIFT_EMIT_LOC_STRINGS: 'YES',
        SWIFT_VERSION: '5.0',
        TARGETED_DEVICE_FAMILY: '"1,2"',
      });
    }
    return cfg;
  });

  return withIosWidgetFiles(config);
}

function withAndroidWidgetFiles(config) {
  return withDangerousMod(config, [
    'android',
    async cfg => {
      const root = cfg.modRequest.projectRoot;
      const androidRoot = cfg.modRequest.platformProjectRoot;
      const sourceDir = path.join(root, 'plugins/widget/android');
      const packageDir = path.join(androidRoot, 'app/src/main/java/app/reshape/nutrition');
      copyFile(path.join(sourceDir, 'OakawolWidgetProvider.kt'), path.join(packageDir, 'OakawolWidgetProvider.kt'));
      copyFile(
        path.join(sourceDir, 'oakawol_widget.xml'),
        path.join(androidRoot, 'app/src/main/res/layout/oakawol_widget.xml')
      );
      copyFile(
        path.join(sourceDir, 'oakawol_widget_info.xml'),
        path.join(androidRoot, 'app/src/main/res/xml/oakawol_widget_info.xml')
      );
      copyFile(
        path.join(sourceDir, 'oakawol_logo.png'),
        path.join(androidRoot, 'app/src/main/res/drawable/oakawol_logo.png')
      );
      for (const file of [
        'oakawol_widget_background.xml',
        'oakawol_widget_background_light.xml',
        'oakawol_widget_button.xml',
        'oakawol_widget_button_light.xml',
        'oakawol_widget_button_dark.xml',
        'oakawol_ring_blue.xml',
        'oakawol_ring_blue_light.xml',
        'oakawol_ring_orange.xml',
        'oakawol_ring_orange_light.xml',
        'oakawol_ring_green.xml',
        'oakawol_ring_green_light.xml',
        'oakawol_avatar_female.xml',
        'oakawol_avatar_male.xml',
      ]) {
        copyFile(path.join(sourceDir, file), path.join(androidRoot, 'app/src/main/res/drawable', file));
      }
      return cfg;
    },
  ]);
}

function withAndroidWidget(config) {
  config = withStringsXml(config, cfg => {
    cfg.modResults = AndroidConfig.Strings.setStringItem(
      [{ $: { name: 'oakawol_widget_description' }, _: 'Calories protein and fiber left today' }],
      cfg.modResults
    );
    return cfg;
  });

  config = withAndroidManifest(config, cfg => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    app.receiver = app.receiver || [];
    const name = '.OakawolWidgetProvider';
    if (!app.receiver.some(receiver => receiver.$?.['android:name'] === name)) {
      app.receiver.push({
        $: {
          'android:name': name,
          'android:exported': 'true',
          'android:label': 'Oakawol Calories',
        },
        'intent-filter': [
          { action: [{ $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } }] },
        ],
        'meta-data': [
          {
            $: {
              'android:name': 'android.appwidget.provider',
              'android:resource': '@xml/oakawol_widget_info',
            },
          },
        ],
      });
    }
    return cfg;
  });

  return withAndroidWidgetFiles(config);
}

module.exports = function withOakawolWidget(config) {
  config = withIosWidgetTarget(config);
  config = withAndroidWidget(config);
  return config;
};
