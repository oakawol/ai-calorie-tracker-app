// Server side noise reduction for chat voice notes only.
// AI Coach voice and food voice recording never pass through here.
//
// Benchmark with synthesized speech plus fan traffic echo
// and hum noise. Input SNR minus 0.34 dB and pause noise minus 17.4 dBFS.
// DeepFilterNet with post filter reached SNR 4.41 dB and pause noise
// minus 41.4 dBFS. RNNoise standard model reached SNR 1.84 dB and pause
// noise minus 37.4 dBFS and ran much faster. FFT denoise alone barely
// changed the result. Quality order is DeepFilterNet then RNNoise then
// FFT denoise then the untouched original voice note.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

export const VOICE_NOISE_MODEL_PATH = path.join(MODULE_DIR, 'models', 'rnnoise-std.rnnn');
export const VOICE_NOISE_DEEPFILTER_DEFAULT = path.join(MODULE_DIR, 'bin', 'deep-filter');

export function voiceNoisePlan(env = process.env, exists = fs.existsSync) {
  const disabled = String(env.VOICE_NOISE_REDUCTION || '').toLowerCase() === 'off';
  const deepFilterBin = env.VOICE_NOISE_DEEPFILTER_BIN || VOICE_NOISE_DEEPFILTER_DEFAULT;
  const modelPath = env.VOICE_NOISE_RNN_MODEL || VOICE_NOISE_MODEL_PATH;
  const attenLimDb = Math.min(60, Math.max(6, Number(env.VOICE_NOISE_ATTEN_LIM_DB || 30) || 30));
  return {
    enabled: !disabled,
    deepFilterBin,
    deepFilterAvailable: !disabled && exists(deepFilterBin),
    modelPath,
    rnnoiseAvailable: !disabled && exists(modelPath),
    attenLimDb,
    engine: disabled ? 'off'
      : exists(deepFilterBin) ? 'deepfilternet'
        : exists(modelPath) ? 'rnnoise' : 'afftdn',
  };
}

export function escapeFfmpegFilterPath(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

export function rnnoiseFilter(modelPath) {
  return `highpass=f=65,arnndn=m='${escapeFfmpegFilterPath(modelPath)}'`;
}

export function afftdnFilter() {
  return 'highpass=f=65,afftdn=nr=16:nf=-34:tn=1';
}

function run(command, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }, error => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function usableFile(filePath) {
  try {
    const stat = fs.statSync(filePath);
    return stat.isFile() && stat.size > 1024;
  } catch {
    return false;
  }
}

// Cleans one recorded chat voice note. Returns a cleaned 48 kHz mono WAV
// path plus the engine that produced it. The caller owns the returned
// file and must delete it. Every temporary file made here is deleted.
// Throws when every engine fails so the caller can deliver the original.
export async function cleanChatVoiceNote({
  sourcePath,
  workDir,
  plan = voiceNoisePlan(),
  durationMs = 0,
  runCommand = run,
}) {
  if (!plan.enabled) throw new Error('voice noise reduction is off');
  fs.mkdirSync(workDir, { recursive: true });
  const stamp = `${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  const decodedPath = path.join(workDir, `voice-noise-${stamp}.wav`);
  const cleanedPath = path.join(workDir, `voice-clean-${stamp}.wav`);
  const deepFilterDir = path.join(workDir, `voice-deepfilter-${stamp}`);
  const seconds = Math.max(5, Math.ceil((durationMs || 0) / 1000));
  const decodeTimeoutMs = Math.min(10 * 60 * 1000, 60 * 1000 + seconds * 2000);
  const cleanTimeoutMs = Math.min(20 * 60 * 1000, 120 * 1000 + seconds * 8000);
  const errors = [];
  try {
    await runCommand('ffmpeg', [
      '-v', 'error', '-y', '-threads', '2', '-i', sourcePath,
      '-map', '0:a:0', '-vn', '-af', 'highpass=f=65', '-ac', '1', '-ar', '48000',
      '-map_metadata', '-1', decodedPath,
    ], decodeTimeoutMs);
    if (!usableFile(decodedPath)) throw new Error('decoded voice note is empty');

    if (plan.deepFilterAvailable) {
      try {
        fs.mkdirSync(deepFilterDir, { recursive: true });
        await runCommand(plan.deepFilterBin, [
          '-D', '--pf', '-a', String(plan.attenLimDb),
          '-o', deepFilterDir, decodedPath,
        ], cleanTimeoutMs);
        const produced = path.join(deepFilterDir, path.basename(decodedPath));
        if (!usableFile(produced)) throw new Error('deepfilternet output is empty');
        fs.renameSync(produced, cleanedPath);
        return { cleanedPath, engine: 'deepfilternet' };
      } catch (error) {
        errors.push(`deepfilternet ${error?.message || 'failed'}`);
      }
    }

    const filters = [];
    if (plan.rnnoiseAvailable) filters.push(['rnnoise', rnnoiseFilter(plan.modelPath)]);
    filters.push(['afftdn', afftdnFilter()]);
    for (const [engine, filter] of filters) {
      try {
        await runCommand('ffmpeg', [
          '-v', 'error', '-y', '-threads', '2', '-i', decodedPath,
          '-af', filter, '-ac', '1', '-ar', '48000', cleanedPath,
        ], cleanTimeoutMs);
        if (!usableFile(cleanedPath)) throw new Error(`${engine} output is empty`);
        return { cleanedPath, engine };
      } catch (error) {
        errors.push(`${engine} ${error?.message || 'failed'}`);
        try { fs.unlinkSync(cleanedPath); } catch { /* next engine */ }
      }
    }
    throw new Error(errors.join('; ') || 'voice cleaning failed');
  } finally {
    try { fs.unlinkSync(decodedPath); } catch { /* already gone */ }
    try { fs.rmSync(deepFilterDir, { recursive: true, force: true }); } catch { /* already gone */ }
  }
}
