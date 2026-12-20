#!/usr/bin/env node
/**
 * Publish a self hosted Expo Updates bundle for Oakawol Calorie Tracker.
 *
 * Default run only prepares a local publish tree and prints upload commands.
 * Nothing is uploaded unless --upload <user@host:/remote/updates/dir> is
 * passed explicitly. No secrets are read or needed here.
 *
 *   node scripts/publish-ota.mjs --message "Fix scanner copy"
 *   node scripts/publish-ota.mjs --skip-export --export-dir .ota-export
 *   node scripts/publish-ota.mjs --upload ubuntu@ORACLE_HOST:/home/ubuntu/apps/calorie-api/data/updates
 *
 * Server layout produced (matches server/calorie-api/server.mjs):
 *   <out>/production/1.0.0/ios/manifest.json
 *   <out>/production/1.0.0/android/manifest.json
 *   <out>/assets/<updateId>/<md5>.<ext>
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
function argValue(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}
const skipExport = args.includes('--skip-export');
const exportDir = path.resolve(root, argValue('--export-dir', '.ota-export'));
const outDir = path.resolve(root, argValue('--out', '.ota-publish'));
const baseUrl = argValue('--base-url', process.env.OTA_PUBLIC_BASE_URL || 'https://oakawol.online/calorie-api/updates').replace(/\/+$/, '');
const channel = argValue('--channel', 'production');
const message = argValue('--message', '');
const uploadTarget = argValue('--upload', '');
const maxWorkers = argValue('--max-workers', process.env.OTA_MAX_WORKERS || '');
const checkLiveVersion = Boolean(uploadTarget) || args.includes('--check-live-version');
const skipLiveVersionCheck = args.includes('--skip-live-version-check');

const appJson = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
const appVersion = JSON.parse(fs.readFileSync(path.join(root, 'shared/appVersion.json'), 'utf8'));
const runtimeVersion = argValue('--runtime', appJson.expo?.runtimeVersion);
if (typeof runtimeVersion !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(runtimeVersion)) {
  console.error('app.json expo.runtimeVersion must be a stable string such as "1.0.0" for self hosted OTA.');
  process.exit(1);
}
if (!/^https:\/\//.test(baseUrl) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(`${baseUrl}/`)) {
  console.error('--base-url must be https (localhost http is allowed for local testing).');
  process.exit(1);
}

function parseVersion(value) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(value || ''));
  return match ? match.slice(1).map(Number) : null;
}

function compareVersions(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) return 0;
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

const nativeParts = parseVersion(appVersion.nativeVersion);
const otaParts = parseVersion(appVersion.otaVersion);
if (!nativeParts || !otaParts || nativeParts[2] !== 0 || nativeParts[0] !== otaParts[0] || nativeParts[1] !== otaParts[1] || appVersion.nativeBuild !== nativeParts[1] + 1) {
  console.error('shared/appVersion.json does not follow the app version scheme.');
  process.exit(1);
}

function manifestVersion(manifest) {
  return manifest?.metadata?.appVersion
    || manifest?.extra?.appVersion?.otaVersion
    || manifest?.extra?.expoClient?.extra?.appVersion?.otaVersion
    || manifest?.extra?.expoClient?.version
    || null;
}

async function assertVersionIsNewerThanLive() {
  if (!checkLiveVersion || skipLiveVersionCheck) return;
  for (const platform of ['ios', 'android']) {
    let response;
    try {
      response = await fetch(`${baseUrl}/manifest`, {
        headers: {
          Accept: 'application/expo+json',
          'Expo-Platform': platform,
          'Expo-Runtime-Version': runtimeVersion,
          'Expo-Channel-Name': channel,
          'Expo-Protocol-Version': '1',
        },
      });
    } catch {
      console.error('Live OTA version check could not finish. Refusing to upload without proof that the version increased.');
      process.exit(1);
    }
    if (response.status === 204) continue;
    if (!response.ok) {
      console.error(`Live OTA version check failed for ${platform} with HTTP ${response.status}.`);
      process.exit(1);
    }
    const liveVersion = manifestVersion(await response.json().catch(() => null));
    if (liveVersion && compareVersions(appVersion.otaVersion, liveVersion) <= 0) {
      console.error(`OTA version ${appVersion.otaVersion} is not newer than live ${platform} version ${liveVersion}.`);
      console.error('Run npm run version:ota and commit the version files before publishing.');
      process.exit(1);
    }
  }
}

await assertVersionIsNewerThanLive();

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, { cwd: root, stdio: options.capture ? 'pipe' : 'inherit', encoding: 'utf8', shell: process.platform === 'win32' });
  if (result.status !== 0) {
    if (options.capture) process.stderr.write(result.stderr || '');
    console.error(`Command failed: ${command} ${commandArgs.join(' ')}`);
    process.exit(result.status || 1);
  }
  return result.stdout || '';
}

if (!skipExport) {
  fs.rmSync(exportDir, { recursive: true, force: true });
  run('npx', ['expo', 'export', '--platform', 'ios', '--platform', 'android', '--output-dir', exportDir, ...(maxWorkers ? ['--max-workers', maxWorkers] : [])]);
}
const metadataPath = path.join(exportDir, 'metadata.json');
if (!fs.existsSync(metadataPath)) {
  console.error(`No metadata.json in ${exportDir}. Run without --skip-export first.`);
  process.exit(1);
}
const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
const expoClient = JSON.parse(run('npx', ['expo', 'config', '--type', 'public', '--json'], { capture: true }));

const CONTENT_TYPES = {
  js: 'application/javascript', hbc: 'application/javascript', json: 'application/json',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  svg: 'image/svg+xml', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'video/mp4',
};
const md5 = buffer => crypto.createHash('md5').update(buffer).digest('hex');
// Expo Updates protocol: asset hash is base64url SHA-256 without padding.
const sha256Base64Url = buffer => crypto.createHash('sha256').update(buffer).digest('base64url').replace(/=+$/, '');

function publishAsset(updateId, relativePath, extHint, isLaunchAsset = false) {
  const source = path.join(exportDir, relativePath);
  const buffer = fs.readFileSync(source);
  const key = md5(buffer);
  const ext = String(extHint || path.extname(relativePath).slice(1) || (isLaunchAsset ? 'bundle' : 'bin')).toLowerCase().replace(/^\./, '');
  const fileName = isLaunchAsset ? `${key}.${ext}` : `${key}.${ext}`;
  const destination = path.join(outDir, 'assets', updateId, fileName);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, buffer);
  const asset = {
    hash: sha256Base64Url(buffer),
    key,
    contentType: CONTENT_TYPES[ext] || 'application/octet-stream',
    url: `${baseUrl}/assets/${updateId}/${fileName}`,
  };
  // fileExtension is ignored for the launch asset and should be omitted.
  if (!isLaunchAsset) asset.fileExtension = `.${ext}`;
  return asset;
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
// iOS date parsing in expo-updates is happiest with +00:00 instead of Z.
const createdAt = new Date().toISOString().replace('Z', '+00:00');
const published = {};
// Guard against incomplete exports. A partial export once shipped without
// the primary logo asset and Android showed a blank logo box everywhere.
// A healthy export carries well over eighty assets on each platform.
const REQUIRED_ASSET_KEY = md5(fs.readFileSync(path.join(root, 'assets/app-icons/thumbs/default.webp')));
const MIN_ASSETS_PER_PLATFORM = 55;

for (const platform of ['ios', 'android']) {
  const fileMetadata = metadata.fileMetadata?.[platform];
  if (!fileMetadata?.bundle) {
    console.error(`metadata.json has no ${platform} bundle. Export both platforms before publishing.`);
    process.exit(1);
  }
  const updateId = crypto.randomUUID();
  const launchAsset = publishAsset(updateId, fileMetadata.bundle, path.extname(fileMetadata.bundle).slice(1), true);
  const seen = new Set();
  const assets = [];
  for (const entry of fileMetadata.assets || []) {
    const relativePath = typeof entry === 'string' ? entry : entry.path;
    const ext = typeof entry === 'string' ? undefined : entry.ext;
    if (!relativePath) continue;
    const asset = publishAsset(updateId, relativePath, ext);
    if (seen.has(asset.key)) continue;
    seen.add(asset.key);
    assets.push(asset);
  }
  if (!seen.has(REQUIRED_ASSET_KEY)) {
    console.error(`${platform} export is missing the primary logo asset. Refusing to publish an incomplete update.`);
    process.exit(1);
  }
  if (assets.length < MIN_ASSETS_PER_PLATFORM) {
    console.error(`${platform} export has only ${assets.length} assets. Refusing to publish an incomplete update.`);
    process.exit(1);
  }
  const manifest = {
    id: updateId,
    createdAt,
    runtimeVersion,
    launchAsset,
    assets,
    metadata: {
      channel,
      appVersion: appVersion.otaVersion,
      nativeVersion: appVersion.nativeVersion,
      nativeBuild: appVersion.nativeBuild,
      ...(message ? { message } : {}),
    },
    extra: {
      expoClient,
      appVersion,
      scopeKey: new URL(baseUrl).origin,
    },
  };
  const manifestDir = path.join(outDir, channel, runtimeVersion, platform);
  fs.mkdirSync(manifestDir, { recursive: true });
  fs.writeFileSync(path.join(manifestDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  published[platform] = { id: updateId, appVersion: appVersion.otaVersion, assets: assets.length, launchAsset: launchAsset.url };
  console.log(`${platform}: version ${appVersion.otaVersion} update ${updateId} with ${assets.length} assets`);
}

let gitCommit = '';
try { gitCommit = run('git', ['rev-parse', 'HEAD'], { capture: true }).trim(); } catch { /* not required */ }
fs.writeFileSync(path.join(outDir, 'publish-info.json'), `${JSON.stringify({
  createdAt, channel, runtimeVersion, appVersion, baseUrl, message, gitCommit, published,
}, null, 2)}\n`);

