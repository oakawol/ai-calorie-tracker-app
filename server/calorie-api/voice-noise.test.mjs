import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  afftdnFilter, cleanChatVoiceNote, escapeFfmpegFilterPath,
  rnnoiseFilter, voiceNoisePlan,
} from './voice-noise.mjs';

test('plan prefers deepfilternet then rnnoise then afftdn', () => {
  const both = voiceNoisePlan({}, () => true);
  assert.equal(both.engine, 'deepfilternet');
  const rnnoiseOnly = voiceNoisePlan(
    { VOICE_NOISE_DEEPFILTER_BIN: '/missing/deep-filter' },
    candidate => candidate.endsWith('.rnnn'),
  );
  assert.equal(rnnoiseOnly.engine, 'rnnoise');
  const neither = voiceNoisePlan({}, () => false);
  assert.equal(neither.engine, 'afftdn');
  const off = voiceNoisePlan({ VOICE_NOISE_REDUCTION: 'off' }, () => true);
  assert.equal(off.enabled, false);
  assert.equal(off.engine, 'off');
});

test('filter paths are escaped for ffmpeg', () => {
  assert.equal(escapeFfmpegFilterPath("C:\\models\\a'b.rnnn"), "C\\:\\\\models\\\\a\\'b.rnnn");
  assert.match(rnnoiseFilter('/srv/models/rnnoise-std.rnnn'), /^highpass=f=65,arnndn=m='\/srv\/models\/rnnoise-std\.rnnn'$/);
  assert.match(afftdnFilter(), /^highpass=f=65,afftdn=/);
});

test('cleaning falls back to rnnoise and deletes temp files', async () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-noise-test-'));
  const sourcePath = path.join(workDir, 'source.m4a');
  fs.writeFileSync(sourcePath, Buffer.alloc(4096, 1));
  const calls = [];
  const runCommand = async (command, args) => {
    calls.push([command, args]);
    if (command.endsWith('deep-filter')) throw new Error('binary failed');
    const output = args[args.length - 1];
    fs.writeFileSync(output, Buffer.alloc(8192, 2));
  };
  const plan = {
    enabled: true,
    deepFilterBin: '/srv/bin/deep-filter',
    deepFilterAvailable: true,
    modelPath: '/srv/models/rnnoise-std.rnnn',
    rnnoiseAvailable: true,
    attenLimDb: 30,
    engine: 'deepfilternet',
  };
  const result = await cleanChatVoiceNote({ sourcePath, workDir, plan, durationMs: 18000, runCommand });
  assert.equal(result.engine, 'rnnoise');
  assert.equal(fs.existsSync(result.cleanedPath), true);
  const leftovers = fs.readdirSync(workDir).filter(name => name.startsWith('voice-noise-') || name.startsWith('voice-deepfilter-'));
  assert.deepEqual(leftovers, []);
  assert.equal(calls.length, 3);
  fs.rmSync(workDir, { recursive: true, force: true });
});

test('cleaning throws when every engine fails so original can be delivered', async () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-noise-test-'));
  const sourcePath = path.join(workDir, 'source.m4a');
  fs.writeFileSync(sourcePath, Buffer.alloc(4096, 1));
  let decodeDone = false;
  const runCommand = async (command, args) => {
    if (!decodeDone) {
      decodeDone = true;
      fs.writeFileSync(args[args.length - 1], Buffer.alloc(8192, 2));
      return;
    }
    throw new Error('engine failed');
  };
  const plan = {
    enabled: true,
    deepFilterBin: '/missing/deep-filter',
    deepFilterAvailable: false,
    modelPath: '/srv/models/rnnoise-std.rnnn',
    rnnoiseAvailable: true,
    attenLimDb: 30,
    engine: 'rnnoise',
  };
  await assert.rejects(
    cleanChatVoiceNote({ sourcePath, workDir, plan, durationMs: 5000, runCommand }),
    /rnnoise engine failed; afftdn engine failed/,
  );
  assert.deepEqual(fs.readdirSync(workDir), ['source.m4a']);
  fs.rmSync(workDir, { recursive: true, force: true });
});
