#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const versionPath = path.join(root, 'shared/appVersion.json');
const appPath = path.join(root, 'app.json');
const packagePath = path.join(root, 'package.json');
const mode = process.argv[2] || 'show';

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function parse(value) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(value || ''));
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

function format(value) {
  return `${value.major}.${value.minor}.${value.patch}`;
}

function validate(value) {
  const native = parse(value.nativeVersion);
  const ota = parse(value.otaVersion);
  if (!native || !ota || native.patch !== 0) throw new Error('App version data is invalid.');
  if (native.major !== ota.major || native.minor !== ota.minor) throw new Error('Native and OTA versions must share one minor version.');
  if (value.nativeBuild !== native.minor + 1) throw new Error('Native build must match the minor version.');
  return { native, ota };
}

function syncFiles(value) {
  writeJson(versionPath, value);
  const app = readJson(appPath);
  app.expo.version = value.otaVersion;
  app.expo.ios = { ...app.expo.ios, buildNumber: String(value.nativeBuild) };
  app.expo.android = { ...app.expo.android, versionCode: value.nativeBuild };
  writeJson(appPath, app);
  const packageJson = readJson(packagePath);
  packageJson.version = value.otaVersion;
  writeJson(packagePath, packageJson);
}

const current = readJson(versionPath);
const parsed = validate(current);

if (mode === 'show') {
  console.log(`App version ${current.otaVersion}`);
  console.log(`Native ${current.nativeVersion} Build ${current.nativeBuild}`);
  console.log(`OTA version ${current.otaVersion}`);
} else if (mode === 'ota') {
  const next = { ...current, otaVersion: format({ ...parsed.ota, patch: parsed.ota.patch + 1 }) };
  syncFiles(next);
  console.log(`OTA version ${current.otaVersion} to ${next.otaVersion}`);
} else if (mode === 'native') {
  const minor = Math.max(parsed.native.minor, parsed.ota.minor) + 1;
  const nativeVersion = format({ major: parsed.native.major, minor, patch: 0 });
  const next = { nativeVersion, nativeBuild: minor + 1, otaVersion: nativeVersion };
  syncFiles(next);
  console.log(`Native version ${current.nativeVersion} Build ${current.nativeBuild} to ${next.nativeVersion} Build ${next.nativeBuild}`);
} else if (mode === 'check-native') {
  if (parsed.ota.patch !== 0 || current.otaVersion !== current.nativeVersion) {
    console.error('Fresh IPA and APK need a native version bump first.');
    console.error('Run npm run version:native and commit the version files before building.');
    process.exit(1);
  }
  console.log(`Native version ${current.nativeVersion} Build ${current.nativeBuild} is ready.`);
} else {
  console.error('Use show or ota or native or check-native.');
  process.exit(1);
}