const remoteDir = process.env.OTA_REMOTE_DIR || '/home/ubuntu/apps/calorie-api/data/updates';
const sshTarget = process.env.OTA_SSH_TARGET || 'ubuntu@ORACLE_HOST';
if (uploadTarget) {
  const splitAt = uploadTarget.indexOf(':');
  if (splitAt < 1) { console.error('--upload must look like user@host:/remote/updates/dir'); process.exit(1); }
  const host = uploadTarget.slice(0, splitAt);
  const remote = uploadTarget.slice(splitAt + 1).replace(/\/+$/, '');
  await assertVersionIsNewerThanLive();
  // Assets first, manifests last, so a phone never sees a manifest whose
  // bundle is not on the server yet. Never delete old assets: a phone may
  // still be downloading an older update.
  run('ssh', [host, `mkdir -p ${remote}/assets ${remote}/${channel}`]);
  run('rsync', ['-az', `${path.join(outDir, 'assets')}/`, `${host}:${remote}/assets/`]);
  run('rsync', ['-az', `${path.join(outDir, channel)}/`, `${host}:${remote}/${channel}/`]);
  console.log(`Uploaded to ${uploadTarget}. Verify: curl -s ${baseUrl.replace(/\/updates$/, '')}/health`);
} else {
  console.log(`\nPublish tree ready in ${path.relative(root, outDir)}/. Nothing was uploaded.`);
  console.log('Upload assets first, then manifests (replace ORACLE_HOST and the remote dir if yours differ):');
  console.log(`  ssh ${sshTarget} "mkdir -p ${remoteDir}/assets ${remoteDir}/${channel}"`);
  console.log(`  rsync -az ${path.relative(root, outDir)}/assets/ ${sshTarget}:${remoteDir}/assets/`);
  console.log(`  rsync -az ${path.relative(root, outDir)}/${channel}/ ${sshTarget}:${remoteDir}/${channel}/`);
  console.log('Or rerun with: --upload ubuntu@ORACLE_HOST:/home/ubuntu/apps/calorie-api/data/updates');
  console.log(`Then verify: curl -s https://oakawol.online/calorie-api/health`);
}
