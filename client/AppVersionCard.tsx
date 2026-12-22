import React from 'react';
import { Text, View } from 'react-native';
import * as Updates from 'expo-updates';
import { appVersionStatusLabel } from '../shared/appVersion';
import { getAppUpdateInfo } from '../src/services/appUpdates';
import { getInstalledAppVersion, getUpdateTargetVersion } from '../src/services/appVersion';
import { useAppTheme } from '../src/theme/ThemeContext';
import ThemeLogo from './ThemeLogo';
import { C, s } from './ui';

export function AppVersionCard() {
  const { isDark } = useAppTheme();
  const version = getInstalledAppVersion();
  const supported = getAppUpdateInfo().supported;
  const updates = Updates.useUpdates();
  const targetVersion = getUpdateTargetVersion(updates.downloadedUpdate) ?? getUpdateTargetVersion(updates.availableUpdate);
  const status = appVersionStatusLabel({
    supported,
    isChecking: updates.isChecking,
    isDownloading: updates.isDownloading,
    isUpdateAvailable: updates.isUpdateAvailable,
    isUpdatePending: updates.isUpdatePending,
    downloadError: updates.downloadError,
    targetVersion,
  });
  const rows = [
    { label: 'App version', value: version.appVersion, color: C.coral },
    { label: 'Native', value: version.nativeLabel, color: C.blue },
    { label: 'OTA version', value: version.otaVersion, color: C.green },
    { label: 'Status', value: status, color: C.purple },
  ];

  return (
    <View style={{ gap: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <ThemeLogo size={64} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} style={{ color: C.text, fontWeight: '900', fontSize: 20, lineHeight: 25, includeFontPadding: true }}>
            Oakawol Tracker
          </Text>
          <Text style={{ color: C.coral, fontWeight: '800', fontSize: 15, lineHeight: 20, includeFontPadding: true }}>
            {version.versionLabel}
          </Text>
        </View>
      </View>

      <View style={{ backgroundColor: C.cardInner, borderColor: C.line, borderWidth: 1, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 6 }}>
        {rows.map((row, index) => (
          <View
            key={row.label}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              minHeight: 42,
              borderBottomWidth: index === rows.length - 1 ? 0 : 1,
              borderBottomColor: C.line,
            }}
          >
            <View style={{ width: 9, height: 9, borderRadius: 999, backgroundColor: row.color, flexShrink: 0 }} />
            <Text style={{ color: C.text, fontWeight: '700', fontSize: 14, lineHeight: 19, flex: 1, minWidth: 0, includeFontPadding: true }}>
              {row.label}
            </Text>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={{ color: C.muted, fontWeight: '700', fontSize: 14, lineHeight: 19, textAlign: 'right', includeFontPadding: true }}>
              {row.value}
            </Text>
          </View>
        ))}
      </View>

      <View
        style={{
          backgroundColor: isDark ? '#0B1F14' : '#EFF8F3',
          borderColor: C.green,
          borderWidth: 1,
          borderRadius: 16,
          paddingHorizontal: 16,
          paddingVertical: 13,
          gap: 1,
        }}
      >
        <Text style={{ color: C.text, fontWeight: '900', fontSize: 15, lineHeight: 20, includeFontPadding: true }}>
          Splash and Settings
        </Text>
        <Text style={[s.sub, { color: C.muted }]}>always show the same version.</Text>
      </View>
    </View>
  );
}
