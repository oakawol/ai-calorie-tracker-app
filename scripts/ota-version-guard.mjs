export function parseVersion(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value);
  if (!match) return null;
  const parts = match.slice(1).map(Number);
  return parts.every(Number.isSafeInteger) ? parts : null;
}

export function compareVersions(left, right) {
  const a = parseVersion(left), b = parseVersion(right);
  if (!a || !b) throw new Error('Invalid OTA version');
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return Math.sign(a[i] - b[i]);
  }
  return 0;
}
export async function assertLiveOtaVersion({ baseUrl, runtimeVersion, channel, otaVersion, fetchImpl = fetch, timeoutMs = 15000 }) {
  if (!parseVersion(otaVersion)) throw new Error('Invalid local OTA version');
  for (const platform of ['ios', 'android']) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${baseUrl}/manifest`, {
        signal: controller.signal,
        headers: { Accept: 'application/expo+json', 'Expo-Platform': platform, 'Expo-Runtime-Version': runtimeVersion, 'Expo-Channel-Name': channel, 'Expo-Protocol-Version': '1' },
      });
      if (response.status === 204) continue;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const manifest = await response.json();
      const live = manifest?.metadata?.appVersion || manifest?.extra?.appVersion?.otaVersion ||
        manifest?.extra?.expoClient?.extra?.appVersion?.otaVersion || manifest?.extra?.expoClient?.version;
      if (!parseVersion(live) || manifest.runtimeVersion !== runtimeVersion ||
          (manifest.metadata?.channel != null && manifest.metadata.channel !== channel)) {
        throw new Error('Invalid or incompatible live manifest');
      }
      if (compareVersions(otaVersion, live) <= 0) throw new Error(`OTA version ${otaVersion} is not newer than live ${platform} version ${live}`);
    } catch (error) {
      throw new Error(`Live OTA version check could not finish for ${platform}. Refusing upload: ${error.message}`, { cause: error });
    } finally {
      clearTimeout(timer);
    }
  }
}
